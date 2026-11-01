// Leave accrual engine — Earned Leave (EL), Sick Leave (SL), Menstrual
// Leave (ML), Public Holidays (PH). Implements "Leave Logic: Note for HRIS
// Development" as the balance/validation layer behind the Leaves & WFH
// module (LeaveWfhRequest.type now "EL" | "SL" | "ML" | "WFH").
//
// Kept isolated like the rest of src/lib/attendance-leave.ts: nothing here
// is imported by, or changes the behaviour of, the old Time Off module
// (LeaveRequest), which keeps its own separate single-pool monthly-accrual
// math untouched.
//
// Settled gaps the source document left open (confirmed, not guessed):
//   - Work week: Monday–Saturday working, Sunday off (matches the old Time
//     Off module's countWorkingDays) — Public Holidays additionally excluded.
//   - EL notice period: 14 days (the document's own test case only bounds
//     it between 10, blocked, and 15, allowed).
//   - ML: auto-APPROVED on submit, manager only notified — not a blocking
//     approval like EL/SL (matches the document's own differing wording).
//   - ML eligibility: User.gender === "FEMALE", admin-set only.

import { prisma } from "@/lib/prisma";
import { today, toISODate, parseISODate } from "@/lib/attendance-leave";

export type LeaveType = "EL" | "SL" | "ML" | "WFH";
export const EL_CAP = 30;
export const EL_QUARTERLY_CREDIT = 4.5;
export const SL_QUARTERLY_CREDIT = 3;
export const EL_NOTICE_DAYS = 14;

export const round1 = (n: number): number => Math.round(n * 10) / 10;

// ==========================================
// Day counting — Mon–Sat working, Sunday + Public Holidays excluded
// ==========================================

export async function publicHolidaySet(): Promise<Set<string>> {
  const rows = await prisma.publicHoliday.findMany({ select: { date: true } });
  return new Set(rows.map((r) => toISODate(r.date)));
}

export function isWorkingDay(d: Date, holidays: Set<string>): boolean {
  if (d.getUTCDay() === 0) return false; // Sunday
  return !holidays.has(toISODate(d));
}

export function countWorkingDays(start: Date, end: Date, holidays: Set<string>): number {
  if (end < start) return 0;
  let n = 0;
  const d = new Date(start.getTime());
  while (d <= end) {
    if (isWorkingDay(d, holidays)) n++;
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return n;
}

function previousWorkingDay(d: Date, holidays: Set<string>): Date {
  const x = new Date(d.getTime());
  do { x.setUTCDate(x.getUTCDate() - 1); } while (!isWorkingDay(x, holidays));
  return x;
}
function nextWorkingDay(d: Date, holidays: Set<string>): Date {
  const x = new Date(d.getTime());
  do { x.setUTCDate(x.getUTCDate() + 1); } while (!isWorkingDay(x, holidays));
  return x;
}

// ==========================================
// Leave-year / quarter math — anchored to each person's own joinDate
// ==========================================

/** Whole calendar months between `join`'s month and `d`'s month (can be 0 or negative). */
function monthsSinceJoinMonth(join: Date, d: Date): number {
  return (d.getUTCFullYear() - join.getUTCFullYear()) * 12 + (d.getUTCMonth() - join.getUTCMonth());
}

/**
 * Whether `d` (always the 1st of a month — only called from the monthly job)
 * is a quarterly credit date. Quarter boundaries recur every 3 months from
 * the join month, in every year — except the very first one, which is
 * instead credited on the join date itself (handled separately, at joining,
 * not by this job).
 */
export function isQuarterCreditDate(joinDate: Date, d: Date): boolean {
  const diff = monthsSinceJoinMonth(joinDate, d);
  return diff > 0 && diff % 3 === 0;
}

/** Whether `d` is a leave-year start (every 12 months from the join month). */
export function isLeaveYearStart(joinDate: Date, d: Date): boolean {
  const diff = monthsSinceJoinMonth(joinDate, d);
  return diff > 0 && diff % 12 === 0;
}

// ==========================================
// Crediting — the one-time joining credit, and the monthly job
// ==========================================

/**
 * The credit a brand-new full-time employee gets on their joining date
 * itself (Year 1 Q1's exception to the "1st of the month" rule). Call this
 * once, right after creating their account.
 */
export async function applyJoiningCredit(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { employmentType: true, gender: true } });
  if (!user || user.employmentType !== "FULL_TIME") return; // interns/freelancers get no leave account
  await prisma.user.update({
    where: { id: userId },
    data: {
      monthsWorked: 1,
      elBalance: EL_QUARTERLY_CREDIT,
      elCurrentQuarterCredit: EL_QUARTERLY_CREDIT,
      slBalance: SL_QUARTERLY_CREDIT,
      mlBalance: user.gender === "FEMALE" ? 1 : 0,
    },
  });
}

export type MonthlyCreditSummary = { userId: string; months: number; slReset: boolean; elCredited: number; elLapsed: number };

/**
 * Runs the monthly job for every active full-time employee: months-worked
 * +1, ML reset to 1 (0 if not eligible), and — only on a quarter/leave-year
 * boundary — SL and EL credited (SL first reset to 0 on a leave-year start).
 * Meant to be called once, on the 1st of the month IST, by a scheduled job.
 */
export async function runMonthlyLeaveCredits(ref: Date = today()): Promise<MonthlyCreditSummary[]> {
  const employees = await prisma.user.findMany({
    where: { status: "ACTIVE", userType: "EMPLOYEE", employmentType: "FULL_TIME", joinDate: { not: null } },
    select: { id: true, joinDate: true, gender: true, elBalance: true, slBalance: true },
  });

  const out: MonthlyCreditSummary[] = [];
  for (const u of employees) {
    const join = u.joinDate!;
    const leaveYearStart = isLeaveYearStart(join, ref);
    const quarterCredit = leaveYearStart || isQuarterCreditDate(join, ref);

    const data: Record<string, unknown> = {
      monthsWorked: { increment: 1 },
      mlBalance: u.gender === "FEMALE" ? 1 : 0,
    };

    let slReset = false;
    let elCredited = 0;
    let elLapsed = 0;
    if (quarterCredit) {
      const slBefore = leaveYearStart ? 0 : u.slBalance;
      slReset = leaveYearStart;
      data.slBalance = slBefore + SL_QUARTERLY_CREDIT;

      const room = Math.max(0, EL_CAP - u.elBalance);
      elCredited = Math.min(EL_QUARTERLY_CREDIT, room);
      elLapsed = round1(EL_QUARTERLY_CREDIT - elCredited);
      data.elBalance = round1(u.elBalance + elCredited);
      data.elCurrentQuarterCredit = elCredited;
    }

    await prisma.user.update({ where: { id: u.id }, data });
    out.push({ userId: u.id, months: 1, slReset, elCredited, elLapsed });
  }
  return out;
}

// ==========================================
// Applying for leave — validation
// ==========================================

export type ValidateResult = { ok: true; workingDays: number } | { ok: false; message: string };

export async function validateLeaveApplication(opts: {
  userId: string;
  type: LeaveType;
  start: Date;
  end: Date;
}): Promise<ValidateResult> {
  const user = await prisma.user.findUnique({
    where: { id: opts.userId },
    select: { employmentType: true, gender: true, elBalance: true, mlBalance: true },
  });
  if (!user) return { ok: false, message: "Account not found." };

  if (opts.type !== "WFH" && user.employmentType !== "FULL_TIME") {
    return { ok: false, message: "Leave accounts are only for full-time employees." };
  }
  if (opts.type === "ML" && user.gender !== "FEMALE") {
    return { ok: false, message: "Menstrual Leave isn't available on this account." };
  }

  const holidays = await publicHolidaySet();
  const workingDays = countWorkingDays(opts.start, opts.end, holidays);
  if (workingDays < 1) return { ok: false, message: "That range has no working days — Sunday and public holidays don't count." };

  if (opts.type === "EL") {
    const earliest = new Date(today().getTime());
    earliest.setUTCDate(earliest.getUTCDate() + EL_NOTICE_DAYS);
    if (opts.start < earliest) {
      return { ok: false, message: `Earned Leave needs at least ${EL_NOTICE_DAYS} days' notice.` };
    }
    if (workingDays > user.elBalance) {
      return { ok: false, message: `You only have ${user.elBalance} Earned Leave day(s) available.` };
    }
  }

  if (opts.type === "ML") {
    if (workingDays > user.mlBalance) {
      return { ok: false, message: `You only have ${user.mlBalance} Menstrual Leave day(s) this month.` };
    }
    const prev = previousWorkingDay(opts.start, holidays);
    const next = nextWorkingDay(opts.end, holidays);
    const clubbed = await prisma.leaveWfhRequest.findFirst({
      where: {
        userId: opts.userId,
        status: "APPROVED",
        type: { in: ["EL", "SL"] },
        OR: [
          { startDate: { lte: prev }, endDate: { gte: prev } },
          { startDate: { lte: next }, endDate: { gte: next } },
        ],
      },
      select: { id: true },
    });
    if (clubbed) return { ok: false, message: "Menstrual Leave can't be adjacent to an Earned or Sick Leave day." };
  }

  // SL has no apply-time balance check — it's allowed to overflow into EL,
  // then into unpaid LOP, resolved only once it's actually approved.
  return { ok: true, workingDays };
}

// ==========================================
// Deciding a request — the actual balance deduction, split by type
// ==========================================

export type ApprovalSplit = { workingDays: number; elDays: number; slDays: number; mlDays: number; lopDays: number };

/**
 * Applies the balance effects of approving a request and records the split
 * on the row itself. Call this exactly once, at the moment a request moves
 * to APPROVED (including ML's auto-approval on submit).
 */
export async function applyApprovalEffects(req: {
  id: string;
  userId: string;
  type: string;
  startDate: Date;
  endDate: Date;
}): Promise<ApprovalSplit> {
  const holidays = await publicHolidaySet();
  const workingDays = countWorkingDays(req.startDate, req.endDate, holidays);
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: req.userId },
    select: { elBalance: true, slBalance: true, mlBalance: true },
  });

  let elDays = 0, slDays = 0, mlDays = 0, lopDays = 0;
  if (req.type === "EL") {
    elDays = Math.min(workingDays, user.elBalance);
    lopDays = round1(workingDays - elDays); // shouldn't happen given apply-time validation; kept as a safety net
    await prisma.user.update({ where: { id: req.userId }, data: { elBalance: { decrement: elDays } } });
  } else if (req.type === "SL") {
    slDays = Math.min(workingDays, user.slBalance);
    const afterSl = workingDays - slDays;
    elDays = Math.min(afterSl, user.elBalance);
    lopDays = round1(afterSl - elDays);
    await prisma.user.update({ where: { id: req.userId }, data: { slBalance: { decrement: slDays }, elBalance: { decrement: elDays } } });
  } else if (req.type === "ML") {
    mlDays = Math.min(workingDays, user.mlBalance);
    await prisma.user.update({ where: { id: req.userId }, data: { mlBalance: { decrement: mlDays } } });
  }
  // WFH: no balance effect at all — approval is permission only.

  await prisma.leaveWfhRequest.update({
    where: { id: req.id },
    data: { workingDays, elDays: round1(elDays), slDays: round1(slDays), mlDays: round1(mlDays), lopDays },
  });
  return { workingDays, elDays: round1(elDays), slDays: round1(slDays), mlDays: round1(mlDays), lopDays };
}

// ==========================================
// Exit settlement
// ==========================================

export type ExitSettlement = { settlementDays: number; unearned: number; elBalance: number };

/**
 * EL is credited a full quarter in advance, so part of the current quarter's
 * credit is unearned at exit. Computes (does not itself pay out or deduct
 * anything — there's no payroll disbursement system here) what's owed back
 * to or clawed back from the person, per the document's formula.
 */
export async function computeExitSettlement(userId: string): Promise<ExitSettlement | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { elBalance: true, monthsWorked: true, elCurrentQuarterCredit: true },
  });
  if (!user) return null;
  const monthsInCurrentQuarter = ((Math.max(1, user.monthsWorked) - 1) % 3) + 1;
  const unearned = Math.min(1.5 * (3 - monthsInCurrentQuarter), user.elCurrentQuarterCredit);
  return { settlementDays: round1(user.elBalance - unearned), unearned: round1(unearned), elBalance: user.elBalance };
}

export { toISODate, parseISODate };

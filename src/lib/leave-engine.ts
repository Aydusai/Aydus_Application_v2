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
//   - No EL notice period. The document implies one (its test case 8), but
//     the business decided it isn't required, so EL can start any day.
//   - Sick leave can't be longer than the Sick Leave balance. The document
//     has no duration cap and lets excess spill into EL, then unpaid LOP; the
//     business capped it at the balance instead. applyApprovalEffects keeps
//     the spill-over only as a safety net.
//   - ML: approved automatically when applied for, the managers are only
//     notified (business decision, 2026-12-24; it had waited for approval
//     since 2026-12-10).
//   - ML eligibility: User.gender === "FEMALE", admin-set only.

import { prisma } from "@/lib/prisma";
import { today, toISODate, parseISODate } from "@/lib/attendance-leave";
import { isSaturday } from "@/lib/team-board";

/** "LEAVE" is leave taken under the old Time Off module, copied in. It can't be applied for; its paid days count as Earned Leave used (see settleLegacyLeave). */
export type LeaveType = "EL" | "SL" | "ML" | "WFH" | "COMPOFF" | "LEAVE";
export const EL_CAP = 30;
export const EL_QUARTERLY_CREDIT = 4.5;
export const SL_QUARTERLY_CREDIT = 3;

export const round1 = (n: number): number => Math.round(n * 10) / 10;

// ==========================================
// Day counting — Mon–Sat working, Sunday + Public Holidays excluded
// ==========================================

export async function publicHolidaySet(): Promise<Set<string>> {
  const rows = await prisma.publicHoliday.findMany({ where: { deletedAt: null }, select: { date: true } });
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
// Crediting — one deterministic month-by-month ledger
// ==========================================
//
// Nothing depends on a scheduler having fired on the 1st of every month.
// Each person's account stores "credited through <month>" and is caught up
// to the current month whenever it's looked at, applied against or decided
// on — and by the monthly cron, for everyone. Running the catch-up twice in
// a month is a no-op, a missed month is made up on the next look, and
// people who existed before the engine shipped are filled in the first
// time they're seen.

export type LeaveState = {
  elBalance: number;
  slBalance: number;
  mlBalance: number;
  monthsWorked: number;
  elCurrentQuarterCredit: number;
  /** Every EL day ever credited, after the 30-day cap. */
  elAccrued: number;
  /** SL credited in the current leave year (resets with the balance). */
  slAccrued: number;
  /** EL that lapsed against the 30-day cap, ever. */
  elLapsed: number;
};

/** The credit on the joining date itself (Year 1 Q1's exception to "the 1st of the month"). */
export function joiningState(female: boolean): LeaveState {
  return {
    elBalance: EL_QUARTERLY_CREDIT,
    slBalance: SL_QUARTERLY_CREDIT,
    mlBalance: female ? 1 : 0,
    monthsWorked: 1,
    elCurrentQuarterCredit: EL_QUARTERLY_CREDIT,
    elAccrued: EL_QUARTERLY_CREDIT,
    slAccrued: SL_QUARTERLY_CREDIT,
    elLapsed: 0,
  };
}

/** What happens on the 1st of one month `d`: months-worked +1, ML reset, and on a quarter/leave-year boundary the SL/EL credits. */
export function stepMonth(s: LeaveState, join: Date, d: Date, female: boolean): LeaveState {
  const next: LeaveState = { ...s, monthsWorked: s.monthsWorked + 1, mlBalance: female ? 1 : 0 };
  const leaveYearStart = isLeaveYearStart(join, d);
  if (leaveYearStart || isQuarterCreditDate(join, d)) {
    if (leaveYearStart) { next.slBalance = 0; next.slAccrued = 0; } // SL doesn't carry over
    next.slBalance = round1(next.slBalance + SL_QUARTERLY_CREDIT);
    next.slAccrued = round1(next.slAccrued + SL_QUARTERLY_CREDIT);

    const credited = Math.min(EL_QUARTERLY_CREDIT, Math.max(0, EL_CAP - s.elBalance));
    next.elBalance = round1(s.elBalance + credited);
    next.elAccrued = round1(s.elAccrued + credited);
    next.elLapsed = round1(s.elLapsed + (EL_QUARTERLY_CREDIT - credited));
    next.elCurrentQuarterCredit = credited;
  }
  return next;
}

const monthKey = (d: Date): string => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
const firstOfMonth = (y: number, monthIndex: number): Date => new Date(Date.UTC(y, monthIndex, 1));

/** The 1st of the month the current leave year began, for the leave year `ref` falls in. */
export function leaveYearStartFor(join: Date, ref: Date): Date {
  const years = Math.max(0, Math.floor(monthsSinceJoinMonth(join, ref) / 12));
  return firstOfMonth(join.getUTCFullYear() + years, join.getUTCMonth());
}

/** Days actually taken, from approved requests — the "used" side of every balance. */
async function usageSums(userId: string, join: Date, ref: Date) {
  const yearStart = leaveYearStartFor(join, ref);
  const nextYear = firstOfMonth(yearStart.getUTCFullYear() + 1, yearStart.getUTCMonth());
  const monthStart = firstOfMonth(ref.getUTCFullYear(), ref.getUTCMonth());
  const nextMonth = firstOfMonth(ref.getUTCFullYear(), ref.getUTCMonth() + 1);
  const base = { userId, status: "APPROVED" };
  // Admin Menstrual Leave adjustments count for the month they were made in
  // (IST), and only that month: the 1st resets it to 1 again.
  const istShift = 330 * 60_000;
  const [el, sl, ml, lop, mlAdj] = await Promise.all([
    prisma.leaveWfhRequest.aggregate({ where: base, _sum: { elDays: true } }),
    prisma.leaveWfhRequest.aggregate({ where: { ...base, startDate: { gte: yearStart, lt: nextYear } }, _sum: { slDays: true } }),
    prisma.leaveWfhRequest.aggregate({ where: { ...base, startDate: { gte: monthStart, lt: nextMonth } }, _sum: { mlDays: true } }),
    prisma.leaveWfhRequest.aggregate({ where: { ...base, startDate: { gte: yearStart, lt: nextYear } }, _sum: { lopDays: true } }),
    prisma.leaveAdjustment.aggregate({
      where: { userId, type: "ML", createdAt: { gte: new Date(monthStart.getTime() - istShift), lt: new Date(nextMonth.getTime() - istShift) } },
      _sum: { days: true },
    }),
  ]);
  return {
    yearStart,
    nextYear,
    elAll: el._sum.elDays ?? 0,
    slYear: sl._sum.slDays ?? 0,
    mlMonth: ml._sum.mlDays ?? 0,
    mlAdjMonth: mlAdj._sum.days ?? 0,
    lopYear: lop._sum.lopDays ?? 0,
  };
}

/**
 * Brings one person's leave account up to the month of `ref`. Safe to call
 * as often as you like.
 */
export async function catchUpLeaveAccount(userId: string, ref: Date = today()): Promise<void> {
  await catchUpCredits(userId, ref);
  // Earlier Time Off leave is taken off Earned Leave once, wherever the account is next touched.
  await settleLegacyLeave(userId);
}

async function catchUpCredits(userId: string, ref: Date): Promise<void> {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      status: true, userType: true, employmentType: true, joinDate: true, gender: true,
      elBalance: true, slBalance: true, mlBalance: true, monthsWorked: true,
      elCurrentQuarterCredit: true, elAccrued: true, slAccrued: true, elLapsed: true, leaveCreditedMonth: true,
    },
  });
  // Full-time employees only, from their joining date.
  if (!u || u.status !== "ACTIVE" || u.userType !== "EMPLOYEE" || u.employmentType !== "FULL_TIME" || !u.joinDate || u.joinDate > ref) return;

  const join = u.joinDate;
  const female = u.gender === "FEMALE";
  const target = monthKey(ref);
  const usage = await usageSums(userId, join, ref);
  // ML is 1 a month for eligible people, plus or minus an admin's adjustment
  // this month, less whatever they've already taken this month.
  const mlExpected = female ? Math.max(0, round1(1 + usage.mlAdjMonth - usage.mlMonth)) : 0;

  if (u.leaveCreditedMonth === target) {
    // Nothing to credit; just keep ML in step if gender was set or changed mid-month.
    if (u.mlBalance !== mlExpected) await prisma.user.update({ where: { id: userId }, data: { mlBalance: mlExpected } });
    return;
  }

  if (!u.leaveCreditedMonth) {
    // Never set up: replay the whole history from the joining date, then
    // take off what's already been used.
    let s = joiningState(female);
    for (let d = firstOfMonth(join.getUTCFullYear(), join.getUTCMonth() + 1), i = 0; d <= ref && i < 600; i++) {
      s = stepMonth(s, join, d, female);
      d = firstOfMonth(d.getUTCFullYear(), d.getUTCMonth() + 1);
    }
    await prisma.user.updateMany({
      where: { id: userId, leaveCreditedMonth: null },
      data: {
        ...s,
        elBalance: Math.max(0, round1(s.elBalance - usage.elAll)),
        slBalance: Math.max(0, round1(s.slBalance - usage.slYear)),
        mlBalance: mlExpected,
        leaveCreditedMonth: target,
      },
    });
    return;
  }

  // Already set up: step forward from the month after the last credited one.
  const [y, m] = u.leaveCreditedMonth.split("-").map(Number);
  const before: LeaveState = {
    elBalance: u.elBalance, slBalance: u.slBalance, mlBalance: u.mlBalance, monthsWorked: u.monthsWorked,
    elCurrentQuarterCredit: u.elCurrentQuarterCredit, elAccrued: u.elAccrued, slAccrued: u.slAccrued, elLapsed: u.elLapsed,
  };
  let s = before;
  for (let d = firstOfMonth(y, m), i = 0; d <= ref && i < 600; i++) {
    s = stepMonth(s, join, d, female);
    d = firstOfMonth(d.getUTCFullYear(), d.getUTCMonth() + 1);
  }
  // Deltas, not absolute values, so a request approved a moment ago isn't overwritten.
  await prisma.user.updateMany({
    where: { id: userId, leaveCreditedMonth: u.leaveCreditedMonth },
    data: {
      elBalance: { increment: round1(s.elBalance - before.elBalance) },
      slBalance: { increment: round1(s.slBalance - before.slBalance) },
      mlBalance: { increment: round1(mlExpected - before.mlBalance) },
      monthsWorked: { increment: s.monthsWorked - before.monthsWorked },
      elAccrued: { increment: round1(s.elAccrued - before.elAccrued) },
      slAccrued: { increment: round1(s.slAccrued - before.slAccrued) },
      elLapsed: { increment: round1(s.elLapsed - before.elLapsed) },
      elCurrentQuarterCredit: s.elCurrentQuarterCredit,
      leaveCreditedMonth: target,
    },
  });
}

/** Kept for the account-creation hook: setting a new employee up is just the first catch-up. */
export async function applyJoiningCredit(userId: string): Promise<void> {
  await catchUpLeaveAccount(userId);
}

/** The monthly job: catch every active full-time employee up to this month. */
export async function runMonthlyLeaveCredits(ref: Date = today()): Promise<number> {
  const people = await prisma.user.findMany({
    where: { status: "ACTIVE", userType: "EMPLOYEE", employmentType: "FULL_TIME", joinDate: { not: null } },
    select: { id: true },
  });
  for (const p of people) await catchUpLeaveAccount(p.id, ref);
  return people.length;
}

// ==========================================
// The balance card's numbers
// ==========================================

export type LeaveSummary = {
  hasLeaveAccount: boolean;
  mlEligible: boolean;
  leaveYearLabel: string;
  joinDateLabel: string;
  monthsWorked: number;
  /** The next quarterly credit: when, and how much Earned Leave (after the 30-day cap) and Sick Leave it brings. */
  nextCredit: { dateLabel: string; el: number; sl: number; resetsSick: boolean } | null;
  el: { accrued: number; used: number; lapsed: number; adjusted: number; compOff: number; available: number };
  sl: { accrued: number; used: number; adjusted: number; available: number };
  ml: { accrued: number; used: number; available: number };
  lopYear: number;
};

const dayLabel = (d: Date): string => d.toLocaleDateString("en-US", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });

const LEGACY_COUNTED = " · counted as Earned Leave";

/**
 * Leave taken under the old Time Off module (copied in as type "LEAVE") is
 * leave actually taken, so its paid days count as Earned Leave used: taken
 * off the balance once, the first time the account is read after the copy.
 * Only leave from the joining date on (that's when Earned Leave starts
 * building up); unpaid days were never paid, so they don't count. Each record
 * is marked when it's counted, and the mark is set in the same step as the
 * deduction, so two readers at once can't take it twice.
 */
export async function settleLegacyLeave(userId: string): Promise<void> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { joinDate: true, employmentType: true, leaveCreditedMonth: true } });
  if (!u?.joinDate || u.employmentType !== "FULL_TIME" || !u.leaveCreditedMonth) return;
  const rows = await prisma.leaveWfhRequest.findMany({
    where: { userId, type: "LEAVE", status: "APPROVED", legacyId: { not: null }, startDate: { gte: u.joinDate }, NOT: { decisionNote: { contains: LEGACY_COUNTED } } },
    select: { id: true, legacyId: true, decisionNote: true },
  });
  for (const r of rows) {
    const old = await prisma.leaveRequest.findUnique({ where: { id: r.legacyId! }, select: { paidDays: true } });
    const paid = round1(Math.max(0, old?.paidDays ?? 0));
    await prisma.$transaction(async (tx) => {
      const bal = await tx.user.findUnique({ where: { id: userId }, select: { elBalance: true } });
      const el = round1(Math.min(paid, Math.max(0, bal?.elBalance ?? 0)));
      const marked = await tx.leaveWfhRequest.updateMany({
        where: { id: r.id, NOT: { decisionNote: { contains: LEGACY_COUNTED } } },
        data: { elDays: el, decisionNote: `${r.decisionNote ?? ""}${LEGACY_COUNTED}` },
      });
      if (marked.count === 1 && el > 0) await tx.user.update({ where: { id: userId }, data: { elBalance: { decrement: el } } });
    });
  }
}

/** How much has been accrued, used and is left of each leave type, for the person's own balance card. */
export async function getLeaveSummary(userId: string, ref: Date = today()): Promise<LeaveSummary | null> {
  await catchUpLeaveAccount(userId, ref);
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      employmentType: true, joinDate: true, gender: true, monthsWorked: true,
      elBalance: true, slBalance: true, mlBalance: true, elAccrued: true, slAccrued: true, elLapsed: true,
    },
  });
  if (!u) return null;
  const mlEligible = u.gender === "FEMALE";
  const zero = { accrued: 0, used: 0, available: 0 };
  if (u.employmentType !== "FULL_TIME" || !u.joinDate || u.joinDate > ref) {
    return { hasLeaveAccount: false, mlEligible, leaveYearLabel: "", joinDateLabel: "", nextCredit: null, monthsWorked: 0, el: { ...zero, lapsed: 0, adjusted: 0, compOff: 0 }, sl: { ...zero, adjusted: 0 }, ml: zero, lopYear: 0 };
  }

  const usage = await usageSums(userId, u.joinDate, ref);
  const [elAdj, slAdj, compOff] = await Promise.all([
    prisma.leaveAdjustment.aggregate({ where: { userId, type: "EL" }, _sum: { days: true } }),
    prisma.leaveAdjustment.aggregate({ where: { userId, type: "SL", createdAt: { gte: usage.yearStart } }, _sum: { days: true } }),
    prisma.leaveWfhRequest.aggregate({ where: { userId, type: "COMPOFF", status: "APPROVED" }, _sum: { creditDays: true } }),
  ]);
  const lastDay = new Date(usage.nextYear.getTime() - 86_400_000);
  return {
    hasLeaveAccount: true,
    mlEligible,
    leaveYearLabel: `${dayLabel(usage.yearStart)} – ${dayLabel(lastDay)}`,
    joinDateLabel: dayLabel(u.joinDate),
    nextCredit: nextCreditFor(u.joinDate, ref, u.elBalance),
    monthsWorked: u.monthsWorked,
    el: { accrued: u.elAccrued, used: round1(usage.elAll), lapsed: u.elLapsed, adjusted: round1(elAdj._sum.days ?? 0), compOff: round1(compOff._sum.creditDays ?? 0), available: u.elBalance },
    sl: { accrued: u.slAccrued, used: round1(usage.slYear), adjusted: round1(slAdj._sum.days ?? 0), available: u.slBalance },
    ml: { accrued: mlEligible ? Math.max(0, round1(1 + usage.mlAdjMonth)) : 0, used: round1(usage.mlMonth), available: u.mlBalance },
    lopYear: round1(usage.lopYear),
  };
}

function nextCreditFor(join: Date, ref: Date, elBalance: number): LeaveSummary["nextCredit"] {
  for (let i = 1; i <= 12; i++) {
    const d = firstOfMonth(ref.getUTCFullYear(), ref.getUTCMonth() + i);
    if (isQuarterCreditDate(join, d)) {
      return {
        dateLabel: dayLabel(d),
        el: round1(Math.min(EL_QUARTERLY_CREDIT, Math.max(0, EL_CAP - elBalance))),
        sl: SL_QUARTERLY_CREDIT,
        resetsSick: isLeaveYearStart(join, d),
      };
    }
  }
  return null;
}

// ==========================================
// Credit history — a statement of how the balance got where it is
// ==========================================

export type CreditHistoryRow = {
  at: string; // ISO instant
  kind: "JOINING" | "QUARTER" | "YEAR_START" | "ADMIN" | "COMPOFF" | "TAKEN";
  title: string;
  detail: string | null;
  /** The change to Earned / Sick Leave on this line (credits positive, leave taken negative). */
  el: number;
  sl: number;
  /** The running balances straight after it. */
  elAfter: number;
  slAfter: number;
};

/**
 * Replays the account from the joining date, in order: the quarterly and
 * leave-year credits, anything an admin added or removed, and leave taken
 * (at the moment it was approved, which is when it left the balance). Newest
 * first. Replaying — rather than keeping a separate log — means the history
 * can't disagree with the requests and adjustments it's made of.
 */
export async function buildCreditHistory(userId: string, ref: Date = today()): Promise<CreditHistoryRow[] | null> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { employmentType: true, joinDate: true, gender: true } });
  if (!u || u.employmentType !== "FULL_TIME" || !u.joinDate || u.joinDate > ref) return null;
  const join = u.joinDate;
  const female = u.gender === "FEMALE";

  const [adjustments, compOffs, taken] = await Promise.all([
    prisma.leaveAdjustment.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
    prisma.leaveWfhRequest.findMany({ where: { userId, status: "APPROVED", type: "COMPOFF" } }),
    prisma.leaveWfhRequest.findMany({ where: { userId, status: "APPROVED", type: { in: ["EL", "SL", "LEAVE"] } } }),
  ]);

  const rows: CreditHistoryRow[] = [];
  let s = joiningState(female);
  const push = (at: Date, kind: CreditHistoryRow["kind"], title: string, detail: string | null, el: number, sl: number) =>
    rows.push({ at: at.toISOString(), kind, title, detail, el: round1(el), sl: round1(sl), elAfter: round1(s.elBalance), slAfter: round1(s.slBalance) });

  type Ev = { t: number; order: number; run: () => void };
  const events: Ev[] = [];

  events.push({
    t: join.getTime(), order: 0,
    run: () => { s = joiningState(female); push(join, "JOINING", "Joining credit", "The first quarter's leave, credited on your joining date", EL_QUARTERLY_CREDIT, SL_QUARTERLY_CREDIT); },
  });

  for (let d = firstOfMonth(join.getUTCFullYear(), join.getUTCMonth() + 1), i = 0; d <= ref && i < 600; i++) {
    const day = d;
    events.push({
      t: day.getTime(), order: 0,
      run: () => {
        const prev = s;
        s = stepMonth(s, join, day, female);
        const yearStart = isLeaveYearStart(join, day);
        if (!(yearStart || isQuarterCreditDate(join, day))) return;
        const lapsed = round1(s.elLapsed - prev.elLapsed);
        const notes = [
          lapsed > 0 ? `${lapsed} Earned Leave day(s) lapsed at the 30-day cap` : null,
          yearStart ? (prev.slBalance > 0 ? `${prev.slBalance} unused Sick Leave day(s) from last year lapsed` : "Sick Leave reset for the new leave year") : null,
        ].filter(Boolean);
        push(day, yearStart ? "YEAR_START" : "QUARTER", yearStart ? "New leave year" : "Quarterly credit", notes.join(" · ") || null,
          s.elAccrued - prev.elAccrued, SL_QUARTERLY_CREDIT);
      },
    });
    d = firstOfMonth(d.getUTCFullYear(), d.getUTCMonth() + 1);
  }

  for (const a of adjustments) {
    // Menstrual Leave adjustments are this month only and never touch Earned or Sick Leave.
    if (a.type !== "EL" && a.type !== "SL") continue;
    events.push({
      t: a.createdAt.getTime(), order: 1,
      run: () => {
        s = a.type === "EL"
          ? { ...s, elBalance: Math.max(0, round1(s.elBalance + a.days)) }
          : { ...s, slBalance: Math.max(0, round1(s.slBalance + a.days)) };
        push(a.createdAt, "ADMIN", a.days > 0 ? "Added by admin" : "Removed by admin", `${a.reason} · ${a.createdByName}`,
          a.type === "EL" ? a.days : 0, a.type === "SL" ? a.days : 0);
      },
    });
  }

  for (const c of compOffs) {
    const at = c.decidedAt ?? c.startDate;
    events.push({
      t: at.getTime(), order: 1,
      run: () => {
        s = { ...s, elBalance: Math.min(EL_CAP, round1(s.elBalance + c.creditDays)), elAccrued: round1(s.elAccrued + c.creditDays) };
        push(at, "COMPOFF", "Comp off earned",
          [`Worked on ${dayLabel(c.startDate)}`, c.creditDays < 1 ? `lapsed: Earned Leave was already at the ${EL_CAP}-day cap` : null].filter(Boolean).join(" · "),
          c.creditDays, 0);
      },
    });
  }

  for (const r of taken) {
    if (r.elDays <= 0 && r.slDays <= 0) continue;
    const at = r.decidedAt ?? r.startDate;
    events.push({
      t: at.getTime(), order: 2,
      run: () => {
        s = { ...s, elBalance: Math.max(0, round1(s.elBalance - r.elDays)), slBalance: Math.max(0, round1(s.slBalance - r.slDays)) };
        const range = r.startDate.getTime() === r.endDate.getTime() ? dayLabel(r.startDate) : `${dayLabel(r.startDate)} – ${dayLabel(r.endDate)}`;
        push(at, "TAKEN", r.type === "EL" ? "Earned Leave taken" : r.type === "LEAVE" ? "Leave taken (earlier Time Off)" : "Sick Leave taken",
          [range, r.lopDays > 0 ? `${r.lopDays} unpaid` : null].filter(Boolean).join(" · "), -r.elDays, -r.slDays);
      },
    });
  }

  events.sort((x, y) => x.t - y.t || x.order - y.order);
  for (const e of events) e.run();
  return rows.reverse();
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
  await catchUpLeaveAccount(opts.userId);
  const user = await prisma.user.findUnique({
    where: { id: opts.userId },
    select: { employmentType: true, gender: true, elBalance: true, slBalance: true, mlBalance: true, workMode: true },
  });
  if (!user) return { ok: false, message: "Account not found." };
  if (opts.type === "WFH" && user.workMode === "REMOTE") return { ok: false, message: "You already work from home, so there's no need to apply for it." };

  if (opts.type === "LEAVE") return { ok: false, message: "Choose Earned Leave, Sick Leave, Menstrual Leave or Work From Home." };
  if (opts.type !== "WFH" && user.employmentType !== "FULL_TIME") {
    return { ok: false, message: "Leave accounts are only for full-time employees." };
  }
  if (opts.type === "ML" && user.gender !== "FEMALE") {
    return { ok: false, message: "Menstrual Leave isn't available on this account." };
  }

  const holidays = await publicHolidaySet();

  if (opts.type === "COMPOFF") {
    if (opts.start.getTime() !== opts.end.getTime()) return { ok: false, message: "A comp off is for one day. Apply separately for each day you worked." };
    if (isWorkingDay(opts.start, holidays)) return { ok: false, message: "Comp off can only be applied for a Sunday or a declared public holiday." };
    if (opts.start > today()) return { ok: false, message: "You can only apply for a day you have already worked." };
    const dup = await prisma.leaveWfhRequest.findFirst({
      where: { userId: opts.userId, type: "COMPOFF", startDate: opts.start, status: { in: ["PENDING", "APPROVED"] } },
      select: { id: true },
    });
    if (dup) return { ok: false, message: "You've already applied for a comp off on that day." };
    return { ok: true, workingDays: 0 };
  }

  const workingDays = countWorkingDays(opts.start, opts.end, holidays);
  if (workingDays < 1) return { ok: false, message: "That range has no working days. Sundays and public holidays don't count." };
  // The first and last day must be working days; a holiday inside the range is fine (it just isn't counted).
  if (!isWorkingDay(opts.start, holidays) || !isWorkingDay(opts.end, holidays)) {
    return { ok: false, message: "Start and end on a working day. Sundays and public holidays can't be picked." };
  }

  if (opts.type === "WFH" && workingDays === 1 && opts.start.getTime() === opts.end.getTime() && isSaturday(toISODate(opts.start))) {
    return { ok: false, message: "Saturdays are already work from home, so there's no need to apply." };
  }

  if (opts.type === "EL") {
    if (workingDays > user.elBalance) {
      return { ok: false, message: `You only have ${user.elBalance} Earned Leave day(s) available.` };
    }
  }

  if (opts.type === "SL" && workingDays > user.slBalance) {
    return { ok: false, message: `You only have ${user.slBalance} Sick Leave day(s) available.` };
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

  return { ok: true, workingDays };
}

// ==========================================
// Deciding a request — the actual balance deduction, split by type
// ==========================================

/**
 * Whether a pending request can still be approved. Balances are checked when
 * someone applies, but two pending requests can each fit the balance and
 * together not — so it's checked again at the moment of approval.
 */
export async function approvalBlockReason(req: { userId: string; type: string; startDate: Date; endDate: Date }): Promise<string | null> {
  if (req.type !== "EL" && req.type !== "SL" && req.type !== "ML") return null;
  await catchUpLeaveAccount(req.userId);
  const user = await prisma.user.findUnique({ where: { id: req.userId }, select: { elBalance: true, slBalance: true, mlBalance: true } });
  if (!user) return "That person's account no longer exists.";
  const days = countWorkingDays(req.startDate, req.endDate, await publicHolidaySet());
  if (req.type === "EL" && days > user.elBalance) return `Their Earned Leave balance is ${user.elBalance} day(s), not enough for ${days}.`;
  if (req.type === "SL" && days > user.slBalance) return `Their Sick Leave balance is ${user.slBalance} day(s), not enough for ${days}.`;
  if (req.type === "ML" && days > user.mlBalance) return `Their Menstrual Leave balance this month is ${user.mlBalance} day(s), not enough for ${days}.`;
  return null;
}

export type ApprovalSplit = { workingDays: number; elDays: number; slDays: number; mlDays: number; lopDays: number };

/**
 * Applies the balance effects of approving a request and records the split
 * on the row itself. Call this exactly once, at the moment a request moves
 * to APPROVED.
 */
export async function applyApprovalEffects(req: {
  id: string;
  userId: string;
  type: string;
  startDate: Date;
  endDate: Date;
}): Promise<ApprovalSplit> {
  await catchUpLeaveAccount(req.userId);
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

  if (req.type === "COMPOFF") {
    // One day of Earned Leave, under the same 30-day cap as every other credit.
    const credited = Math.max(0, Math.min(1, round1(EL_CAP - user.elBalance)));
    await prisma.user.update({
      where: { id: req.userId },
      data: { elBalance: { increment: credited }, elAccrued: { increment: credited }, elLapsed: { increment: round1(1 - credited) } },
    });
    await prisma.leaveWfhRequest.update({ where: { id: req.id }, data: { workingDays: 0, creditDays: credited } });
    return { workingDays: 0, elDays: 0, slDays: 0, mlDays: 0, lopDays: 0 };
  }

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
  await catchUpLeaveAccount(userId); // the settlement is only right if the credits are current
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

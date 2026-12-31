"use server";

// Server actions for the new Attendance & Leave/WFH module. Kept in its own
// file, separate from src/app/actions.ts, so nothing existing has to be
// touched to add this.

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser, audit, notify, isAdminAccess, canRequestLeaveNow, canViewTeamAttendance, canEditTeamAttendance, canEditHolidays, managedByWhere } from "@/lib/core";
import { decideLeaveWfh, emailManagersAboutRequest } from "@/lib/leave-wfh-decide";
import {
  today,
  parseISODate,
  toISODate,
  wouldCreateManagerCycle,
  managerIdsOf,
  canClockInToday,
  buildAttendanceExport,
  browseAttendance,
  ingestOfficeAttendance,
  listUnverified,
  verifyUnverified,
  ignoreUnverified,
  istInstant,
  type AttendanceBrowseRow,
  type UnverifiedGroup,
} from "@/lib/attendance-leave";
export type { AttendanceBrowseRow, UnverifiedGroup };
export type { CreditHistoryRow, LegacyPreview };
import { previewLegacyLeave, importLegacyLeave, type LegacyPreview } from "@/lib/legacy-leave-import";
import {
  validateLeaveApplication,
  applyApprovalEffects,
  approvalBlockReason,
  catchUpLeaveAccount,
  getLeaveSummary,
  buildCreditHistory,
  publicHolidaySet,
  countWorkingDays,
  type LeaveType,
  type LeaveSummary,
  type CreditHistoryRow,
} from "@/lib/leave-engine";

type Result = { ok: true; message?: string } | { ok: false; message: string };

function canUseModule(user: { userType: string }): boolean {
  // Same rule as "Raise ticket": every real employee, never an external login.
  return user.userType !== "EXTERNAL";
}

/** Administration (admin.access) or the Super Admin: setting people's managers. */
function isAdmin(user: { role: string; permissions: string[] }): boolean {
  return isAdminAccess(user);
}

/** Team Records' views (attendance, balances, leave records): "View team attendance", or the Super Admin. */
const canViewTeam = canViewTeamAttendance;
/** Changing anything in Team Records: seeing it, plus Administration (the Super Admin always). */
const canEditTeam = canEditTeamAttendance;

// ==========================================
// Attendance
// ==========================================
//
// One row per clock event, shaped to match the office's existing
// badge-access export one-for-one (Date, Time, Name, Email, Company) — see
// prisma/schema.prisma's AttendanceEvent for the full rationale. There is no
// day-type here on purpose: whether a day counts as WFH/leave/office is
// resolved later by checking LeaveWfhRequest, same as office attendance
// status is derived from raw badge swipes rather than stored on the swipe.

const COMPANY = "Aydusai Techsolutions Private Limited";

export type AttendanceEventRow = {
  id: string;
  date: string; // YYYY-MM-DD, matches the sheet's "Date" column
  time: string; // ISO timestamp, matches the sheet's "Time" column
  name: string;
  email: string;
  company: string;
  /** Added afterwards by the person (a forgotten clock out), not tapped live. */
  addedLater?: boolean;
};

/**
 * The signed-in person's own clock events for a month, newest first, plus
 * whether they're currently allowed to clock in at all (see canClockInToday)
 * so the UI can explain itself before they even try.
 */
export async function myAttendanceAction(monthStart: string): Promise<
  { ok: false; message: string } | { ok: true; rows: AttendanceEventRow[]; canClockIn: boolean; blockedReason: string | null }
> {
  const user = await requireUser();
  if (!canUseModule(user)) return { ok: false, message: "Attendance isn't available on this account." };

  const start = parseISODate(monthStart) ?? today();
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
  const [rows, gate] = await Promise.all([
    prisma.attendanceEvent.findMany({
      where: { userId: user.id, date: { gte: start, lte: end }, deletedAt: null },
      orderBy: { time: "desc" },
    }),
    canClockInToday(user.id),
  ]);
  const name = user.name?.trim() || user.email || "";
  return {
    ok: true,
    rows: rows.map((r) => ({ id: r.id, date: toISODate(r.date), time: r.time.toISOString(), name, email: user.email ?? "", company: COMPANY, addedLater: r.addedById != null })),
    canClockIn: gate.allowed,
    blockedReason: gate.reason ?? null,
  };
}

/** Record one clock-in event for right now. Blocked for an OFFICE employee without an approved WFH day — see canClockInToday. */
export async function clockInAction(): Promise<Result> {
  const user = await requireUser();
  if (!canUseModule(user)) return { ok: false, message: "Attendance isn't available on this account." };

  const gate = await canClockInToday(user.id);
  if (!gate.allowed) return { ok: false, message: gate.reason ?? "You can't clock in online right now." };

  await prisma.attendanceEvent.create({ data: { userId: user.id, date: today(), time: new Date() } });
  revalidatePath("/attendance");
  return { ok: true };
}

/** Record one clock-out event for right now. Same gate and same row shape as clock-in — the sheet's log doesn't tell them apart either. */
export async function clockOutAction(): Promise<Result> {
  const user = await requireUser();
  if (!canUseModule(user)) return { ok: false, message: "Attendance isn't available on this account." };

  const gate = await canClockInToday(user.id);
  if (!gate.allowed) return { ok: false, message: gate.reason ?? "You can't clock out online right now." };

  await prisma.attendanceEvent.create({ data: { userId: user.id, date: today(), time: new Date() } });
  revalidatePath("/attendance");
  return { ok: true };
}

/**
 * A forgotten clock out on a past day: the day has a clock in with no clock
 * out after it (an odd number of entries), and the person adds the time they
 * left. Allowed for any past day, no approval. The time has to fall on that
 * day, after the day's last entry, and not in the future. Saved as a normal
 * entry, marked with who added it and when so admins can tell it apart.
 */
export async function addMissingClockOutAction(input: { date: string; time: string }): Promise<Result> {
  const user = await requireUser();
  if (!canUseModule(user)) return { ok: false, message: "Attendance isn't available on this account." };
  const day = parseISODate(input.date);
  if (!day) return { ok: false, message: "Choose a valid day." };
  if (day.getTime() >= today().getTime()) return { ok: false, message: "You can only add a clock out for a day that has ended." };
  const at = istInstant(input.date, input.time);
  if (!at) return { ok: false, message: "Pick a valid time." };

  const entries = await prisma.attendanceEvent.findMany({ where: { userId: user.id, date: day, deletedAt: null }, select: { time: true }, orderBy: { time: "asc" } });
  if (entries.length === 0) return { ok: false, message: "There's no clock in on that day." };
  if (entries.length % 2 === 0) return { ok: false, message: "That day already has a clock out." };
  const lastIn = entries[entries.length - 1].time;
  if (at.time.getTime() <= lastIn.getTime()) return { ok: false, message: "The clock out has to be after your last clock in." };
  if (at.time.getTime() > Date.now()) return { ok: false, message: "The clock out can't be in the future." };

  try {
    await prisma.attendanceEvent.create({
      data: { userId: user.id, date: at.date, time: at.time, source: "ONLINE", addedById: user.id, addedAt: new Date() },
    });
  } catch {
    return { ok: false, message: "There's already an entry at that exact time." };
  }
  await audit({ actorId: user.id, actorEmail: user.email, action: "attendance.add_missing_clock_out", target: user.email, meta: { date: input.date, time: input.time } });
  revalidatePath("/attendance");
  return { ok: true };
}

// ==========================================
// Leave / WFH requests
// ==========================================

export type LeaveWfhRow = {
  id: string;
  type: LeaveType;
  startDate: string;
  endDate: string;
  reason: string | null;
  status: RequestStatus;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
  workingDays: number;
  elDays: number;
  slDays: number;
  mlDays: number;
  lopDays: number;
  /** Comp off only: Earned Leave days credited on approval. */
  creditDays: number;
  /** Days the request covers, for display: the decided count, or (while pending, or when cancelled first) the working days in its dates. */
  days: number;
  /** Cancelled: who did it and when (empty on requests cancelled before this was recorded). */
  cancelledAt: string | null;
  cancelledById: string | null;
  cancelledByName: string | null;
  /** True when the person cancelled it themselves. */
  cancelledBySelf: boolean;
  // Only populated on rows returned to an approver.
  requesterName?: string;
  requesterEmail?: string;
  /** The requester's user id (approver rows only), for their photo. */
  requesterId?: string;
};
type RequestStatus = "PENDING" | "APPROVED" | "DENIED" | "CANCELLED";

/** The "counted as Earned Leave" mark is bookkeeping, not part of the note anyone wrote. */
function cleanNote(n: string | null): string | null {
  return n ? n.replace(" · counted as Earned Leave", "") || null : null;
}

/**
 * The day count to show on a request. Decided requests carry their own count;
 * a pending one (or one cancelled before a decision) doesn't yet, so count
 * its working days (Sundays and public holidays left out). A comp off is the
 * one day worked.
 */
function displayDays(r: { type: string; startDate: Date; endDate: Date; workingDays: number }, holidays: Set<string>): number {
  if (r.workingDays > 0) return r.workingDays;
  if (r.type === "COMPOFF") return Math.round((r.endDate.getTime() - r.startDate.getTime()) / 86_400_000) + 1;
  return countWorkingDays(r.startDate, r.endDate, holidays);
}

function toRow(r: {
  id: string; type: string; startDate: Date; endDate: Date; reason: string | null;
  status: string; decisionNote: string | null; decidedAt: Date | null; createdAt: Date;
  workingDays: number; elDays: number; slDays: number; mlDays: number; lopDays: number; creditDays: number;
  cancelledAt: Date | null; cancelledById: string | null; cancelledByName: string | null;
  userId?: string;
  user?: { name: string | null; email: string };
}, holidays: Set<string>): LeaveWfhRow {
  return {
    id: r.id,
    type: r.type as LeaveType,
    startDate: toISODate(r.startDate),
    endDate: toISODate(r.endDate),
    reason: r.reason,
    status: r.status as RequestStatus,
    decisionNote: cleanNote(r.decisionNote),
    decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    workingDays: r.workingDays, elDays: r.elDays, slDays: r.slDays, mlDays: r.mlDays, lopDays: r.lopDays, creditDays: r.creditDays,
    days: displayDays(r, holidays),
    cancelledAt: r.cancelledAt ? r.cancelledAt.toISOString() : null,
    cancelledById: r.cancelledById,
    cancelledByName: r.cancelledByName,
    cancelledBySelf: !!r.cancelledById && r.cancelledById === r.userId,
    ...(r.user ? { requesterName: r.user.name?.trim() || r.user.email, requesterEmail: r.user.email, ...(r.userId ? { requesterId: r.userId } : {}) } : {}),
  };
}

const TYPE_LABEL: Record<LeaveType, string> = { EL: "Earned Leave", SL: "Sick Leave", ML: "Menstrual Leave", WFH: "work from home", COMPOFF: "comp off", LEAVE: "leave" };

/**
 * Submit an EL / SL / ML / WFH request. Routed to the requester's current
 * manager. EL/SL/ML are validated and balance-checked against the leave
 * engine (src/lib/leave-engine.ts) before anything is written. Menstrual Leave
 * is approved at once (managers are only notified); every other type waits
 * for the manager's approval.
 */
export async function applyLeaveWfhAction(input: {
  type: LeaveType;
  startDate: string;
  endDate: string;
  reason?: string;
}): Promise<Result> {
  const user = await requireUser();
  if (!canUseModule(user)) return { ok: false, message: "This isn't available on this account." };

  const start = parseISODate(input.startDate);
  const end = parseISODate(input.endDate);
  if (!start || !end) return { ok: false, message: "Please choose valid dates." };
  if (end < start) return { ok: false, message: "The last day can't be before the first." };
  // Only the types people can apply for; anything else would be stored with no
  // balance behind it.
  if (!(["EL", "SL", "ML", "WFH", "COMPOFF"] as string[]).includes(input.type)) {
    return { ok: false, message: "Pick a leave type." };
  }
  if ((end.getTime() - start.getTime()) / 86_400_000 > 92) {
    return { ok: false, message: "A single request can cover at most three months." };
  }
  if ((input.reason ?? "").length > 2000) return { ok: false, message: "Keep the reason under 2000 characters." };
  // Full-time people always can; interns and freelancers need "Request leave" switched on.
  if (!(await canRequestLeaveNow(user.id))) return { ok: false, message: "You can't request leave yet. Ask an admin to turn on Request leave for you." };

  const me = await prisma.user.findUnique({ where: { id: user.id }, select: { name: true, email: true } });
  const managerIds = await managerIdsOf(user.id);
  if (!me || managerIds.length === 0) {
    return { ok: false, message: "You don't have a manager set yet. Ask an admin to set one before applying." };
  }

  const check = await validateLeaveApplication({ userId: user.id, type: input.type, start, end });
  if (!check.ok) return check;

  // Menstrual Leave is approved straight away (policy, 2026-12-24): the days
  // come off the balance now, and the managers only get a notification, with
  // nothing to approve.
  if (input.type === "ML") {
    const blocked = await approvalBlockReason({ userId: user.id, type: "ML", startDate: start, endDate: end });
    if (blocked) return { ok: false, message: blocked.replace(/^Their /, "Your ") };
    const req = await prisma.leaveWfhRequest.create({
      data: {
        userId: user.id, type: "ML", startDate: start, endDate: end, reason: input.reason?.trim() || null,
        status: "APPROVED", decidedAt: new Date(), decisionNote: "Approved automatically (Menstrual Leave)", approverId: null,
      },
    });
    await applyApprovalEffects({ id: req.id, userId: user.id, type: "ML", startDate: start, endDate: end });
    await audit({
      actorId: user.id, actorEmail: user.email, action: "leavewfh.auto_approved", target: req.id,
      meta: { type: "ML", startDate: input.startDate, endDate: input.endDate },
    });
    const range = input.startDate === input.endDate ? input.startDate : `${input.startDate} – ${input.endDate}`;
    await notify(managerIds, `${me.name?.trim() || me.email} is on Menstrual Leave (${range}). Approved automatically, nothing to do.`, { href: "/attendance" });
    revalidatePath("/attendance");
    return { ok: true, message: "Your Menstrual Leave is approved. Your manager has been told." };
  }

  // Every other type waits for the manager's approval.
  const req = await prisma.leaveWfhRequest.create({
    data: {
      userId: user.id,
      type: input.type,
      startDate: start,
      endDate: end,
      reason: input.reason?.trim() || null,
      approverId: managerIds[0],
    },
  });

  await audit({
    actorId: user.id, actorEmail: user.email, action: "leavewfh.request", target: req.id,
    meta: { type: input.type, startDate: input.startDate, endDate: input.endDate },
  });

  const label = TYPE_LABEL[input.type];
  await notify(
    managerIds,
    `${me.name?.trim() || me.email} asked for ${label} (${input.startDate} – ${input.endDate}).`,
    { href: "/attendance" }
  );

  // And an email to each manager, with Approve / Deny that work from the email itself.
  await emailManagersAboutRequest(req.id);

  revalidatePath("/attendance");
  return { ok: true, message: "Your request was sent to your manager." };
}

/** Declared public holidays (YYYY-MM-DD), so the comp off calendar can offer only non-working days. */
export async function publicHolidayDatesAction(): Promise<{ ok: true; dates: string[] } | { ok: false; message: string }> {
  await requireUser();
  return { ok: true, dates: [...(await publicHolidaySet())] };
}

/** The signed-in person's own requests, newest first. */
export async function myLeaveWfhRequestsAction(): Promise<{ ok: true; rows: LeaveWfhRow[] } | { ok: false; message: string }> {
  const user = await requireUser();
  const [rows, holidays] = await Promise.all([
    prisma.leaveWfhRequest.findMany({ where: { userId: user.id, status: { not: "DELETED" } }, orderBy: { createdAt: "desc" } }),
    publicHolidaySet(),
  ]);
  return { ok: true, rows: rows.map((r) => toRow(r, holidays)) };
}

/**
 * Requests waiting on the signed-in person as approver: those of the people
 * they manage now (User.managerId or UserManager), the same rule
 * decideLeaveWfh checks. Super Admin sees every pending request, as a safety net.
 */
export async function requestsToApproveAction(): Promise<{ ok: true; rows: LeaveWfhRow[] } | { ok: false; message: string }> {
  const user = await requireUser();
  const isSuper = user.role === "SUPER_ADMIN";
  const rows = await prisma.leaveWfhRequest.findMany({
    where: isSuper
      ? { status: "PENDING" }
      : { status: "PENDING", userId: { not: user.id }, user: managedByWhere(user.id) },
    orderBy: { createdAt: "asc" },
    include: { user: { select: { name: true, email: true } } },
  });
  const holidays = await publicHolidaySet();
  return { ok: true, rows: rows.map((r) => toRow(r, holidays)) };
}

/**
 * Approve or deny a request. Only its approver (or the Super Admin) may
 * decide. Approving grants permission for those days only — it does not
 * write any attendance itself; presence still has to be proven by clocking
 * in, same as an ordinary office day.
 */
export async function decideLeaveWfhAction(
  requestId: string,
  action: "approve" | "deny",
  note?: string
): Promise<Result> {
  const user = await requireUser();
  if ((note ?? "").length > 2000) return { ok: false, message: "Keep the note under 2000 characters." };
  const res = await decideLeaveWfh({ requestId, action, note, via: "In-app", actor: { id: user.id, email: user.email ?? "", role: user.role } });
  return res.ok ? { ok: true } : res;
}

/**
 * Admin: delete a leave record. Anything it took from or gave to a balance is
 * put back first, so the person's used and left figures change with it:
 * approved leave returns its Earned / Sick / Menstrual days, and an approved
 * comp off takes back the Earned Leave it credited. The record isn't wiped:
 * it's marked DELETED (hidden everywhere, kept for the audit trail).
 */
export async function deleteLeaveRecordAction(id: string): Promise<Result> {
  const user = await requireUser();
  if (!canEditTeam(user)) return { ok: false, message: "You can't delete leave records." };
  const req = await prisma.leaveWfhRequest.findUnique({ where: { id } });
  if (!req || req.status === "DELETED") return { ok: false, message: "That record no longer exists." };

  await prisma.$transaction(async (tx) => {
    const marked = await tx.leaveWfhRequest.updateMany({ where: { id, status: req.status }, data: { status: "DELETED" } });
    if (marked.count === 1 && req.status === "APPROVED") await undoApprovalEffects(tx, req);
  });

  await audit({
    actorId: user.id, actorEmail: user.email, action: "leavewfh.delete", target: id,
    meta: { userId: req.userId, type: req.type, status: req.status, startDate: toISODate(req.startDate), endDate: toISODate(req.endDate), elDays: req.elDays, slDays: req.slDays, mlDays: req.mlDays, creditDays: req.creditDays },
  });
  revalidatePath("/attendance");
  return { ok: true, message: req.status === "APPROVED" ? "Deleted. Its days are back on the balance." : "Deleted." };
}

/** Admin: email the manager(s) about one pending request again, with one-click Approve / Deny. */
export async function emailManagerAboutRequestAction(id: string): Promise<Result> {
  const user = await requireUser();
  if (!canEditTeam(user)) return { ok: false, message: "You can't send these emails." };
  const sent = await emailManagersAboutRequest(id);
  await audit({ actorId: user.id, actorEmail: user.email, action: "leavewfh.email_manager", target: id, meta: { emails: sent } });
  return sent > 0
    ? { ok: true, message: `Emailed ${sent} manager${sent === 1 ? "" : "s"}.` }
    : { ok: false, message: "No email sent: the request isn't pending, or the person has no active manager." };
}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/**
 * Put back what an approved request took from (or gave to) a balance:
 * approved leave returns its Earned / Sick / Menstrual days, and an approved
 * comp off takes back the Earned Leave it credited.
 */
async function undoApprovalEffects(tx: Tx, req: { userId: string; type: string; elDays: number; slDays: number; mlDays: number; creditDays: number }): Promise<void> {
  if (req.type === "COMPOFF") {
    if (req.creditDays > 0) await tx.user.update({ where: { id: req.userId }, data: { elBalance: { decrement: req.creditDays }, elAccrued: { decrement: req.creditDays } } });
    return;
  }
  if (req.elDays > 0 || req.slDays > 0 || req.mlDays > 0) {
    await tx.user.update({
      where: { id: req.userId },
      data: { elBalance: { increment: req.elDays }, slBalance: { increment: req.slDays }, mlBalance: { increment: req.mlDays } },
    });
  }
}

/** How long after asking an employee can still cancel their own request. After that only an admin can. */
const SELF_CANCEL_MS = 24 * 60 * 60 * 1000;

/**
 * Cancel a pending request: it stays on record as CANCELLED with who did it
 * and when (never removed). Only a request still waiting on a decision can be
 * cancelled; once approved it stands (an admin can still delete a wrong record).
 * Shared by the employee's own Cancel and an admin's.
 */
async function cancelRequest(
  req: { id: string; userId: string; type: string; status: string; startDate: Date; endDate: Date; elDays: number; slDays: number; mlDays: number; creditDays: number },
  actor: { id: string; email?: string | null; name?: string | null },
  byAdmin: boolean
): Promise<Result> {
  const byName = actor.name?.trim() || actor.email || "Admin";
  const done = await prisma.$transaction(async (tx) => {
    const marked = await tx.leaveWfhRequest.updateMany({
      where: { id: req.id, status: req.status },
      data: { status: "CANCELLED", cancelledAt: new Date(), cancelledById: actor.id, cancelledByName: byName },
    });
    return marked.count === 1;
  });
  if (!done) return { ok: false, message: "That request changed in the meantime. Reload and try again." };

  await audit({
    actorId: actor.id, actorEmail: actor.email, action: byAdmin ? "leavewfh.admin_cancel" : "leavewfh.cancel", target: req.id,
    meta: { userId: req.userId, type: req.type, status: req.status, startDate: toISODate(req.startDate), endDate: toISODate(req.endDate), elDays: req.elDays, slDays: req.slDays, mlDays: req.mlDays, creditDays: req.creditDays },
  });
  const range = req.startDate.getTime() === req.endDate.getTime() ? toISODate(req.startDate) : `${toISODate(req.startDate)} to ${toISODate(req.endDate)}`;
  if (byAdmin && req.userId !== actor.id) {
    await notify([req.userId], `${byName} cancelled your ${TYPE_LABEL[req.type as LeaveType] ?? "request"} (${range}).`, { href: "/attendance" });
  }
  revalidatePath("/attendance");
  return { ok: true, message: "Cancelled." };
}

/**
 * Cancel one's own pending request within 24 hours of asking. After that only
 * an admin can cancel it, from Team Records. An approved request can't be
 * cancelled by anyone.
 */
export async function cancelLeaveWfhAction(requestId: string): Promise<Result> {
  const user = await requireUser();
  const req = await prisma.leaveWfhRequest.findUnique({ where: { id: requestId } });
  if (!req || req.userId !== user.id || req.status === "DELETED") return { ok: false, message: "That request isn't yours." };
  if (req.status === "APPROVED") return { ok: false, message: "This request is already approved, so it can't be cancelled." };
  if (req.status !== "PENDING") return { ok: false, message: "That request can't be cancelled any more." };
  if (Date.now() - req.createdAt.getTime() > SELF_CANCEL_MS) {
    return { ok: false, message: "It's been more than 24 hours since you asked, so only an admin can cancel this now." };
  }
  return cancelRequest(req, user, false);
}

/** Admin: cancel anyone's pending request, any time. Kept on record as cancelled, by whom and when. Approved requests can't be cancelled. */
export async function adminCancelLeaveRecordAction(id: string): Promise<Result> {
  const user = await requireUser();
  if (!canEditTeam(user)) return { ok: false, message: "You can't cancel other people's requests." };
  const req = await prisma.leaveWfhRequest.findUnique({ where: { id } });
  if (!req || req.status === "DELETED") return { ok: false, message: "That record no longer exists." };
  if (req.status === "APPROVED") return { ok: false, message: "This request is already approved, so it can't be cancelled." };
  if (req.status !== "PENDING") return { ok: false, message: "Only pending requests can be cancelled." };
  return cancelRequest(req, user, true);
}

// ==========================================
// Admin: who manages whom
// ==========================================

export type ManagedPersonRow = { id: string; name: string; email: string; managerIds: string[] };

/** Every active employee with their current manager, for the admin screen. */
export async function listManagerAssignmentsAction(): Promise<
  { ok: true; rows: ManagedPersonRow[] } | { ok: false; message: string }
> {
  const user = await requireUser();
  // Also Team Records' people filter, so whoever may view it may read this.
  if (!isAdmin(user) && !canViewTeam(user)) return { ok: false, message: "You can't manage this." };

  const users = await prisma.user.findMany({
    where: { status: "ACTIVE", userType: "EMPLOYEE", role: { name: { not: "SUPER_ADMIN" } } },
    orderBy: { name: "asc" },
    select: { id: true, name: true, email: true, managerId: true, managers: { select: { managerId: true } } },
  });
  return {
    ok: true,
    rows: users.map((u) => ({
      id: u.id, name: u.name?.trim() || u.email, email: u.email,
      managerIds: [...new Set([...(u.managerId ? [u.managerId] : []), ...u.managers.map((m) => m.managerId)])],
    })),
  };
}

/** Set one person's managers (any number, or none). Admin only. Any of them can approve that person's requests. */
export async function setEmployeeManagersAction(userId: string, managerIds: string[]): Promise<Result> {
  const user = await requireUser();
  if (!isAdmin(user)) return { ok: false, message: "You can't manage this." };
  const ids = [...new Set(managerIds)];
  if (ids.includes(userId)) return { ok: false, message: "Someone can't be their own manager." };
  for (const m of ids) {
    if (await wouldCreateManagerCycle(userId, m)) return { ok: false, message: "That would create a reporting loop." };
  }
  const valid = await prisma.user.count({ where: { id: { in: ids } } });
  if (valid !== ids.length) return { ok: false, message: "One of those people no longer exists." };

  await prisma.$transaction([
    prisma.userManager.deleteMany({ where: { userId } }),
    ...(ids.length ? [prisma.userManager.createMany({ data: ids.map((managerId) => ({ userId, managerId })) })] : []),
    prisma.user.update({ where: { id: userId }, data: { managerId: ids[0] ?? null } }),
  ]);
  await audit({ actorId: user.id, actorEmail: user.email, action: "leavewfh.set_manager", target: userId, meta: { managerIds: ids } });
  revalidatePath("/admin/managers");
  return { ok: true };
}

// ==========================================
// Admin: attendance export
// ==========================================

export type ExportablePerson = { id: string; name: string; email: string };

/** Every active employee, for the export screen's people picker. Admin only. */
export async function listExportablePeopleAction(): Promise<
  { ok: true; rows: ExportablePerson[] } | { ok: false; message: string }
> {
  const user = await requireUser();
  if (!canViewTeam(user)) return { ok: false, message: "You can't export attendance." };

  const users = await prisma.user.findMany({
    where: { status: "ACTIVE", userType: "EMPLOYEE", role: { name: { not: "SUPER_ADMIN" } } },
    orderBy: { name: "asc" },
    select: { id: true, name: true, email: true },
  });
  return { ok: true, rows: users.map((u) => ({ id: u.id, name: u.name?.trim() || u.email, email: u.email })) };
}

/**
 * Build an .xlsx of everyone's combined clock events (online + any uploaded
 * office export) for the chosen people and date range, matching the
 * office's badge-access export shape. Admin only — returned as base64
 * since a server action can't stream a file download; the client decodes
 * it into a Blob.
 */
export async function exportAttendanceAction(input: {
  userIds: string[] | "ALL";
  startDate: string;
  endDate: string;
}): Promise<{ ok: true; base64: string; fileName: string } | { ok: false; message: string }> {
  const user = await requireUser();
  if (!canViewTeam(user)) return { ok: false, message: "You can't export attendance." };

  const start = parseISODate(input.startDate);
  const end = parseISODate(input.endDate);
  if (!start || !end) return { ok: false, message: "Please choose valid dates." };
  if (end < start) return { ok: false, message: "The last day can't be before the first." };

  const { buffer, fileName } = await buildAttendanceExport({ userIds: input.userIds, startDate: start, endDate: end });
  await audit({
    actorId: user.id, actorEmail: user.email, action: "attendance.export",
    meta: { startDate: input.startDate, endDate: input.endDate, userIds: input.userIds },
  });

  return { ok: true, base64: Buffer.from(buffer).toString("base64"), fileName };
}

/** The same combined events as the export, but for an on-page table instead of a file. Admin only. */
export async function browseAttendanceAction(input: {
  userIds: string[] | "ALL";
  startDate: string;
  endDate: string;
}): Promise<{ ok: true; rows: AttendanceBrowseRow[] } | { ok: false; message: string }> {
  const user = await requireUser();
  if (!canViewTeam(user)) return { ok: false, message: "You can't view attendance." };

  const start = parseISODate(input.startDate);
  const end = parseISODate(input.endDate);
  if (!start || !end) return { ok: false, message: "Please choose valid dates." };
  if (end < start) return { ok: false, message: "The last day can't be before the first." };

  const rows = await browseAttendance({ userIds: input.userIds, startDate: start, endDate: end });
  return { ok: true, rows };
}

/**
 * Upload the office's own badge-access export (.xlsx) so it merges into the
 * same attendance data as everyone's online clock events. Admin only.
 * Received as base64 — a server action can't take a raw file upload any
 * more simply than that.
 */
export async function uploadOfficeAttendanceAction(
  base64: string
): Promise<
  | { ok: true; inserted: number; duplicates: number; ignored: number; range: { from: string; to: string } | null; unmatched: { name: string; email: string; count: number }[] }
  | { ok: false; message: string }
> {
  const user = await requireUser();
  if (!canEditTeam(user)) return { ok: false, message: "You can't upload attendance." };

  const bytes = Buffer.from(base64, "base64");
  const result = await ingestOfficeAttendance(bytes);
  if ("error" in result) return { ok: false, message: result.error };

  await audit({
    actorId: user.id, actorEmail: user.email, action: "attendance.upload_office",
    meta: { inserted: result.inserted, duplicates: result.duplicates, unmatchedCount: result.unmatched.length },
  });

  revalidatePath("/attendance");
  return { ok: true, ...result };
}

/** Swipes from an uploaded sheet that matched no account, grouped by the name on the sheet, with likely accounts. Admin only. */
export async function listUnverifiedAttendanceAction(): Promise<{ ok: true; groups: UnverifiedGroup[] } | { ok: false; message: string }> {
  const user = await requireUser();
  if (!canEditTeam(user)) return { ok: false, message: "You can't view attendance." };
  return { ok: true, groups: await listUnverified() };
}

/** Confirm "this sheet name is this person". Their swipes join the log, and later uploads recognise the name. Admin only. */
export async function verifyAttendanceNameAction(input: { name: string; email: string; userId: string }): Promise<Result> {
  const actor = await requireUser();
  if (!canEditTeam(actor)) return { ok: false, message: "You can't change attendance." };
  const person = await prisma.user.findUnique({ where: { id: input.userId }, select: { name: true, email: true } });
  if (!person) return { ok: false, message: "That person no longer exists." };

  const res = await verifyUnverified(input.name, input.email, input.userId, actor.name?.trim() || actor.email || "Admin");
  await audit({
    actorId: actor.id, actorEmail: actor.email, action: "attendance.verify_name", target: person.email,
    meta: { sheetName: input.name, sheetEmail: input.email, ...res },
  });
  revalidatePath("/attendance");
  return { ok: true, message: `Added ${res.added} entr${res.added === 1 ? "y" : "ies"} to ${person.name?.trim() || person.email}. Future uploads will match "${input.name}" to them.` };
}

/**
 * Confirm several sheet names at once, each to the person the uploader picked
 * (the closest match, preselected). Same as confirming them one by one.
 * Admin only.
 */
export async function verifyAttendanceNamesAction(list: { name: string; email: string; userId: string }[]): Promise<Result> {
  const actor = await requireUser();
  if (!canEditTeam(actor)) return { ok: false, message: "You can't change attendance." };
  const items = (Array.isArray(list) ? list : []).filter((x) => x && typeof x.userId === "string" && x.userId && typeof x.name === "string" && typeof x.email === "string").slice(0, 200);
  if (items.length === 0) return { ok: false, message: "Pick who each name is first." };
  const people = await prisma.user.findMany({ where: { id: { in: items.map((x) => x.userId) } }, select: { id: true, name: true, email: true } });
  const byId = new Map(people.map((p) => [p.id, p]));
  const by = actor.name?.trim() || actor.email || "Admin";
  let added = 0, names = 0;
  for (const x of items) {
    const person = byId.get(x.userId);
    if (!person) continue;
    const res = await verifyUnverified(x.name, x.email, x.userId, by);
    added += res.added; names++;
    await audit({
      actorId: actor.id, actorEmail: actor.email, action: "attendance.verify_name", target: person.email,
      meta: { sheetName: x.name, sheetEmail: x.email, bulk: true, ...res },
    });
  }
  revalidatePath("/attendance");
  return { ok: true, message: `Matched ${names} name${names === 1 ? "" : "s"}: ${added} entr${added === 1 ? "y" : "ies"} added. Future uploads will match these names automatically.` };
}

/** Mark a sheet name as not staff. Its swipes are dropped and later uploads skip it. Admin only. */
export async function ignoreAttendanceNameAction(input: { name: string; email: string }): Promise<Result> {
  const actor = await requireUser();
  if (!canEditTeam(actor)) return { ok: false, message: "You can't change attendance." };
  const res = await ignoreUnverified(input.name, input.email, actor.name?.trim() || actor.email || "Admin");
  await audit({
    actorId: actor.id, actorEmail: actor.email, action: "attendance.ignore_name",
    meta: { sheetName: input.name, sheetEmail: input.email, removed: res.removed },
  });
  revalidatePath("/attendance");
  return { ok: true, message: `Ignoring "${input.name}" from now on.` };
}

/**
 * Admin corrections to the attendance log: add a missed entry, change one's
 * time, or remove a wrong one. Every change is audited. Times are as people
 * read them (IST); an exact repeat of an existing entry is refused rather
 * than silently doubled.
 */
export async function addAttendanceEventAction(input: { userId: string; date: string; time: string }): Promise<Result> {
  const actor = await requireUser();
  if (!canEditTeam(actor)) return { ok: false, message: "You can't change attendance." };
  const at = istInstant(input.date, input.time);
  if (!at) return { ok: false, message: "Enter a valid date and time." };
  const person = await prisma.user.findUnique({ where: { id: input.userId }, select: { email: true } });
  if (!person) return { ok: false, message: "That person no longer exists." };

  // An entry deleted earlier at this exact time comes back rather than clashing with the new one.
  const restored = await prisma.attendanceEvent.updateMany({
    where: { userId: input.userId, time: at.time, source: "OFFLINE", deletedAt: { not: null } },
    data: { deletedAt: null, deletedById: null, date: at.date },
  });
  if (restored.count === 0) {
    try {
      await prisma.attendanceEvent.create({ data: { userId: input.userId, date: at.date, time: at.time, source: "OFFLINE" } });
    } catch {
      return { ok: false, message: "There's already an entry at that exact time." };
    }
  }
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "attendance.add", target: person.email, meta: { date: input.date, time: input.time } });
  revalidatePath("/attendance");
  return { ok: true };
}

export async function updateAttendanceEventAction(input: { id: string; date: string; time: string }): Promise<Result> {
  const actor = await requireUser();
  if (!canEditTeam(actor)) return { ok: false, message: "You can't change attendance." };
  const at = istInstant(input.date, input.time);
  if (!at) return { ok: false, message: "Enter a valid date and time." };
  const current = await prisma.attendanceEvent.findUnique({ where: { id: input.id }, include: { user: { select: { email: true } } } });
  if (!current || current.deletedAt) return { ok: false, message: "That entry no longer exists." };

  try {
    await prisma.attendanceEvent.update({ where: { id: input.id }, data: { date: at.date, time: at.time } });
  } catch {
    return { ok: false, message: "There's already an entry at that exact time." };
  }
  await audit({
    actorId: actor.id, actorEmail: actor.email, action: "attendance.update", target: current.user.email,
    meta: { from: current.time.toISOString(), to: at.time.toISOString() },
  });
  revalidatePath("/attendance");
  return { ok: true };
}

export async function deleteAttendanceEventAction(id: string): Promise<Result> {
  const actor = await requireUser();
  if (!canEditTeam(actor)) return { ok: false, message: "You can't change attendance." };
  const current = await prisma.attendanceEvent.findUnique({ where: { id }, include: { user: { select: { email: true } } } });
  if (!current || current.deletedAt) return { ok: true }; // already gone
  // Soft delete: hidden from every view, total and export, kept in the record.
  await prisma.attendanceEvent.update({ where: { id }, data: { deletedAt: new Date(), deletedById: actor.id } });
  await audit({
    actorId: actor.id, actorEmail: actor.email, action: "attendance.delete", target: current.user.email,
    meta: { time: current.time.toISOString(), source: current.source },
  });
  revalidatePath("/attendance");
  return { ok: true };
}

/** Remove every entry a person has on one day (e.g. a day that was recorded by mistake). Admin only. */
export async function deleteAttendanceDayAction(input: { userId: string; date: string }): Promise<Result> {
  const actor = await requireUser();
  if (!canEditTeam(actor)) return { ok: false, message: "You can't change attendance." };
  const day = parseISODate(input.date);
  if (!day) return { ok: false, message: "Choose a valid day." };
  const person = await prisma.user.findUnique({ where: { id: input.userId }, select: { email: true } });
  if (!person) return { ok: false, message: "That person no longer exists." };

  // Soft delete, like a single entry: hidden everywhere, kept in the record.
  const res = await prisma.attendanceEvent.updateMany({ where: { userId: input.userId, date: day, deletedAt: null }, data: { deletedAt: new Date(), deletedById: actor.id } });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "attendance.delete_day", target: person.email, meta: { date: input.date, removed: res.count } });
  revalidatePath("/attendance");
  return { ok: true };
}

// ==========================================
// Leave balances
// ==========================================

/** `remote`: works from home every day, so Work From Home isn't something to apply for. */
export type LeaveBalances = LeaveSummary & { remote: boolean };

/** The signed-in person's own leave position — accrued, used and available per type — for the balance card. */
export async function myLeaveBalancesAction(): Promise<{ ok: true; balances: LeaveBalances } | { ok: false; message: string }> {
  const user = await requireUser();
  const [summary, me] = await Promise.all([
    getLeaveSummary(user.id),
    prisma.user.findUnique({ where: { id: user.id }, select: { workMode: true } }),
  ]);
  if (!summary) return { ok: false, message: "Account not found." };
  return { ok: true, balances: { ...summary, remote: me?.workMode === "REMOTE" } };
}

// ==========================================
// Admin: everyone's leave balances, and adding/removing days
// ==========================================

export type LeaveBalanceRow = {
  id: string; name: string; email: string; summary: LeaveSummary;
  /** How far "left" is from "accrued - used", per type; 0 when the numbers add up. */
  off: { el: number; sl: number };
};

/** Left should always equal accrued - used. The difference, per type (0 = adds up). */
function balanceOff(s: LeaveSummary): { el: number; sl: number } {
  const r = (n: number) => Math.round(n * 10) / 10;
  return { el: r(s.el.available - (s.el.accrued - s.el.used)), sl: r(s.sl.available - (s.sl.accrued - s.sl.used)) };
}

/** Every active full-time employee's leave position, for the admin screen. `skipped` counts people with no leave account (interns, freelancers). */
export async function listLeaveBalancesAction(): Promise<
  { ok: true; rows: LeaveBalanceRow[]; skipped: number } | { ok: false; message: string }
> {
  const user = await requireUser();
  if (!canViewTeam(user)) return { ok: false, message: "You can't view leave balances." };

  const people = await prisma.user.findMany({
    where: { status: "ACTIVE", userType: "EMPLOYEE", role: { name: { not: "SUPER_ADMIN" } } },
    orderBy: { name: "asc" },
    select: { id: true, name: true, email: true, employmentType: true },
  });
  const full = people.filter((p) => p.employmentType === "FULL_TIME");
  const rows = (
    await Promise.all(
      full.map(async (p) => {
        const summary = await getLeaveSummary(p.id);
        return summary ? { id: p.id, name: p.name?.trim() || p.email, email: p.email, summary, off: balanceOff(summary) } : null;
      })
    )
  ).filter((r): r is LeaveBalanceRow => r !== null);
  return { ok: true, rows, skipped: people.length - full.length };
}

/**
 * Admin: bring a balance back in line with its record, so "left" is exactly
 * accrued - used again for Earned and Sick Leave. Only the balance moves (the
 * accrued and used figures come from the credits and approved requests, which
 * are the source of truth), and each correction is written to the audit log.
 */
export async function fixLeaveBalancesAction(userIds: string[]): Promise<Result> {
  const actor = await requireUser();
  if (!canEditTeam(actor)) return { ok: false, message: "You can't change leave balances." };
  let fixed = 0;
  for (const id of userIds.slice(0, 500)) {
    const summary = await getLeaveSummary(id);
    if (!summary) continue;
    const off = balanceOff(summary);
    if (off.el === 0 && off.sl === 0) continue;
    const el = Math.round((summary.el.accrued - summary.el.used) * 10) / 10;
    const sl = Math.round((summary.sl.accrued - summary.sl.used) * 10) / 10;
    await prisma.user.update({ where: { id }, data: { elBalance: Math.max(0, el), slBalance: Math.max(0, sl) } });
    await audit({
      actorId: actor.id, actorEmail: actor.email, action: "leave.balance_fix", target: id,
      meta: { elFrom: summary.el.available, elTo: Math.max(0, el), slFrom: summary.sl.available, slTo: Math.max(0, sl) },
    });
    fixed++;
  }
  revalidatePath("/attendance");
  return { ok: true, message: fixed === 0 ? "Every balance already adds up." : `Fixed ${fixed} balance${fixed === 1 ? "" : "s"}.` };
}

const ADJUSTABLE_LABEL = { EL: "Earned Leave", SL: "Sick Leave", ML: "Menstrual Leave" } as const;

/**
 * Add days to (or, to correct a mistake, take days off) someone's Earned or
 * Sick Leave. Admin only; a reason is required. The balance and its
 * "accrued" counter move together, so accrued - used = left still holds,
 * and the change is recorded with who made it. Menstrual Leave (only for
 * people eligible for it) can be adjusted too, for the current month only:
 * it still resets to 1 on the 1st.
 */
export async function adjustLeaveBalanceAction(input: {
  userId: string;
  type: "EL" | "SL" | "ML";
  days: number;
  reason: string;
}): Promise<Result> {
  const actor = await requireUser();
  if (!canEditTeam(actor)) return { ok: false, message: "You can't change leave balances." };
  if (input.type !== "EL" && input.type !== "SL" && input.type !== "ML") return { ok: false, message: "Choose Earned, Sick or Menstrual Leave." };

  const days = Math.round(Number(input.days) * 10) / 10;
  if (!Number.isFinite(days) || days === 0) return { ok: false, message: "Enter the number of days to add (or a negative number to remove)." };
  if (!Number.isInteger(days * 2)) return { ok: false, message: "Use whole or half days, like 1, 1.5 or -0.5." };
  if (Math.abs(days) > 60) return { ok: false, message: "That's more than 60 days at once. Check the number." };
  const reason = input.reason.trim();
  if (reason.length < 3) return { ok: false, message: "Give a reason, so the change can be explained later." };

  await catchUpLeaveAccount(input.userId); // so the adjustment lands on a current, set-up account
  const target = await prisma.user.findUnique({
    where: { id: input.userId },
    select: { name: true, email: true, employmentType: true, gender: true, elBalance: true, slBalance: true, mlBalance: true },
  });
  if (!target) return { ok: false, message: "That person no longer exists." };
  if (target.employmentType !== "FULL_TIME") return { ok: false, message: "Only full-time employees have a leave account." };
  // Same eligibility rule as the balances table and applying for it.
  if (input.type === "ML" && target.gender !== "FEMALE") return { ok: false, message: "Menstrual Leave isn't available for this person." };

  const current = input.type === "EL" ? target.elBalance : input.type === "SL" ? target.slBalance : target.mlBalance;
  if (current + days < 0) return { ok: false, message: `They only have ${current} ${ADJUSTABLE_LABEL[input.type]} day(s), so that would take it below zero.` };

  if (input.type === "ML") {
    // The ledger entry is the source: the monthly balance is worked out from
    // it (1 + this month's adjustments - taken), so it can't drift, and the
    // 1st of next month resets it to 1 as usual.
    await prisma.leaveAdjustment.create({
      data: { userId: input.userId, type: "ML", days, reason, createdById: actor.id, createdByName: actor.name?.trim() || actor.email || "Admin" },
    });
    await catchUpLeaveAccount(input.userId);
  } else await prisma.$transaction([
    prisma.user.update({
      where: { id: input.userId },
      data: input.type === "EL"
        ? { elBalance: { increment: days }, elAccrued: { increment: days } }
        : { slBalance: { increment: days }, slAccrued: { increment: days } },
    }),
    prisma.leaveAdjustment.create({
      data: { userId: input.userId, type: input.type, days, reason, createdById: actor.id, createdByName: actor.name?.trim() || actor.email || "Admin" },
    }),
  ]);

  await audit({
    actorId: actor.id, actorEmail: actor.email, action: "leave.adjust", target: target.email,
    meta: { type: input.type, days, reason },
  });
  await notify(
    [input.userId],
    `${actor.name?.trim() || "An admin"} ${days > 0 ? "added" : "removed"} ${Math.abs(days)} ${ADJUSTABLE_LABEL[input.type]} day(s): ${reason}`,
    { href: "/attendance?tab=apply" }
  );

  revalidatePath("/attendance");
  revalidatePath("/attendance");
  return { ok: true, message: `${days > 0 ? "Added" : "Removed"} ${Math.abs(days)} day(s) ${days > 0 ? "to" : "from"} ${target.name?.trim() || target.email}.` };
}

export type LeaveAdjustmentRow = { id: string; userId: string; person: string; type: "EL" | "SL" | "ML"; days: number; reason: string; by: string; at: string };

/** The latest admin adjustments, newest first, so there's a visible trail. */
export async function listLeaveAdjustmentsAction(): Promise<{ ok: true; rows: LeaveAdjustmentRow[] } | { ok: false; message: string }> {
  const user = await requireUser();
  if (!canViewTeam(user)) return { ok: false, message: "You can't view leave balances." };
  const rows = await prisma.leaveAdjustment.findMany({
    orderBy: { createdAt: "desc" },
    take: 30,
    include: { user: { select: { name: true, email: true } } },
  });
  return {
    ok: true,
    rows: rows.map((r) => ({
      id: r.id,
      userId: r.userId,
      person: r.user.name?.trim() || r.user.email,
      type: r.type as "EL" | "SL" | "ML",
      days: r.days,
      reason: r.reason,
      by: r.createdByName,
      at: r.createdAt.toISOString(),
    })),
  };
}

/** The signed-in person's own credit history: how their Earned and Sick Leave got to where it is. */
export async function myCreditHistoryAction(): Promise<{ ok: true; rows: CreditHistoryRow[] } | { ok: false; message: string }> {
  const user = await requireUser();
  const rows = await buildCreditHistory(user.id);
  return { ok: true, rows: rows ?? [] };
}

/** The same statement for anyone, for an admin looking into someone's balance. */
export async function creditHistoryForAction(userId: string): Promise<{ ok: true; rows: CreditHistoryRow[] } | { ok: false; message: string }> {
  const user = await requireUser();
  if (!canViewTeam(user)) return { ok: false, message: "You can't view leave balances." };
  const rows = await buildCreditHistory(userId);
  return { ok: true, rows: rows ?? [] };
}

export type LeaveRecordRow = {
  id: string;
  userId: string;
  person: string;
  type: LeaveType;
  startDate: string;
  endDate: string;
  status: RequestStatus;
  reason: string | null;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
  approverName: string | null;
  workingDays: number;
  elDays: number;
  slDays: number;
  mlDays: number;
  lopDays: number;
  creditDays: number;
  /** Days the request covers, for display (see displayDays). */
  days: number;
  cancelledAt: string | null;
  cancelledByName: string | null;
  /** True when the person cancelled it themselves. */
  cancelledBySelf: boolean;
};

/**
 * Everyone's leave and WFH requests, past and present, newest first — the
 * record an admin reads to see who was off when. Admin only.
 */
export async function listLeaveRecordsAction(input: {
  userId?: string | null;
  type?: LeaveType | null;
  /** Several types at once (the checkbox filter); wins over `type` when given. */
  types?: LeaveType[] | null;
  status?: RequestStatus | null;
  from?: string | null;
  to?: string | null;
}): Promise<{ ok: true; rows: LeaveRecordRow[]; truncated: boolean } | { ok: false; message: string }> {
  const user = await requireUser();
  if (!canViewTeam(user)) return { ok: false, message: "You can't view leave records." };

  const from = input.from ? parseISODate(input.from) : null;
  const to = input.to ? parseISODate(input.to) : null;
  if ((input.from && !from) || (input.to && !to)) return { ok: false, message: "Please choose valid dates." };
  if (from && to && to < from) return { ok: false, message: "The last day can't be before the first." };

  const LIMIT = 500;
  const holidays = await publicHolidaySet();
  const rows = await prisma.leaveWfhRequest.findMany({
    where: {
      ...(input.userId ? { userId: input.userId } : {}),
      ...(input.types?.length ? { type: { in: input.types } } : input.type ? { type: input.type } : {}),
      ...(input.status ? { status: input.status } : { status: { not: "DELETED" } }),
      // Overlapping the chosen window, so a leave that straddles its edge still shows.
      ...(from ? { endDate: { gte: from } } : {}),
      ...(to ? { startDate: { lte: to } } : {}),
    },
    orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
    take: LIMIT,
    include: { user: { select: { name: true, email: true } }, approver: { select: { name: true, email: true } } },
  });
  return {
    ok: true,
    truncated: rows.length === LIMIT,
    rows: rows.map((r) => ({
      id: r.id,
      userId: r.userId,
      person: r.user.name?.trim() || r.user.email,
      type: r.type as LeaveType,
      startDate: toISODate(r.startDate),
      endDate: toISODate(r.endDate),
      status: r.status as RequestStatus,
      reason: r.reason,
      decisionNote: cleanNote(r.decisionNote),
      decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
      approverName: r.approver ? r.approver.name?.trim() || r.approver.email : null,
      workingDays: r.workingDays, elDays: r.elDays, slDays: r.slDays, mlDays: r.mlDays, lopDays: r.lopDays, creditDays: r.creditDays,
      days: displayDays(r, holidays),
      cancelledAt: r.cancelledAt ? r.cancelledAt.toISOString() : null,
      cancelledByName: r.cancelledByName,
      cancelledBySelf: !!r.cancelledById && r.cancelledById === r.userId,
    })),
  };
}

/** What an import of the old Time Off history would bring in, without doing it. Admin only. */
export async function previewLegacyLeaveAction(): Promise<{ ok: true; preview: LegacyPreview } | { ok: false; message: string }> {
  const user = await requireUser();
  if (!canEditTeam(user)) return { ok: false, message: "You can't import leave history." };
  return { ok: true, preview: await previewLegacyLeave() };
}

/** Copy approved leave from the old Time Off module in as history. Safe to run again. Admin only. */
export async function importLegacyLeaveAction(): Promise<Result> {
  const actor = await requireUser();
  if (!canEditTeam(actor)) return { ok: false, message: "You can't import leave history." };
  const res = await importLegacyLeave();
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "leave.import_legacy", meta: res });
  revalidatePath("/attendance");
  return { ok: true, message: res.imported === 0 ? "Nothing new to import." : `Imported ${res.imported} earlier leave record${res.imported === 1 ? "" : "s"}.` };
}

// ==========================================
// Admin: Public Holiday calendar
// ==========================================

export type HolidayRow = { id: string; date: string; label: string };

/** Removed holidays stay in the table (soft delete) and are skipped everywhere. */
const LIVE_HOLIDAY = { deletedAt: null };

export async function listHolidaysAction(): Promise<{ ok: true; rows: HolidayRow[] } | { ok: false; message: string }> {
  const user = await requireUser();
  if (!canEditHolidays(user)) return { ok: false, message: "You can't manage the holiday calendar." };
  const rows = await prisma.publicHoliday.findMany({ where: LIVE_HOLIDAY, orderBy: { date: "asc" } });
  return { ok: true, rows: rows.map((r) => ({ id: r.id, date: toISODate(r.date), label: r.label })) };
}

/** The holiday calendar, read-only, for everyone (the Attendance page's Holidays popup). */
export async function holidayCalendarAction(): Promise<{ ok: true; rows: HolidayRow[] } | { ok: false; message: string }> {
  await requireUser();
  const rows = await prisma.publicHoliday.findMany({ where: LIVE_HOLIDAY, orderBy: { date: "asc" } });
  return { ok: true, rows: rows.map((r) => ({ id: r.id, date: toISODate(r.date), label: r.label })) };
}

export async function addHolidayAction(date: string, label: string): Promise<Result> {
  const user = await requireUser();
  if (!canEditHolidays(user)) return { ok: false, message: "You can't manage the holiday calendar." };
  const d = parseISODate(date);
  if (!d) return { ok: false, message: "Pick a valid date." };
  const cleanLabel = label.trim().slice(0, 80);
  if (!cleanLabel) return { ok: false, message: "Give the holiday a name." };

  const existing = await prisma.publicHoliday.findUnique({ where: { date: d } });
  if (existing && !existing.deletedAt) return { ok: false, message: "That date is already on the calendar." };
  try {
    if (existing) {
      // A removed holiday on that date: bring the row back under the new name (the date is unique).
      await prisma.publicHoliday.update({ where: { id: existing.id }, data: { label: cleanLabel, deletedAt: null, deletedById: null } });
    } else {
      await prisma.publicHoliday.create({ data: { date: d, label: cleanLabel } });
    }
  } catch {
    return { ok: false, message: "That date is already on the calendar." };
  }
  await audit({
    actorId: user.id, actorEmail: user.email, action: "leave.holiday_add", target: date,
    meta: existing ? { label: cleanLabel, restored: existing.id, previousLabel: existing.label } : { label: cleanLabel },
  });
  revalidatePath("/attendance");
  return { ok: true };
}

/** Rename a holiday or move it to another date. Admin only. */
export async function updateHolidayAction(input: { id: string; date: string; label: string }): Promise<Result> {
  const user = await requireUser();
  if (!canEditHolidays(user)) return { ok: false, message: "You can't manage the holiday calendar." };
  const d = parseISODate(input.date);
  if (!d) return { ok: false, message: "Pick a valid date." };
  const cleanLabel = input.label.trim().slice(0, 80);
  if (!cleanLabel) return { ok: false, message: "Give the holiday a name." };
  const current = await prisma.publicHoliday.findUnique({ where: { id: input.id } });
  if (!current || current.deletedAt) return { ok: false, message: "That holiday is no longer on the calendar." };

  const sameDay = current.date.getTime() === d.getTime();
  if (sameDay) {
    if (current.label !== cleanLabel) await prisma.publicHoliday.update({ where: { id: current.id }, data: { label: cleanLabel } });
  } else {
    const there = await prisma.publicHoliday.findUnique({ where: { date: d } });
    if (there && !there.deletedAt) return { ok: false, message: "That date is already on the calendar." };
    try {
      if (there) {
        // The new date holds a removed holiday: bring that row back with this name and
        // remove this one, so no row is ever deleted (the date is unique).
        await prisma.$transaction([
          prisma.publicHoliday.update({ where: { id: current.id }, data: { deletedAt: new Date(), deletedById: user.id } }),
          prisma.publicHoliday.update({ where: { id: there.id }, data: { label: cleanLabel, deletedAt: null, deletedById: null } }),
        ]);
      } else {
        await prisma.publicHoliday.update({ where: { id: current.id }, data: { date: d, label: cleanLabel } });
      }
    } catch {
      return { ok: false, message: "That date is already on the calendar." };
    }
  }
  await audit({
    actorId: user.id, actorEmail: user.email, action: "leave.holiday_update", target: input.date,
    meta: { id: current.id, fromDate: toISODate(current.date), fromLabel: current.label, toLabel: cleanLabel },
  });
  revalidatePath("/attendance");
  return { ok: true };
}

/** Take a holiday off the calendar. Soft: the row stays, marked removed (who and when). */
export async function removeHolidayAction(id: string): Promise<Result> {
  const user = await requireUser();
  if (!canEditHolidays(user)) return { ok: false, message: "You can't manage the holiday calendar." };
  const current = await prisma.publicHoliday.findUnique({ where: { id } });
  if (!current || current.deletedAt) return { ok: true }; // already gone
  await prisma.publicHoliday.update({ where: { id }, data: { deletedAt: new Date(), deletedById: user.id } });
  await audit({ actorId: user.id, actorEmail: user.email, action: "leave.holiday_remove", target: id, meta: { date: toISODate(current.date), label: current.label } });
  revalidatePath("/attendance");
  return { ok: true };
}

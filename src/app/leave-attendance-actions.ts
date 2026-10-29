"use server";

// Server actions for the new Attendance & Leave/WFH module. Kept in its own
// file, separate from src/app/actions.ts, so nothing existing has to be
// touched to add this.

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser, audit, notify, isAdminAccess } from "@/lib/core";
import {
  today,
  parseISODate,
  toISODate,
  datesBetween,
  wouldCreateManagerCycle,
  syncAttendanceForRequest,
  type DayType,
  type RequestType,
} from "@/lib/attendance-leave";

type Result = { ok: true; message?: string } | { ok: false; message: string };

function canUseModule(user: { userType: string }): boolean {
  // Same rule as "Raise ticket": every real employee, never an external login.
  return user.userType !== "EXTERNAL";
}

function isAdmin(user: { role: string; permissions: string[] }): boolean {
  return isAdminAccess(user);
}

// ==========================================
// Attendance
// ==========================================

export type AttendanceRow = {
  id: string;
  date: string; // YYYY-MM-DD
  clockIn: string | null; // ISO timestamp
  clockOut: string | null;
  dayType: DayType;
  note: string | null;
};

/** The signed-in person's own attendance for a month, newest first. Also returns today's row, if any. */
export async function myAttendanceAction(monthStart: string): Promise<
  { ok: false; message: string } | { ok: true; rows: AttendanceRow[]; todayRow: AttendanceRow | null }
> {
  const user = await requireUser();
  if (!canUseModule(user)) return { ok: false, message: "Attendance isn't available on this account." };

  const start = parseISODate(monthStart) ?? today();
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
  const rows = await prisma.attendanceRecord.findMany({
    where: { userId: user.id, date: { gte: start, lte: end } },
    orderBy: { date: "desc" },
  });
  const toRow = (r: (typeof rows)[number]): AttendanceRow => ({
    id: r.id,
    date: toISODate(r.date),
    clockIn: r.clockIn ? r.clockIn.toISOString() : null,
    clockOut: r.clockOut ? r.clockOut.toISOString() : null,
    dayType: r.dayType as DayType,
    note: r.note,
  });
  const todayIso = toISODate(today());
  const todayRow = rows.find((r) => toISODate(r.date) === todayIso);
  return { ok: true, rows: rows.map(toRow), todayRow: todayRow ? toRow(todayRow) : null };
}

/** Clock in for today. Creates today's row if it doesn't exist yet. */
export async function clockInAction(): Promise<Result> {
  const user = await requireUser();
  if (!canUseModule(user)) return { ok: false, message: "Attendance isn't available on this account." };

  const date = today();
  const existing = await prisma.attendanceRecord.findUnique({ where: { userId_date: { userId: user.id, date } } });
  if (existing?.clockIn) return { ok: false, message: "You've already clocked in today." };

  await prisma.attendanceRecord.upsert({
    where: { userId_date: { userId: user.id, date } },
    update: { clockIn: new Date() },
    create: { userId: user.id, date, clockIn: new Date() },
  });
  revalidatePath("/attendance");
  return { ok: true };
}

/** Clock out for today. Requires a clock-in already on record. */
export async function clockOutAction(): Promise<Result> {
  const user = await requireUser();
  if (!canUseModule(user)) return { ok: false, message: "Attendance isn't available on this account." };

  const date = today();
  const existing = await prisma.attendanceRecord.findUnique({ where: { userId_date: { userId: user.id, date } } });
  if (!existing?.clockIn) return { ok: false, message: "Clock in first." };
  if (existing.clockOut) return { ok: false, message: "You've already clocked out today." };

  await prisma.attendanceRecord.update({ where: { id: existing.id }, data: { clockOut: new Date() } });
  revalidatePath("/attendance");
  return { ok: true };
}

/** Set today's day type (e.g. mark it Work From Home or Half day) without needing a clock-in. */
export async function setTodayDayTypeAction(dayType: DayType): Promise<Result> {
  const user = await requireUser();
  if (!canUseModule(user)) return { ok: false, message: "Attendance isn't available on this account." };

  const date = today();
  await prisma.attendanceRecord.upsert({
    where: { userId_date: { userId: user.id, date } },
    update: { dayType },
    create: { userId: user.id, date, dayType },
  });
  revalidatePath("/attendance");
  return { ok: true };
}

// ==========================================
// Leave / WFH requests
// ==========================================

export type LeaveWfhRow = {
  id: string;
  type: RequestType;
  startDate: string;
  endDate: string;
  reason: string | null;
  status: RequestStatus;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
  // Only populated on rows returned to an approver.
  requesterName?: string;
  requesterEmail?: string;
};
type RequestStatus = "PENDING" | "APPROVED" | "DENIED" | "CANCELLED";

function toRow(r: {
  id: string; type: string; startDate: Date; endDate: Date; reason: string | null;
  status: string; decisionNote: string | null; decidedAt: Date | null; createdAt: Date;
  user?: { name: string | null; email: string };
}): LeaveWfhRow {
  return {
    id: r.id,
    type: r.type as RequestType,
    startDate: toISODate(r.startDate),
    endDate: toISODate(r.endDate),
    reason: r.reason,
    status: r.status as RequestStatus,
    decisionNote: r.decisionNote,
    decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    ...(r.user ? { requesterName: r.user.name?.trim() || r.user.email, requesterEmail: r.user.email } : {}),
  };
}

/** Submit a Leave or WFH request. Routed to the requester's current manager. */
export async function applyLeaveWfhAction(input: {
  type: RequestType;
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

  const me = await prisma.user.findUnique({ where: { id: user.id }, select: { managerId: true, name: true, email: true } });
  if (!me?.managerId) {
    return { ok: false, message: "You don't have a manager set yet — ask an admin to set one before applying." };
  }

  const req = await prisma.leaveWfhRequest.create({
    data: {
      userId: user.id,
      type: input.type,
      startDate: start,
      endDate: end,
      reason: input.reason?.trim() || null,
      approverId: me.managerId,
    },
  });

  await audit({
    actorId: user.id, actorEmail: user.email, action: "leavewfh.request", target: req.id,
    meta: { type: input.type, startDate: input.startDate, endDate: input.endDate },
  });

  await notify([me.managerId], `${me.name?.trim() || me.email} asked for ${input.type === "WFH" ? "work from home" : "leave"} (${input.startDate} – ${input.endDate}).`, { href: "/leaves" });

  revalidatePath("/leaves");
  return { ok: true, message: "Your request was sent to your manager." };
}

/** The signed-in person's own requests, newest first. */
export async function myLeaveWfhRequestsAction(): Promise<{ ok: true; rows: LeaveWfhRow[] } | { ok: false; message: string }> {
  const user = await requireUser();
  const rows = await prisma.leaveWfhRequest.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } });
  return { ok: true, rows: rows.map(toRow) };
}

/** Requests waiting on the signed-in person as approver (their direct reports). Super Admin sees every pending request, as a safety net. */
export async function requestsToApproveAction(): Promise<{ ok: true; rows: LeaveWfhRow[] } | { ok: false; message: string }> {
  const user = await requireUser();
  const isSuper = user.role === "SUPER_ADMIN";
  const rows = await prisma.leaveWfhRequest.findMany({
    where: isSuper ? { status: "PENDING" } : { approverId: user.id, status: "PENDING" },
    orderBy: { createdAt: "asc" },
    include: { user: { select: { name: true, email: true } } },
  });
  return { ok: true, rows: rows.map(toRow) };
}

/** Approve or deny a request. Only its approver (or the Super Admin) may decide. Approving writes matching attendance rows. */
export async function decideLeaveWfhAction(
  requestId: string,
  action: "approve" | "deny",
  note?: string
): Promise<Result> {
  const user = await requireUser();
  const req = await prisma.leaveWfhRequest.findUnique({ where: { id: requestId } });
  if (!req) return { ok: false, message: "That request no longer exists." };
  if (req.status !== "PENDING") return { ok: false, message: "That request was already decided." };
  const isSuper = user.role === "SUPER_ADMIN";
  if (!isSuper && req.approverId !== user.id) return { ok: false, message: "This request isn't yours to decide." };

  const status = action === "approve" ? "APPROVED" : "DENIED";
  await prisma.leaveWfhRequest.update({
    where: { id: requestId },
    data: { status, decidedAt: new Date(), decisionNote: note?.trim() || null },
  });

  if (status === "APPROVED") {
    await syncAttendanceForRequest(req);
  }

  await audit({
    actorId: user.id, actorEmail: user.email, action: `leavewfh.${action}`, target: req.id,
  });

  await notify(
    [req.userId],
    `Your ${req.type === "WFH" ? "work from home" : "leave"} request (${toISODate(req.startDate)} – ${toISODate(req.endDate)}) was ${status === "APPROVED" ? "approved" : "denied"}.`,
    { href: "/leaves" }
  );

  revalidatePath("/leaves");
  revalidatePath("/attendance");
  return { ok: true };
}

/** Cancel one's own request while it's still pending. */
export async function cancelLeaveWfhAction(requestId: string): Promise<Result> {
  const user = await requireUser();
  const req = await prisma.leaveWfhRequest.findUnique({ where: { id: requestId } });
  if (!req || req.userId !== user.id) return { ok: false, message: "That request isn't yours." };
  if (req.status !== "PENDING") return { ok: false, message: "That request was already decided." };

  await prisma.leaveWfhRequest.update({ where: { id: requestId }, data: { status: "CANCELLED" } });
  revalidatePath("/leaves");
  return { ok: true };
}

// ==========================================
// Admin: who manages whom
// ==========================================

export type ManagedPersonRow = { id: string; name: string; email: string; managerId: string | null };

/** Every active employee with their current manager, for the admin screen. */
export async function listManagerAssignmentsAction(): Promise<
  { ok: true; rows: ManagedPersonRow[] } | { ok: false; message: string }
> {
  const user = await requireUser();
  if (!isAdmin(user)) return { ok: false, message: "You can't manage this." };

  const users = await prisma.user.findMany({
    where: { status: "ACTIVE", userType: "EMPLOYEE", role: { name: { not: "SUPER_ADMIN" } } },
    orderBy: { name: "asc" },
    select: { id: true, name: true, email: true, managerId: true },
  });
  return { ok: true, rows: users.map((u) => ({ id: u.id, name: u.name?.trim() || u.email, email: u.email, managerId: u.managerId })) };
}

/** Set (or clear) one person's manager. Admin only. */
export async function setEmployeeManagerAction(userId: string, managerId: string | null): Promise<Result> {
  const user = await requireUser();
  if (!isAdmin(user)) return { ok: false, message: "You can't manage this." };
  if (managerId === userId) return { ok: false, message: "Someone can't be their own manager." };
  if (managerId && (await wouldCreateManagerCycle(userId, managerId))) {
    return { ok: false, message: "That would create a reporting loop." };
  }

  await prisma.user.update({ where: { id: userId }, data: { managerId } });
  await audit({ actorId: user.id, actorEmail: user.email, action: "leavewfh.set_manager", target: userId, meta: { managerId } });
  revalidatePath("/admin/managers");
  return { ok: true };
}

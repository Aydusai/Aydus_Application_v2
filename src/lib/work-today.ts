// The daily "Are you working from office today?" question on Home, and the
// admin "Who's in today" card. Read-only helpers; the writes live in
// src/app/work-today-actions.ts.

import { prisma } from "@/lib/prisma";
import { today, toISODate, managerIdsOf } from "@/lib/attendance-leave";
import { publicHolidaySet, isWorkingDay, type LeaveType } from "@/lib/leave-engine";
import { LEAVE_TYPE_LABEL } from "@/lib/leave-wfh-decide";
import { isSaturday } from "@/lib/team-board";

const HIDDEN_EMAILS = new Set(["hi@aydus.co"]);

export type WorkTodayState =
  | { kind: "ask" }
  | { kind: "wfo"; answeredAt: string }
  | { kind: "wfh"; status: "PENDING" | "APPROVED"; requestId: string }
  /** Saturday: home without a request, unless they come in. */
  | { kind: "wfh"; status: "DEFAULT"; requestId: "" };

export type WorkToday = {
  dateISO: string;
  /** "Monday, 21 Dec" */
  dateLabel: string;
  state: WorkTodayState;
  /** First manager's name, for "This goes to X for approval." */
  managerName: string | null;
  /** Saturday: switching between home and office needs no approval. */
  homeByDefault: boolean;
};

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const dayLabel = (d: Date) => `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;

/**
 * What the Home bar shows for this person today, or null when it shouldn't
 * show at all: remote staff, external logins, the shared admin account,
 * Sundays, public holidays, and days already covered by leave.
 */
export async function workTodayFor(user: { id: string; email?: string | null; userType: string }): Promise<WorkToday | null> {
  if (user.userType !== "EMPLOYEE") return null;
  if (user.email && HIDDEN_EMAILS.has(user.email.toLowerCase())) return null;
  const me = await prisma.user.findUnique({ where: { id: user.id }, select: { workMode: true } });
  if (!me || me.workMode === "REMOTE") return null;

  const day = today();
  if (!isWorkingDay(day, await publicHolidaySet())) return null;

  const saturday = isSaturday(toISODate(day));
  const [reqs, answer, managerIds, swipe] = await Promise.all([
    prisma.leaveWfhRequest.findMany({
      where: { userId: user.id, status: { in: ["PENDING", "APPROVED"] }, startDate: { lte: day }, endDate: { gte: day } },
      select: { id: true, type: true, status: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.workDayAnswer.findUnique({ where: { userId_date: { userId: user.id, date: day } } }),
    managerIdsOf(user.id),
    saturday
      ? prisma.attendanceEvent.findFirst({ where: { userId: user.id, date: day, source: "OFFLINE", deletedAt: null }, orderBy: { time: "asc" }, select: { time: true } })
      : null,
  ]);
  // Leave (any type but WFH) already covers today: nothing to ask.
  if (reqs.some((r) => r.type !== "WFH")) return null;

  const manager = managerIds[0]
    ? await prisma.user.findUnique({ where: { id: managerIds[0] }, select: { name: true, email: true } })
    : null;

  const wfh = reqs.find((r) => r.type === "WFH");
  const marked = answer?.answer === "WFO" ? answer.updatedAt : null;
  const cameInAt = swipe?.time ?? marked;
  const state: WorkTodayState = saturday
    ? cameInAt
      ? { kind: "wfo", answeredAt: cameInAt.toISOString() }
      : { kind: "wfh", status: "DEFAULT", requestId: "" }
    : wfh
    ? { kind: "wfh", status: wfh.status as "PENDING" | "APPROVED", requestId: wfh.id }
    : marked
      ? { kind: "wfo", answeredAt: marked.toISOString() }
      : { kind: "ask" };

  return {
    dateISO: toISODate(day),
    dateLabel: dayLabel(day),
    state,
    managerName: manager ? manager.name?.trim() || manager.email : null,
    homeByDefault: saturday,
  };
}

export type WhoRow = {
  id: string;
  name: string;
  status: "WFO" | "WFH" | "LEAVE" | "NONE";
  sub: string;
};

/** Admin card: every active employee and where they are today. */
export async function whosInToday(): Promise<{ dateLabel: string; rows: WhoRow[] }> {
  const day = today();
  const saturday = isSaturday(toISODate(day));
  const [people, reqs, answers, swipes] = await Promise.all([
    prisma.user.findMany({
      where: { status: "ACTIVE", userType: "EMPLOYEE", deletedAt: null, role: { name: { not: "SUPER_ADMIN" } } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, email: true, workMode: true },
    }),
    prisma.leaveWfhRequest.findMany({
      where: { status: { in: ["PENDING", "APPROVED"] }, startDate: { lte: day }, endDate: { gte: day } },
      select: { userId: true, type: true, status: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.workDayAnswer.findMany({ where: { date: day }, select: { userId: true, answer: true, updatedAt: true } }),
    saturday
      ? prisma.attendanceEvent.findMany({ where: { date: day, source: "OFFLINE", deletedAt: null }, orderBy: { time: "desc" }, select: { userId: true, time: true } })
      : [],
  ]);
  const ansBy = new Map(answers.map((a) => [a.userId, a]));
  const swipeBy = new Map(swipes.map((s) => [s.userId, s.time])); // newest first, so the day's first swipe is kept
  const rows: WhoRow[] = people
    .filter((p) => !HIDDEN_EMAILS.has(p.email.toLowerCase()))
    .map((p) => {
      const name = p.name?.trim() || p.email;
      const mine = reqs.filter((r) => r.userId === p.id);
      const leave = mine.find((r) => r.type !== "WFH" && r.status === "APPROVED");
      if (leave) return { id: p.id, name, status: "LEAVE", sub: LEAVE_TYPE_LABEL[leave.type as LeaveType] ?? "Leave" };
      if (saturday && p.workMode !== "REMOTE") {
        const swiped = swipeBy.get(p.id);
        if (swiped) return { id: p.id, name, status: "WFO", sub: `Came in at ${timeIST(swiped)}` };
        const a = ansBy.get(p.id);
        if (a?.answer === "WFO") return { id: p.id, name, status: "WFO", sub: `Marked ${timeIST(a.updatedAt)}` };
        return { id: p.id, name, status: "WFH", sub: "Saturday, by default" };
      }
      const wfh = mine.find((r) => r.type === "WFH");
      if (wfh) return { id: p.id, name, status: "WFH", sub: wfh.status === "APPROVED" ? "Request approved" : "Waiting for approval" };
      if (p.workMode === "REMOTE") return { id: p.id, name, status: "WFH", sub: "Remote" };
      const a = ansBy.get(p.id);
      if (a?.answer === "WFO") return { id: p.id, name, status: "WFO", sub: `Marked ${timeIST(a.updatedAt)}` };
      return { id: p.id, name, status: "NONE", sub: "No answer yet" };
    });
  return { dateLabel: dayLabel(day), rows };
}

/** "9:12am" in India time. */
export function timeIST(d: Date): string {
  const t = new Date(d.getTime() + 5.5 * 3600 * 1000);
  const h = t.getUTCHours(), m = t.getUTCMinutes();
  return `${h % 12 || 12}:${String(m).padStart(2, "0")}${h < 12 ? "am" : "pm"}`;
}

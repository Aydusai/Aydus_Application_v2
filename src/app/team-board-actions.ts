"use server";

import { isSharedLogin } from "@/lib/shared-login";
import { prisma } from "@/lib/prisma";
import { requireUser, isAdminAccess, canViewTeamAttendance } from "@/lib/core";
import { parseISODate, toISODate } from "@/lib/attendance-leave";
import { boardDays, cellFor, withTapsCell, type BoardCell, type BoardTaps } from "@/lib/team-board";

// Shared logins that aren't a person: left out of the Who's in tables.
const NOT_A_PERSON = ["admin@aydus.co"];

export type BoardRow = { id: string; name: string; designation: string | null; cells: BoardCell[]; inToday: boolean | null };
export type BoardData = { days: string[]; today: string; holidays: Record<string, string>; rows: BoardRow[] };

/**
 * The team board for `count` days from `start`: everyone on the team, one
 * status a day. Admins only for now (decided 2026-12-24); it shows who is in,
 * on leave or working from home, never reasons or balances.
 */
export async function teamBoardAction(start: string, count = 14): Promise<{ ok: true; data: BoardData } | { ok: false; message: string }> {
  const user = await requireUser();
  // Admins (Home's Who's in) and whoever may view team attendance (Team Records > Attendance).
  if (user.userType === "EXTERNAL" || !(isAdminAccess(user) || canViewTeamAttendance(user))) return { ok: false, message: "Only admins can see the team board." };
  return buildBoard(start, count, null);
}

/**
 * Your own row of the same board (Attendance > Attendance): any employee, and
 * only ever themselves, so it never shows anyone else's days.
 */
export async function myBoardAction(start: string, count = 7): Promise<{ ok: true; data: BoardData } | { ok: false; message: string }> {
  const user = await requireUser();
  if (user.userType === "EXTERNAL") return { ok: false, message: "Attendance is for employees." };
  return buildBoard(start, count, user.id);
}

/** The board's rows for everyone on the team, or just `onlyUserId`. Callers check access first. */
async function buildBoard(start: string, count: number, onlyUserId: string | null): Promise<{ ok: true; data: BoardData } | { ok: false; message: string }> {
  const from = parseISODate(start);
  if (!from) return { ok: false, message: "Pick a valid week." };
  const days = boardDays(start, Math.min(Math.max(count, 1), 31));
  const to = parseISODate(days[days.length - 1])!;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

  const [people, holidays, requests, todays] = await Promise.all([
    prisma.user.findMany({
      where: onlyUserId
        ? { id: onlyUserId, deletedAt: null }
        : {
          userType: "EMPLOYEE", status: "ACTIVE", deletedAt: null, role: { name: { not: "SUPER_ADMIN" } },
          email: { notIn: NOT_A_PERSON, mode: "insensitive" },
          OR: [{ joinDate: null }, { joinDate: { lte: to } }],
        },
      select: { id: true, name: true, email: true, designation: true, workMode: true },
      orderBy: { name: "asc" },
    }),
    prisma.publicHoliday.findMany({ where: { deletedAt: null, date: { gte: from, lte: to } }, select: { date: true, label: true } }),
    prisma.leaveWfhRequest.findMany({
      where: { status: { in: ["APPROVED", "PENDING"] }, startDate: { lte: to }, endDate: { gte: from }, ...(onlyUserId ? { userId: onlyUserId } : {}) },
      select: { userId: true, type: true, status: true, startDate: true, endDate: true },
    }),
    // Every tap in these days: office swipes (the uploaded export) and app clock-ins.
    prisma.attendanceEvent.findMany({
      where: { date: { gte: from, lte: to }, deletedAt: null, ...(onlyUserId ? { userId: onlyUserId } : {}) },
      select: { userId: true, date: true, time: true, source: true },
      orderBy: { time: "asc" },
    }),
  ]);

  const holidayOn: Record<string, string> = Object.fromEntries(holidays.map((h) => [toISODate(h.date), h.label]));
  const byPerson = new Map<string, { type: string; status: string; start: string; end: string }[]>();
  for (const r of requests) {
    const list = byPerson.get(r.userId) ?? [];
    list.push({ type: r.type, status: r.status, start: toISODate(r.startDate), end: toISODate(r.endDate) });
    byPerson.set(r.userId, list);
  }
  const inToday = new Set(todays.filter((t) => toISODate(t.date) === today).map((t) => t.userId));
  // Per person per day: first and last tap, and where they came from.
  const hhmm = (d: Date) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
  const taps = new Map<string, BoardTaps>();
  for (const t of todays) {
    const day = toISODate(t.date);
    const key = `${t.userId}|${day}`;
    const at = hhmm(t.time);
    const office = t.source === "OFFLINE";
    const cur = taps.get(key);
    if (!cur) taps.set(key, { first: at, last: null, office, app: !office });
    else { if (at !== cur.first) cur.last = at; cur.office ||= office; cur.app ||= !office; }
  }
  const withTaps = (personId: string, day: string, c: BoardCell): BoardCell => {
    const t = taps.get(`${personId}|${day}`);
    if (t) return { ...withTapsCell(c, true), taps: t };
    return c;
  };

  return {
    ok: true,
    data: {
      days, today, holidays: holidayOn,
      rows: people.filter((p) => onlyUserId || !isSharedLogin(p)).map((p) => ({
        id: p.id,
        name: p.name?.trim() || p.email,
        designation: p.designation,
        cells: days.map((day) => withTaps(p.id, day, cellFor({ day, workMode: p.workMode, holiday: holidayOn[day] ?? null, requests: byPerson.get(p.id) ?? [] }))),
        inToday: days.includes(today) ? inToday.has(p.id) : null,
      })),
    },
  };
}

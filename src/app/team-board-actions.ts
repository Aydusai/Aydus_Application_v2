"use server";

import { prisma } from "@/lib/prisma";
import { requireUser, isAdminAccess } from "@/lib/core";
import { parseISODate, toISODate } from "@/lib/attendance-leave";
import { boardDays, cellFor, type BoardCell } from "@/lib/team-board";

export type BoardRow = { id: string; name: string; designation: string | null; cells: BoardCell[]; inToday: boolean | null };
export type BoardData = { days: string[]; today: string; holidays: Record<string, string>; rows: BoardRow[] };

/**
 * The team board for `count` days from `start`: everyone on the team, one
 * status a day. Admins only for now (decided 2026-12-24); it shows who is in,
 * on leave or working from home, never reasons or balances.
 */
export async function teamBoardAction(start: string, count = 14): Promise<{ ok: true; data: BoardData } | { ok: false; message: string }> {
  const user = await requireUser();
  if (user.userType === "EXTERNAL" || !isAdminAccess(user)) return { ok: false, message: "Only admins can see the team board." };
  const from = parseISODate(start);
  if (!from) return { ok: false, message: "Pick a valid week." };
  const days = boardDays(start, Math.min(Math.max(count, 1), 31));
  const to = parseISODate(days[days.length - 1])!;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

  const [people, holidays, requests, todays] = await Promise.all([
    prisma.user.findMany({
      where: {
        userType: "EMPLOYEE", status: "ACTIVE", deletedAt: null, role: { name: { not: "SUPER_ADMIN" } },
        OR: [{ joinDate: null }, { joinDate: { lte: to } }],
      },
      select: { id: true, name: true, email: true, designation: true, workMode: true },
      orderBy: { name: "asc" },
    }),
    prisma.publicHoliday.findMany({ where: { deletedAt: null, date: { gte: from, lte: to } }, select: { date: true, label: true } }),
    prisma.leaveWfhRequest.findMany({
      where: { status: { in: ["APPROVED", "PENDING"] }, startDate: { lte: to }, endDate: { gte: from } },
      select: { userId: true, type: true, status: true, startDate: true, endDate: true },
    }),
    // Who has clocked in or badged in today, for the "in today" dot.
    days.includes(today)
      ? prisma.attendanceEvent.findMany({ where: { date: parseISODate(today)!, deletedAt: null }, select: { userId: true }, distinct: ["userId"] })
      : Promise.resolve([] as { userId: string }[]),
  ]);

  const holidayOn: Record<string, string> = Object.fromEntries(holidays.map((h) => [toISODate(h.date), h.label]));
  const byPerson = new Map<string, { type: string; status: string; start: string; end: string }[]>();
  for (const r of requests) {
    const list = byPerson.get(r.userId) ?? [];
    list.push({ type: r.type, status: r.status, start: toISODate(r.startDate), end: toISODate(r.endDate) });
    byPerson.set(r.userId, list);
  }
  const inToday = new Set(todays.map((t) => t.userId));

  return {
    ok: true,
    data: {
      days, today, holidays: holidayOn,
      rows: people.map((p) => ({
        id: p.id,
        name: p.name?.trim() || p.email,
        designation: p.designation,
        cells: days.map((day) => cellFor({ day, workMode: p.workMode, holiday: holidayOn[day] ?? null, requests: byPerson.get(p.id) ?? [] })),
        inToday: days.includes(today) ? inToday.has(p.id) : null,
      })),
    },
  };
}

// Attendance & Leave/WFH — a new, standalone module.
//
// Deliberately kept out of src/lib/core.ts and src/app/actions.ts: nothing in
// here is imported by, or changes the behaviour of, any pre-existing code.
// The existing Time Off module (LeaveRequest + its balance math + its
// permission-based approvers) is untouched and keeps running side by side
// with this.
//
// Routing is manager-based, not permission-based: an admin sets each
// person's manager (User.managerId), and only that manager (or the Super
// Admin, as a safety net) sees and decides their Leave/WFH requests.

import { prisma } from "@/lib/prisma";

export type DayType = "FULL_DAY" | "HALF_DAY" | "WFH" | "ON_LEAVE" | "ABSENT" | "HOLIDAY";
export const DAY_TYPE_LABEL: Record<DayType, string> = {
  FULL_DAY: "Full day",
  HALF_DAY: "Half day",
  WFH: "Work from home",
  ON_LEAVE: "On leave",
  ABSENT: "Absent",
  HOLIDAY: "Holiday",
};
export const DAY_TYPES: DayType[] = ["FULL_DAY", "HALF_DAY", "WFH", "ON_LEAVE", "ABSENT", "HOLIDAY"];

export type RequestType = "LEAVE" | "WFH";
export type RequestStatus = "PENDING" | "APPROVED" | "DENIED" | "CANCELLED";

/** UTC-midnight Date → "YYYY-MM-DD", matching core.ts's toISODate convention. */
export function toISODate(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** Parse "YYYY-MM-DD" → UTC-midnight Date, or null. Mirrors core.ts's parseISODate. */
export function parseISODate(s: string | null | undefined): Date | null {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return isNaN(dt.getTime()) ? null : dt;
}

/** Today's date where the team is (IST), at UTC midnight — same rule core.ts uses. */
const IST_OFFSET_MINUTES = 5 * 60 + 30;
export function today(): Date {
  const shifted = new Date(Date.now() + IST_OFFSET_MINUTES * 60_000);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()));
}

/** Every UTC-midnight date from start to end, inclusive. */
export function datesBetween(start: Date, end: Date): Date[] {
  const out: Date[] = [];
  const d = new Date(start.getTime());
  while (d <= end) {
    out.push(new Date(d.getTime()));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

/**
 * Would setting `candidateManagerId` as `userId`'s manager create a loop?
 * Walks up the proposed manager's own chain (bounded, so a bad row can't spin
 * forever) looking for `userId`.
 */
async function managerOf(id: string): Promise<string | null> {
  const row = await prisma.user.findUnique({ where: { id }, select: { managerId: true } });
  return row?.managerId ?? null;
}

export async function wouldCreateManagerCycle(userId: string, candidateManagerId: string): Promise<boolean> {
  let cursor: string | null = candidateManagerId;
  for (let i = 0; i < 20 && cursor; i++) {
    if (cursor === userId) return true;
    cursor = await managerOf(cursor);
  }
  return false;
}

/**
 * Write (or refresh) the attendance rows an approved Leave/WFH request
 * covers — one row per day in its range, tagged ON_LEAVE or WFH. This is the
 * only link between the two new models and is deliberately one-directional:
 * nothing reads these rows back into LeaveWfhRequest.
 *
 * A day that already has a clock-in/out on it keeps those timestamps; only
 * dayType is set, so a half-day someone clocked into before their WFH was
 * approved doesn't lose its times.
 */
export async function syncAttendanceForRequest(req: { userId: string; type: string; startDate: Date; endDate: Date }) {
  const dayType: DayType = req.type === "WFH" ? "WFH" : "ON_LEAVE";
  for (const date of datesBetween(req.startDate, req.endDate)) {
    await prisma.attendanceRecord.upsert({
      where: { userId_date: { userId: req.userId, date } },
      update: { dayType },
      create: { userId: req.userId, date, dayType },
    });
  }
}

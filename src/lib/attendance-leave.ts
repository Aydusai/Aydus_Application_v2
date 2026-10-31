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

export type WorkMode = "OFFICE" | "REMOTE";

/**
 * Whether this person may use the online clock-in/out right now.
 *
 * A REMOTE employee always may — the app is their only way to mark
 * attendance. An OFFICE employee only may on a day they hold an APPROVED
 * WFH request covering it; otherwise they're expected to badge in
 * physically, exactly as before this existed. Work mode is admin-set
 * (User.workMode) — never something the employee chooses themselves.
 */
export async function canClockInToday(userId: string): Promise<{ allowed: boolean; reason?: string }> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { workMode: true } });
  if (!user) return { allowed: false, reason: "Account not found." };
  if (user.workMode === "REMOTE") return { allowed: true };

  const day = today();
  const approvedWfh = await prisma.leaveWfhRequest.findFirst({
    where: { userId, type: "WFH", status: "APPROVED", startDate: { lte: day }, endDate: { gte: day } },
    select: { id: true },
  });
  if (approvedWfh) return { allowed: true };

  return {
    allowed: false,
    reason: "You're set up as an in-office employee — clock in at the office, or apply for Work From Home and wait for it to be approved.",
  };
}

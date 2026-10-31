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

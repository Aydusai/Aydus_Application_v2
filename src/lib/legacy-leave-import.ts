// Copies leave taken under the old Time Off module (LeaveRequest) into
// Leaves & WFH (LeaveWfhRequest) as history, so people's and the team's past
// leave shows in one place. Read-only on the old table: nothing there is
// changed or removed.
//
// Deliberately history only:
//  - type is "LEAVE" (the old module had one undifferentiated kind of leave).
//    Its paid days count as Earned Leave used: settleLegacyLeave in the
//    leave engine takes them off the balance once, the first time the
//    account is read afterwards.
//  - only APPROVED requests are copied - the leave actually taken, which is
//    what the old Leave records screen showed. Denied and cancelled ones are
//    leave that never happened. Requests still PENDING in the old queue are
//    NOT copied: they still need a decision, and copying them would put
//    them in a manager's queue with nobody who ever asked to approve them.

import { prisma } from "@/lib/prisma";
import { toISODate } from "@/lib/attendance-leave";

export type LegacyPreview = {
  /** Approved old requests not yet copied. */
  importable: number;
  /** How many people those belong to. */
  people: number;
  from: string | null;
  to: string | null;
  alreadyImported: number;
  /** Still undecided in the old queue; these are not copied. */
  pending: number;
};

async function importedIds(): Promise<Set<string>> {
  const rows = await prisma.leaveWfhRequest.findMany({ where: { legacyId: { not: null } }, select: { legacyId: true } });
  return new Set(rows.map((r) => r.legacyId!));
}

export async function previewLegacyLeave(): Promise<LegacyPreview> {
  const [old, done] = await Promise.all([
    prisma.leaveRequest.findMany({ select: { id: true, userId: true, status: true, startDate: true, endDate: true } }),
    importedIds(),
  ]);
  const approved = old.filter((r) => r.status === "APPROVED");
  const todo = approved.filter((r) => !done.has(r.id));
  const starts = todo.map((r) => r.startDate.getTime());
  const ends = todo.map((r) => r.endDate.getTime());
  return {
    importable: todo.length,
    people: new Set(todo.map((r) => r.userId)).size,
    from: starts.length ? toISODate(new Date(Math.min(...starts))) : null,
    to: ends.length ? toISODate(new Date(Math.max(...ends))) : null,
    alreadyImported: approved.length - todo.length,
    pending: old.filter((r) => r.status === "PENDING").length,
  };
}

export async function importLegacyLeave(): Promise<{ imported: number; alreadyThere: number }> {
  const [rows, done] = await Promise.all([
    prisma.leaveRequest.findMany({ where: { status: "APPROVED" } }),
    importedIds(),
  ]);
  const todo = rows.filter((r) => !done.has(r.id));
  if (todo.length === 0) return { imported: 0, alreadyThere: rows.length };

  const res = await prisma.leaveWfhRequest.createMany({
    data: todo.map((r) => {
      const split = `${r.paidDays} paid, ${r.unpaidDays} unpaid`;
      return {
        legacyId: r.id,
        userId: r.userId,
        type: "LEAVE",
        startDate: r.startDate,
        endDate: r.endDate,
        reason: r.reason,
        status: "APPROVED",
        approverId: r.decidedById,
        decidedAt: r.decidedAt,
        decisionNote: `Earlier Time Off record (${split})${r.decidedVia ? ` · ${r.decidedVia}` : ""}`,
        workingDays: r.workingDays,
        createdAt: r.createdAt,
      };
    }),
    skipDuplicates: true,
  });
  return { imported: res.count, alreadyThere: rows.length - todo.length + (todo.length - res.count) };
}

// Menstrual Leave is approved automatically from 2026-12-24. This approves the
// Menstrual Leave requests that were already waiting for a manager, exactly as
// a manager pressing Approve would (same balance check, same balance effects),
// and tells each person and their managers. A request the balance can't cover
// is left waiting, and listed below.
import { prisma } from "../src/lib/prisma";
import { approvalBlockReason, applyApprovalEffects } from "../src/lib/leave-engine";
import { managerIdsOf, toISODate } from "../src/lib/attendance-leave";

async function main() {
  const pending = await prisma.leaveWfhRequest.findMany({
    where: { type: "ML", status: "PENDING" },
    include: { user: { select: { name: true, email: true } } },
    orderBy: { createdAt: "asc" },
  });
  console.log(`Pending Menstrual Leave requests: ${pending.length}`);
  let approved = 0;
  for (const r of pending) {
    const who = r.user.name?.trim() || r.user.email;
    const range = `${toISODate(r.startDate)} – ${toISODate(r.endDate)}`;
    const blocked = await approvalBlockReason(r);
    if (blocked) { console.log(`LEFT WAITING ${r.id} ${who} ${range}: ${blocked}`); continue; }
    const moved = await prisma.leaveWfhRequest.updateMany({
      where: { id: r.id, status: "PENDING" },
      data: { status: "APPROVED", decidedAt: new Date(), decisionNote: "Approved automatically (Menstrual Leave)" },
    });
    if (moved.count !== 1) continue;
    const split = await applyApprovalEffects({ id: r.id, userId: r.userId, type: r.type, startDate: r.startDate, endDate: r.endDate });
    const managers = await managerIdsOf(r.userId);
    await prisma.notification.createMany({
      data: [
        { userId: r.userId, message: `Your Menstrual Leave request (${range}) was approved.`, href: "/attendance?tab=apply" },
        ...managers.map((m) => ({ userId: m, message: `${who}'s Menstrual Leave (${range}) was approved automatically. Nothing to do.`, href: "/attendance?tab=board" })),
      ],
    });
    await prisma.auditLog.create({ data: { actorId: null, actorEmail: "db-task", action: "leavewfh.auto_approved", target: r.id, meta: JSON.stringify({ type: "ML", split }) } });
    approved++;
    console.log(`APPROVED ${r.id} ${who} ${range} (${split.mlDays} ML day(s))`);
  }
  console.log(`Done: ${approved} approved, ${pending.length - approved} left waiting.`);
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());

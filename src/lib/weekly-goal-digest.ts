import { prisma } from "@/lib/prisma";
import { fmtDate, namesByIds, notify, sendWeeklyGoalsAddedEmail } from "@/lib/core";

/**
 * Send every weekly-goal digest whose five quiet minutes are up: one app
 * notification and one email to the board's owner, listing the goals other
 * people added since the first change in that run of edits.
 */
export async function sendDueWeeklyGoalDigests(): Promise<{ processed: number; sent: number }> {
  const now = new Date();
  const due = await prisma.weeklyGoalDigest.findMany({ where: { dueAt: { lte: now } }, take: 50 });
  let sent = 0;

  for (const d of due) {
    const board = await prisma.board.findUnique({
      where: { id: d.boardId },
      select: { id: true, slug: true, ownerId: true, owner: { select: { name: true, email: true, status: true } } },
    });

    if (board?.owner && board.ownerId && board.owner.status === "ACTIVE") {
      const goals = await prisma.task.findMany({
        where: {
          boardId: board.id,
          isWeeklyGoal: true,
          createdAt: { gte: d.since, lt: now },
          createdById: { not: board.ownerId },
          // A carried-forward copy isn't new work from someone else.
          carriedFromId: null,
          deletedAt: null,
        },
        orderBy: { createdAt: "asc" },
        select: { title: true, deadline: true, createdById: true },
      });

      if (goals.length > 0) {
        const names = await namesByIds(goals.map((g) => g.createdById));
        const addedBy =
          Array.from(new Set(goals.map((g) => (g.createdById ? names.get(g.createdById) : null)).filter(Boolean))).join(", ") ||
          "Someone";
        const boardPath = board.slug ? `/${board.slug}` : `/kanban?b=${board.id}`;
        const n = goals.length;

        await notify([board.ownerId], `${addedBy} added ${n} weekly goal${n === 1 ? "" : "s"} for you`, { href: boardPath });
        try {
          await sendWeeklyGoalsAddedEmail({
            to: board.owner.email,
            recipientName: board.owner.name,
            addedBy,
            goals: goals.map((g) => ({ title: g.title, deadline: g.deadline ? fmtDate(g.deadline) : null })),
            boardPath,
          });
        } catch (err) {
          console.error("[weekly-goals] digest email failed", err);
        }
        sent += 1;
      }
    }

    // Close the window - unless someone changed the goals again while this ran,
    // in which case keep waiting and only send what's added from now on.
    const closed = await prisma.weeklyGoalDigest.deleteMany({ where: { boardId: d.boardId, dueAt: d.dueAt } });
    if (closed.count === 0) {
      await prisma.weeklyGoalDigest.updateMany({ where: { boardId: d.boardId }, data: { since: now } });
    }
  }

  return { processed: due.length, sent };
}

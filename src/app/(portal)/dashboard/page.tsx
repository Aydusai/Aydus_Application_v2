import { redirect } from "next/navigation";
import { requireUser, fmtDate } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { OnLeaveToday } from "./dashboard-client";
import { StatRingCard } from "./stat-ring";

const STATUS_COLORS = { NOT_STARTED: "#9b968a", IN_PROGRESS: "#4b3fd6", COMPLETE: "#2f9e6b" };

/**
 * Dashboard: your own tasks, weekly goals and tickets at a glance, then who's
 * on leave. External logins don't get a Dashboard.
 */
export default async function DashboardPage() {
  const user = await requireUser();
  if (user.userType === "EXTERNAL") redirect("/kanban");

  const todayDate = new Date();
  todayDate.setUTCHours(0, 0, 0, 0);

  const myBoard = await prisma.board.findFirst({ where: { type: "DEFAULT", ownerId: user.id }, select: { id: true, slug: true } });

  const [onLeaveToday, upcomingLeave, taskGroups, ticketGroups] = await Promise.all([
    prisma.leaveRequest.findMany({
      where: { status: "APPROVED", startDate: { lte: todayDate }, endDate: { gte: todayDate } },
      select: { id: true, endDate: true, user: { select: { name: true, email: true } } },
      orderBy: { startDate: "asc" },
    }),
    prisma.leaveRequest.findMany({
      where: { status: "APPROVED", startDate: { gt: todayDate } },
      select: { id: true, startDate: true, endDate: true, user: { select: { name: true, email: true } } },
      orderBy: { startDate: "asc" },
      take: 20,
    }),
    // Your own board, split into plain tasks and weekly goals; ticket cards are
    // counted under Tickets instead.
    myBoard
      ? prisma.task.groupBy({ by: ["isWeeklyGoal", "status"], where: { boardId: myBoard.id, ticketId: null }, _count: { _all: true } })
      : Promise.resolve([] as { isWeeklyGoal: boolean; status: string; _count: { _all: number } }[]),
    // Tickets assigned to you.
    prisma.ticket.groupBy({ by: ["status"], where: { assignees: { some: { userId: user.id } } }, _count: { _all: true } }),
  ]);

  const countOf = (weekly: boolean, status: string) =>
    taskGroups.find((g) => g.isWeeklyGoal === weekly && g.status === status)?._count._all ?? 0;
  const statusSegments = (weekly: boolean) => [
    { label: "Not started", count: countOf(weekly, "NOT_STARTED"), color: STATUS_COLORS.NOT_STARTED },
    { label: "In progress", count: countOf(weekly, "IN_PROGRESS"), color: STATUS_COLORS.IN_PROGRESS },
    { label: "Completed", count: countOf(weekly, "COMPLETE"), color: STATUS_COLORS.COMPLETE },
  ];
  const ticketCount = (status: string) => ticketGroups.find((g) => g.status === status)?._count._all ?? 0;
  const boardHref = myBoard ? (myBoard.slug ? `/kanban/${myBoard.slug}` : `/kanban?b=${myBoard.id}`) : "/kanban";

  return (
    <div>
      <div style={{ marginBottom: 30 }}>
        <h1 style={{ fontSize: "clamp(30px,5vw,42px)", margin: 0 }}>Dashboard.</h1>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 20, alignItems: "stretch", marginBottom: 20 }}>
        <StatRingCard title="Tasks" href={boardHref} segments={statusSegments(false)} empty="No tasks on your board yet." />
        <StatRingCard title="Weekly Goals" href={boardHref} segments={statusSegments(true)} empty="No weekly goals yet." />
        <StatRingCard
          title="Tickets"
          href="/tickets"
          empty="No tickets assigned to you."
          segments={[
            { label: "Unresolved", count: ticketCount("UNRESOLVED"), color: "#c2410c" },
            { label: "Resolved", count: ticketCount("RESOLVED"), color: STATUS_COLORS.COMPLETE },
          ]}
        />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 20, alignItems: "start" }}>
        <div className="card" style={{ padding: "22px 22px 26px" }}>
          <OnLeaveToday
            today={onLeaveToday.map((l) => ({
              id: l.id,
              name: l.user.name?.trim() || l.user.email,
              when: `until ${fmtDate(l.endDate)}`,
            }))}
            upcoming={upcomingLeave.map((l) => ({
              id: l.id,
              name: l.user.name?.trim() || l.user.email,
              when: `${fmtDate(l.startDate)} → ${fmtDate(l.endDate)}`,
            }))}
          />
        </div>
      </div>
    </div>
  );
}

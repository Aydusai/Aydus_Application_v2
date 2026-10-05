import { redirect } from "next/navigation";
import { requireUser, fmtDate } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { OnLeaveToday, Birthdays, AssignTaskButton } from "./dashboard-client";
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

  const [onLeaveToday, upcomingLeave, taskGroups, ticketGroups, staffBirthdays, people] = await Promise.all([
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
    // Tickets you raised.
    prisma.ticket.groupBy({ by: ["status"], where: { raisedById: user.id }, _count: { _all: true } }),
    // Dates of birth from Administration → Employees.
    prisma.user.findMany({
      where: { status: "ACTIVE", userType: "EMPLOYEE", role: { name: { not: "SUPER_ADMIN" } }, dateOfBirth: { not: null } },
      select: { id: true, name: true, email: true, dateOfBirth: true },
    }),
    // Who a task can be given to: active staff, not the Super Admin account.
    prisma.user.findMany({
      where: { status: "ACTIVE", userType: "EMPLOYEE", role: { name: { not: "SUPER_ADMIN" } } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, email: true },
    }),
  ]);

  // "Today" is India's today, not the server's. Upcoming = the next 30 days.
  const ist = new Date(Date.now() + 5.5 * 3600 * 1000);
  const todayUTC = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate());
  const DAY = 86400000;
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const birthdays = staffBirthdays
    .map((u) => {
      const dob = u.dateOfBirth!;
      let next = Date.UTC(ist.getUTCFullYear(), dob.getUTCMonth(), dob.getUTCDate());
      if (next < todayUTC) next = Date.UTC(ist.getUTCFullYear() + 1, dob.getUTCMonth(), dob.getUTCDate());
      return { id: u.id, name: u.name?.trim() || u.email, days: Math.round((next - todayUTC) / DAY), label: `${dob.getUTCDate()} ${MONTHS[dob.getUTCMonth()]}` };
    })
    .sort((a, b) => a.days - b.days || a.name.localeCompare(b.name));
  const birthdaysToday = birthdays.filter((b) => b.days === 0).map((b) => ({ id: b.id, name: b.name, when: b.label }));
  const birthdaysUpcoming = birthdays
    .filter((b) => b.days > 0 && b.days <= 30)
    .map((b) => ({ id: b.id, name: b.name, when: `${b.label} · ${b.days === 1 ? "tomorrow" : `in ${b.days} days`}` }));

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
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap", marginBottom: 30 }}>
        <h1 style={{ fontSize: "clamp(30px,5vw,42px)", margin: 0 }}>Dashboard</h1>
        <AssignTaskButton people={people.map((p) => ({ id: p.id, label: p.name?.trim() || p.email }))} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 20, alignItems: "stretch", marginBottom: 20 }}>
        <StatRingCard title="Tasks" href={boardHref} segments={statusSegments(false)} empty="No tasks on your board yet." />
        <StatRingCard title="Weekly Goals" href={boardHref} segments={statusSegments(true)} empty="No weekly goals yet." />
        <StatRingCard
          title="Tickets"
          href="/tickets"
          empty="You haven’t raised any tickets."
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
        <div className="card" style={{ padding: "22px 22px 26px" }}>
          <Birthdays today={birthdaysToday} upcoming={birthdaysUpcoming} />
        </div>
      </div>
    </div>
  );
}

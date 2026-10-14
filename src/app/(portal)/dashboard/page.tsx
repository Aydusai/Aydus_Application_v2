import { redirect } from "next/navigation";
import { requireUser, can, fmtDate } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { ActionHub, Notices, type ActionItem, type AlertPerson } from "./dashboard-client";
import { NotificationBell } from "../notifications";
import { StatRingCard } from "./stat-ring";

const STATUS_COLORS = { NOT_STARTED: "#8C92A6", IN_PROGRESS: "#2847E0", COMPLETE: "#1E9E63" };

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

  const isSuper = user.role === "SUPER_ADMIN";
  const seesAllTickets = isSuper || can(user, "tickets.view_all");
  // Alerts: granted per person, never by default.
  // The Team view of Action items: Team alerts, or anyone who can open team boards.
  const seesAlerts = isSuper || can(user, "dashboard.alerts") || can(user, "kanban.view_team");

  // This month (India time), for the Notices card.
  const istMonth = new Date(Date.now() + 5.5 * 3600 * 1000);
  const monthStart = new Date(Date.UTC(istMonth.getUTCFullYear(), istMonth.getUTCMonth(), 1));
  const monthEnd = new Date(Date.UTC(istMonth.getUTCFullYear(), istMonth.getUTCMonth() + 1, 0));
  const [onLeaveToday, monthLeave, taskGroups, ticketGroups, staffBirthdays, people, openItems, openTickets, notifRows, unread] = await Promise.all([
    prisma.leaveRequest.findMany({
      where: { status: "APPROVED", startDate: { lte: todayDate }, endDate: { gte: todayDate } },
      select: { id: true, endDate: true, user: { select: { id: true, name: true, email: true } } },
      orderBy: { startDate: "asc" },
    }),
    prisma.leaveRequest.findMany({
      // From today to the end of this month: ongoing leave counts, finished leave doesn't.
      where: { status: "APPROVED", startDate: { lte: monthEnd }, endDate: { gte: todayDate } },
      select: { id: true, startDate: true, endDate: true, user: { select: { name: true, email: true } } },
      orderBy: { startDate: "asc" },
      take: 100,
    }),
    // Your own board, split into plain tasks and weekly goals; ticket cards are
    // counted under Tickets instead.
    myBoard
      ? prisma.task.groupBy({ by: ["isWeeklyGoal", "status"], where: { boardId: myBoard.id, ticketId: null, carriedToId: null }, _count: { _all: true } })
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
    // Action items: your open weekly goals and tasks...
    myBoard
      ? prisma.task.findMany({
          where: { boardId: myBoard.id, ticketId: null, carriedToId: null, status: { not: "COMPLETE" } },
          select: { id: true, title: true, isWeeklyGoal: true, deadline: true, weekOf: true },
          take: 300,
        })
      : Promise.resolve([] as { id: string; title: string; isWeeklyGoal: boolean; deadline: Date | null; weekOf: string | null }[]),
    // ...and the open tickets you can see: your own, or everyone's with "See all tickets".
    prisma.ticket.findMany({
      where: { status: "UNRESOLVED", ...(seesAllTickets ? {} : { raisedById: user.id }) },
      select: { id: true, title: true, deadline: true },
      take: 300,
    }),
    // The bell sits in this page's header (the layout's top bar steps aside here).
    prisma.notification.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { id: true, message: true, href: true, readAt: true, createdAt: true },
    }),
    prisma.notification.count({ where: { userId: user.id, readAt: null } }),
  ]);

  // Group them by urgency, in India time: overdue, today, this week (to Sunday), later.
  const istNow = new Date(Date.now() + 5.5 * 3600 * 1000);
  const todayISO = istNow.toISOString().slice(0, 10);
  const dow = istNow.getUTCDay();
  const weekMonday = new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate() + (dow === 0 ? -6 : 1 - dow))).toISOString().slice(0, 10);
  const weekSunday = new Date(Date.parse(weekMonday + "T00:00:00Z") + 6 * 86400000).toISOString().slice(0, 10);
  const groupOf = (dueISO: string | null, weekly: boolean, weekOf: string | null): ActionItem["group"] => {
    if (dueISO) {
      if (dueISO < todayISO) return "overdue";
      if (dueISO === todayISO) return "today";
      return dueISO <= weekSunday ? "week" : "later";
    }
    // A weekly goal with no deadline belongs to its week.
    if (weekly && weekOf) return weekOf < weekMonday ? "overdue" : weekOf === weekMonday ? "week" : "later";
    return "later";
  };
  const GROUP_ORDER = { overdue: 0, today: 1, week: 2, later: 3 } as const;
  const actionItems: ActionItem[] = [
    ...openItems.map((t) => {
      const dueISO = t.deadline ? t.deadline.toISOString().slice(0, 10) : null;
      return { id: t.id, title: t.title, kind: (t.isWeeklyGoal ? "WG" : "T") as ActionItem["kind"], dueISO, group: groupOf(dueISO, t.isWeeklyGoal, t.weekOf) };
    }),
    ...openTickets.map((t) => {
      const dueISO = t.deadline ? t.deadline.toISOString().slice(0, 10) : null;
      return { id: t.id, title: t.title, kind: "TK" as const, dueISO, group: groupOf(dueISO, false, null) };
    }),
  ]
    .sort((a, b) =>
      GROUP_ORDER[a.group] - GROUP_ORDER[b.group] ||
      (a.dueISO ?? "9999").localeCompare(b.dueISO ?? "9999") ||
      a.title.localeCompare(b.title));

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
      return { id: u.id, name: u.name?.trim() || u.email, days: Math.round((next - todayUTC) / DAY), label: `${dob.getUTCDate()} ${MONTHS[dob.getUTCMonth()]}`, nextISO: new Date(next).toISOString().slice(0, 10) };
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
  // ── Alerts: everyone else's Boards, for leads ──
  const alerts = seesAlerts ? await loadTeamAlerts() : null;
  async function loadTeamAlerts(): Promise<AlertPerson[]> {
    const lastMonday = new Date(Date.parse(weekMonday + "T00:00:00Z") - 7 * 86400000).toISOString().slice(0, 10);
    const todayStart = new Date(todayISO + "T00:00:00Z");
    const boards = await prisma.board.findMany({
      where: {
        type: "DEFAULT",
        ownerId: { not: user.id },
        owner: { status: "ACTIVE", userType: "EMPLOYEE", role: { name: { not: "SUPER_ADMIN" } } },
      },
      select: {
        slug: true,
        owner: { select: { id: true, name: true, email: true } },
        tasks: {
          where: {
            ticketId: null,
            OR: [
              // Open and due today or earlier...
              { status: { not: "COMPLETE" }, carriedToId: null, deadline: { lte: todayStart } },
              // ...or a weekly goal from a past week with no deadline...
              { status: { not: "COMPLETE" }, carriedToId: null, isWeeklyGoal: true, deadline: null, weekOf: { lt: weekMonday } },
              // ...plus last week's goals, for "missed last week".
              { isWeeklyGoal: true, weekOf: lastMonday },
            ],
          },
          select: { id: true, title: true, status: true, isWeeklyGoal: true, deadline: true, weekOf: true },
        },
      },
    });
    const onLeave = new Set(onLeaveToday.map((l) => l.user.id));
    const opensGoals = isSuper || can(user, "kanban.view_team") || can(user, "weeklygoals.manage");
    const opensTasks = isSuper || can(user, "kanban.view_team");
    const DAY = 86400000;

    return boards
      .filter((b) => b.owner)
      .map((b) => {
        const base = b.slug ? `/${b.slug}` : null;
        const hrefFor = (id: string, weekly: boolean) =>
          base && (weekly ? opensGoals : opensTasks) ? `${base}?view=${weekly ? "goals" : "tasks"}&focus=${id}` : null;
        const overdue: AlertPerson["overdue"] = [];
        const today: AlertPerson["today"] = [];
        for (const t of b.tasks) {
          if (t.status === "COMPLETE") continue;
          // A goal without a deadline is due at the end of its week.
          const dueISO = t.deadline
            ? t.deadline.toISOString().slice(0, 10)
            : t.isWeeklyGoal && t.weekOf ? new Date(Date.parse(t.weekOf + "T00:00:00Z") + 6 * DAY).toISOString().slice(0, 10) : null;
          if (!dueISO || dueISO > todayISO) continue;
          const item = { id: t.id, title: t.title, kind: (t.isWeeklyGoal ? "WG" : "T") as "WG" | "T", dueISO, href: hrefFor(t.id, t.isWeeklyGoal) };
          if (dueISO < todayISO) overdue.push({ ...item, daysLate: Math.round((Date.parse(todayISO) - Date.parse(dueISO)) / DAY) });
          // Due today and not even started is the one worth a nudge.
          else if (t.status === "NOT_STARTED") today.push({ ...item, daysLate: 0 });
        }
        overdue.sort((x, y) => y.daysLate - x.daysLate);
        const lastWeek = b.tasks.filter((t) => t.isWeeklyGoal && t.weekOf === lastMonday);
        return {
          id: b.owner!.id,
          name: b.owner!.name?.trim() || b.owner!.email,
          goalsHref: base && opensGoals ? `${base}?view=goals` : null,
          onLeave: onLeave.has(b.owner!.id),
          overdue,
          today,
          lastWeek: { done: lastWeek.filter((t) => t.status === "COMPLETE").length, total: lastWeek.length },
        };
      })
      .sort((a, c) => a.name.localeCompare(c.name));
  }

  const ticketCount = (status: string) => ticketGroups.find((g) => g.status === status)?._count._all ?? 0;
  const boardHref = myBoard?.slug ? `/${myBoard.slug}` : "/kanban";

  // The header's line: today in India time, and what's pressing.
  const DAYS_FULL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const MONTHS_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const dateLine = `${DAYS_FULL[istNow.getUTCDay()]}, ${istNow.getUTCDate()} ${MONTHS_FULL[istNow.getUTCMonth()]}`;
  const firstName = (user.name?.trim() || user.email || "").split(/\s+/)[0];
  const nOf = (g: ActionItem["group"]) => actionItems.filter((i) => i.group === g).length;
  const pressing = [
    nOf("overdue") ? `${nOf("overdue")} overdue` : null,
    nOf("today") ? `${nOf("today")} due today` : null,
    nOf("week") ? `${nOf("week")} more this week` : null,
  ].filter(Boolean).join(", ");
  // A plain hello, by the time of day in India. The numbers live in Action items.
  void pressing;
  const hour = istNow.getUTCHours();
  void hour;
  const greeting = `Hey ${firstName}, good to see you!`;

  const card: React.CSSProperties = { boxSizing: "border-box", borderRadius: 22, background: "#fff", minWidth: 0 };

  return (
    <div className="studio-page" style={{ fontFamily: "var(--font-studio)", color: "var(--studio-ink)", display: "flex", flexDirection: "column", gap: 14 }}>
      {/* Header: the date, the page, what's pressing - with the bell and Add Task / Goal */}
      <section className="studio-hero" style={{ position: "relative", borderRadius: 24, background: "var(--studio-blue)", color: "#fff", display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: 20, minHeight: 176, boxSizing: "border-box" }}>
        {/* Decoration in its own clipped layer, so the bell's panel can hang below the card. */}
        <div aria-hidden="true" style={{ position: "absolute", inset: 0, borderRadius: 24, overflow: "hidden", pointerEvents: "none" }}>
          <div className="studio-hero-circle" style={{ position: "absolute", borderRadius: "50%", background: "var(--studio-orange)" }} />
          <div className="studio-hero-square" style={{ position: "absolute", right: 200, top: 22, width: 44, height: 44, borderRadius: 14, border: "2.5px solid #fff", opacity: 0.4, transform: "rotate(14deg)" }} />
        </div>
        <div style={{ position: "relative", display: "flex", flexDirection: "column", gap: 7 }}>
          <span style={{ fontSize: 14, fontWeight: 600, opacity: 0.9 }}>{dateLine}</span>
          <h1 style={{ margin: 0, fontFamily: "var(--font-studio-display)", fontWeight: 800, fontSize: "clamp(32px, 3.4vw, 46px)", lineHeight: 1, letterSpacing: "-0.02em" }}>Dashboard</h1>
          <span style={{ fontSize: 16.5, fontWeight: 500 }}>{greeting}</span>
        </div>
        <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 8 }}>
          <NotificationBell
            onHero
            unread={unread}
            items={notifRows.map((n) => ({ id: n.id, message: n.message, href: n.href, at: n.createdAt.toISOString(), read: n.readAt !== null }))}
          />
        </div>
      </section>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(260px, 100%), 1fr))", gap: 14 }}>
        <StatRingCard title="Tasks" tint="var(--studio-blue-tint)" href={boardHref} segments={statusSegments(false)} empty="No tasks on your board yet." />
        <StatRingCard title="Weekly Goals" tint="var(--studio-peach)" href={myBoard?.slug ? `${boardHref}?view=goals` : boardHref} segments={statusSegments(true)} empty="No weekly goals yet." />
        <StatRingCard
          title="Tickets"
          tint="var(--studio-mint)"
          href="/tickets"
          empty="You haven’t raised any tickets."
          segments={[
            { label: "Unresolved", count: ticketCount("UNRESOLVED"), color: "#E8691C" },
            { label: "Resolved", count: ticketCount("RESOLVED"), color: STATUS_COLORS.COMPLETE },
          ]}
        />
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "stretch" }}>
        <section style={{ ...card, flex: "3 1 450px", padding: "22px 26px" }}>
          <ActionHub items={actionItems} todayISO={todayISO} boardHref={boardHref} team={alerts} />
        </section>
        <section style={{ ...card, flex: "2 1 340px", padding: "22px 24px", display: "flex", flexDirection: "column" }}>
          <Notices
            monthLabel={MONTHS_FULL[istNow.getUTCMonth()]}
            items={[
              ...monthLeave.map((l) => {
                const startISO = l.startDate.toISOString().slice(0, 10);
                const endISO = l.endDate.toISOString().slice(0, 10);
                const one = startISO === endISO;
                return {
                  kind: "leave" as const, id: l.id, name: l.user.name?.trim() || l.user.email,
                  when: one ? `On leave ${fmtDate(l.startDate)}` : `On leave ${fmtDate(l.startDate)} - ${fmtDate(l.endDate)}`,
                  sortKey: startISO,
                  now: startISO <= todayISO && endISO >= todayISO,
                  past: endISO < todayISO,
                };
              }),
              // Birthdays falling in this month, earlier ones included.
              ...birthdays
                // Still to come this month (today included).
                .filter((bd) => bd.nextISO.slice(0, 7) === todayISO.slice(0, 7))
                .map((bd) => {
                  const dateISO = `${todayISO.slice(0, 4)}-${bd.nextISO.slice(5)}`;
                  return {
                    kind: "birthday" as const, id: bd.id, name: bd.name,
                    when: `Birthday ${bd.label}`, sortKey: dateISO, now: dateISO === todayISO, past: dateISO < todayISO,
                  };
                }),
            ].sort((x, y) => x.sortKey.localeCompare(y.sortKey))}
          />
        </section>
      </div>
    </div>
  );
}

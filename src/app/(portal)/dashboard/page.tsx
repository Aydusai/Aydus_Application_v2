import { redirect } from "next/navigation";
import Link from "next/link";
import { requireUser, can, fmtDate, isAdminAccess, ticketVisibleWhere, personalBoardsVisibleWhere } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { Notices, AddTaskButton, type NoticeItem } from "./dashboard-client";
import { canManageAccess } from "@/lib/access/guard";
import { pendingApprovalsFor } from "@/lib/access/approvals";
import { ActionTimeline, type TimelineItem } from "./action-timeline";
import { workTodayFor } from "@/lib/work-today";
import { canClockInToday, today as istToday } from "@/lib/attendance-leave";
import { WorkTodayBar, ClockButtons } from "./work-today";
import { TeamBoard } from "../attendance/team-board";

/**
 * Clock in / Clock out in the header. Hidden for now (30 Dec): no clocking in
 * or out anywhere. The code and data stay; set to true to bring them back.
 */
const SHOW_CLOCK_BUTTONS = false;

/**
 * Dashboard: your own tasks (old weekly goals included) and tickets at a glance, then who's
 * on leave. External logins don't get a Dashboard.
 */
export default async function DashboardPage() {
  const user = await requireUser();
  if (user.userType === "EXTERNAL") redirect("/kanban");

  const todayDate = new Date();
  todayDate.setUTCHours(0, 0, 0, 0);

  const myBoard = await prisma.board.findFirst({ where: { type: "DEFAULT", ownerId: user.id }, select: { id: true, slug: true } });

  const isSuper = user.role === "SUPER_ADMIN";
  // Alerts: granted per person, never by default.
  // The Team view of Action items: Team alerts, or anyone who can open team boards.
  const seesAlerts = isSuper || can(user, "dashboard.alerts") || can(user, "kanban.view_team");

  // This month (India time), for the Notices card.
  const istMonth = new Date(Date.now() + 5.5 * 3600 * 1000);
  const monthStart = new Date(Date.UTC(istMonth.getUTCFullYear(), istMonth.getUTCMonth(), 1));
  const monthEnd = new Date(Date.UTC(istMonth.getUTCFullYear(), istMonth.getUTCMonth() + 1, 0));
  const [onLeaveToday, monthLeave, taskGroups, ticketGroups, staffBirthdays, people, openItems, openTickets] = await Promise.all([
    prisma.leaveRequest.findMany({
      where: { status: "APPROVED", startDate: { lte: todayDate }, endDate: { gte: todayDate } },
      select: { id: true, endDate: true, user: { select: { id: true, name: true, email: true } } },
      orderBy: { startDate: "asc" },
    }),
    prisma.leaveWfhRequest.findMany({
      // Approved leave from today to the end of this month (or the next 7 days, if
      // that reaches further): ongoing leave counts, finished leave doesn't. Leave
      // lives in LeaveWfhRequest now; work from home and comp off aren't leave.
      where: {
        status: "APPROVED", type: { in: ["EL", "SL", "ML", "LEAVE"] },
        startDate: { lte: new Date(Math.max(monthEnd.getTime(), todayDate.getTime() + 7 * 86400000)) }, endDate: { gte: todayDate },
        user: { deletedAt: null, status: "ACTIVE" },
      },
      select: { id: true, startDate: true, endDate: true, user: { select: { id: true, name: true, email: true } } },
      orderBy: { startDate: "asc" },
      take: 100,
    }),
    // Your own board, split into plain tasks and weekly goals; ticket cards are
    // counted under Tickets instead.
    myBoard
      ? prisma.task.groupBy({ by: ["isWeeklyGoal", "status"], where: { boardId: myBoard.id, ticketId: null, carriedToId: null, deletedAt: null }, _count: { _all: true } })
      : Promise.resolve([] as { isWeeklyGoal: boolean; status: string; _count: { _all: number } }[]),
    // Tickets you can see: raised by you or assigned to you.
    prisma.ticket.groupBy({ by: ["status"], where: ticketVisibleWhere(user.id), _count: { _all: true } }),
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
          where: { boardId: myBoard.id, ticketId: null, carriedToId: null, deletedAt: null, status: { not: "COMPLETE" } },
          select: { id: true, title: true, status: true, isWeeklyGoal: true, deadline: true, weekOf: true },
          take: 300,
        })
      : Promise.resolve([] as { id: string; title: string; status: string; isWeeklyGoal: boolean; deadline: Date | null; weekOf: string | null }[]),
    // ...and the open tickets you can see: raised by you or assigned to you.
    prisma.ticket.findMany({
      where: { status: "UNRESOLVED", ...ticketVisibleWhere(user.id) },
      select: { id: true, title: true, deadline: true },
      take: 300,
    }),
  ]);

  // Public holidays from today to the end of the month, for Notices.
  const monthHolidays = await prisma.publicHoliday.findMany({
    where: { date: { gte: todayDate, lte: monthEnd }, deletedAt: null },
    orderBy: { date: "asc" },
    select: { id: true, date: true, label: true },
  });

  // Who's in (the weekly table, admins only) loads itself in the browser.
  // The old "Who's in today" card (whosInToday, WhosInToday) is no longer shown.
  const showWhosIn = isAdminAccess(user);
  const [needs, workToday, clockGate, todayEvents] = await Promise.all([
    loadNeeds(),
    workTodayFor(user),
    SHOW_CLOCK_BUTTONS ? canClockInToday(user.id) : Promise.resolve({ allowed: false }),
    SHOW_CLOCK_BUTTONS ? prisma.attendanceEvent.count({ where: { userId: user.id, date: istToday(), deletedAt: null } }) : Promise.resolve(0),
  ]);
  // What waits on you: tool access to approve, joining forms, and tool runs that got stuck.
  async function loadNeeds(): Promise<Need[]> {
    const out: Need[] = [];
    const nameOf = (u: { name: string | null; email: string }) => u.name?.trim() || u.email;
    for (const a of await pendingApprovalsFor(user.id)) {
      const by = a.requestedBy ? a.requestedBy.split("@")[0] : null;
      out.push({
        key: `appr-${a.runId}`, icon: "key", tone: "violet", title: `Tool access for ${a.person.name}`,
        sub: `${a.tools.length} ${a.tools.length === 1 ? "tool" : "tools"}${by ? ` · asked by ${by}` : ""}`,
        href: "/admin/approvals", action: "Review", primary: true,
      });
    }
    if (can(user, "users.manage") && isAdminAccess(user)) {
      const forms = await prisma.user.findMany({
        where: { status: "REQUESTED", userType: "EMPLOYEE" },
        orderBy: { createdAt: "desc" },
        select: { name: true, email: true },
        take: 20,
      });
      if (forms.length) {
        out.push({
          key: "forms", icon: "inbox", tone: "grey", title: forms.length === 1 ? "1 joining form" : `${forms.length} joining forms`,
          sub: forms.slice(0, 3).map(nameOf).join(", ") + (forms.length > 3 ? ` and ${forms.length - 3} more` : ""),
          href: "/admin/requests", action: "Review",
        });
      }
    }
    if (canManageAccess(user)) {
      const since = new Date(Date.now() - 30 * 86400000);
      const runs = await prisma.accessRun.findMany({
        where: {
          dryRun: false, startedAt: { gte: since },
          OR: [{ kind: "ONBOARD", status: { in: ["FAILED", "PARTIAL"] } }, { kind: "OFFBOARD", status: { in: ["WAITING", "FAILED", "PARTIAL"] } }],
        },
        orderBy: { startedAt: "desc" },
        take: 10,
        select: { id: true, kind: true, status: true, userId: true, user: { select: { name: true, email: true } }, steps: { select: { status: true } } },
      });
      for (const r of runs) {
        const failed = r.steps.filter((x) => x.status === "FAILED").length;
        const open = r.steps.filter((x) => x.status === "MANUAL" || x.status === "PENDING").length;
        const who = nameOf(r.user);
        const sub = failed ? `${failed} ${failed === 1 ? "step" : "steps"} failed` : open ? `${open} ${open === 1 ? "task" : "tasks"} still open` : "Needs a look";
        out.push({
          key: `run-${r.id}`, icon: failed ? "alert" : "clock", tone: failed ? "red" : "amber",
          title: `${who}'s ${r.kind === "ONBOARD" ? "onboarding" : "offboarding"}`, sub, subTone: failed ? "red" : undefined,
          href: `/admin/employees/${r.userId}?run=${r.id}#last-run`, action: "Open", link: true,
        });
      }
    }
    return out;
  }

  // Group them by urgency, in India time: overdue, today, this week (to Sunday), later.
  const istNow = new Date(Date.now() + 5.5 * 3600 * 1000);
  const todayISO = istNow.toISOString().slice(0, 10);
  const dow = istNow.getUTCDay();
  const weekMonday = new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate() + (dow === 0 ? -6 : 1 - dow))).toISOString().slice(0, 10);
  const weekSunday = new Date(Date.parse(weekMonday + "T00:00:00Z") + 6 * 86400000).toISOString().slice(0, 10);
  const groupOf = (dueISO: string | null, weekly: boolean, weekOf: string | null): TimelineItem["group"] => {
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
  const myBoardHref = myBoard?.slug ? `/${myBoard.slug}` : "/kanban";
  const actionItems: TimelineItem[] = [
    ...openItems.map((t) => {
      // A goal without a deadline is due at the end of its week.
      const dueISO = t.deadline
        ? t.deadline.toISOString().slice(0, 10)
        : t.isWeeklyGoal && t.weekOf ? new Date(Date.parse(t.weekOf + "T00:00:00Z") + 5 * 86400000).toISOString().slice(0, 10) : null;
      return {
        id: t.id, title: t.title, kind: (t.isWeeklyGoal ? "WG" : "T") as TimelineItem["kind"], dueISO, group: groupOf(dueISO, t.isWeeklyGoal, t.weekOf),
        status: t.status as TimelineItem["status"], href: `${myBoardHref}?focus=${t.id}`, canSet: true,
      };
    }),
    ...openTickets.map((t) => {
      const dueISO = t.deadline ? t.deadline.toISOString().slice(0, 10) : null;
      return { id: t.id, title: t.title, kind: "TK" as const, dueISO, group: groupOf(dueISO, false, null), status: "NOT_STARTED" as const, href: `/tickets?focus=${t.id}`, canSet: true };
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

  // Tasks and old weekly goals together, by status.
  const countOf = (status: string) =>
    taskGroups.filter((g) => g.status === status).reduce((n, g) => n + g._count._all, 0);
  // The quiet summary line under the number: to do, in progress, done.
  const statOf = () => {
    const todo = countOf("NOT_STARTED"), doing = countOf("IN_PROGRESS"), partly = countOf("PARTLY_DONE"), done = countOf("COMPLETE");
    const open = todo + doing + partly;
    return { open, pct: open + done ? Math.round((done / (open + done)) * 100) : 0, detail: `${todo} to do · ${doing} in progress · ${partly} partly done · ${done} done` };
  };
  // ── Alerts: everyone else's Boards, for leads ──
  // ── The Team view: everyone else's open work, on the same timeline ──
  const team = seesAlerts ? await loadTeamItems() : null;
  async function loadTeamItems(): Promise<TimelineItem[]> {
    const boards = await prisma.board.findMany({
      where: {
        type: "DEFAULT",
        ownerId: { not: user.id },
        owner: { status: "ACTIVE", userType: "EMPLOYEE", role: { name: { not: "SUPER_ADMIN" } } },
        ...personalBoardsVisibleWhere(user),
      },
      select: {
        slug: true,
        owner: { select: { id: true, name: true, email: true } },
        tasks: {
          where: { ticketId: null, carriedToId: null, deletedAt: null, status: { not: "COMPLETE" } },
          select: { id: true, title: true, status: true, isWeeklyGoal: true, deadline: true, weekOf: true },
          take: 200,
        },
      },
    });
    const opensGoals = isSuper || can(user, "kanban.view_team") || can(user, "weeklygoals.manage");
    const opensTasks = isSuper || can(user, "kanban.view_team");
    const out: TimelineItem[] = [];
    for (const b of boards) {
      if (!b.owner) continue;
      const who = b.owner.name?.trim() || b.owner.email;
      const whoId = b.owner.id;
      for (const t of b.tasks) {
        // A goal without a deadline is due at the end of its week.
        const dueISO = t.deadline
          ? t.deadline.toISOString().slice(0, 10)
          : t.isWeeklyGoal && t.weekOf ? new Date(Date.parse(t.weekOf + "T00:00:00Z") + 5 * 86400000).toISOString().slice(0, 10) : null;
        const opens = t.isWeeklyGoal ? opensGoals : opensTasks;
        out.push({
          id: t.id, title: t.title, kind: t.isWeeklyGoal ? "WG" : "T", dueISO, group: groupOf(dueISO, t.isWeeklyGoal, t.weekOf),
          status: t.status as TimelineItem["status"], href: b.slug && opens ? `/${b.slug}?focus=${t.id}` : null, canSet: opens, who, whoId,
        });
      }
    }
    return out;
  }

  const ticketCount = (status: string) => ticketGroups.find((g) => g.status === status)?._count._all ?? 0;
  const boardHref = myBoard?.slug ? `/${myBoard.slug}` : "/kanban";

  // The header's line: today in India time, and what's pressing.
  const DAYS_FULL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const MONTHS_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const dateLine = `${DAYS_FULL[istNow.getUTCDay()]}, ${istNow.getUTCDate()} ${MONTHS_FULL[istNow.getUTCMonth()]}`;
  const firstName = (user.name?.trim() || user.email || "").split(/\s+/)[0];
  const nOf = (g: TimelineItem["group"]) => actionItems.filter((i) => i.group === g).length;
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

  // Weekly goals are tasks now: old goals count under Tasks.
  const taskStat = statOf();
  const stats = [
    { label: "Tasks", icon: "tasks" as const, num: taskStat.open, unit: "open", pct: taskStat.pct, detail: taskStat.detail, href: boardHref },
    { label: "Tickets", icon: "tickets" as const, num: ticketCount("UNRESOLVED"), unit: "unresolved",
      pct: ticketCount("UNRESOLVED") + ticketCount("RESOLVED") ? Math.round((ticketCount("RESOLVED") / (ticketCount("UNRESOLVED") + ticketCount("RESOLVED"))) * 100) : 0,
      detail: `${ticketCount("RESOLVED")} resolved`, href: "/tickets" },
  ];

  const nOver = nOf("overdue"), nToday = nOf("today");
  const dueLine = [nOver ? `${nOver} overdue` : null, nToday ? `${nToday} due today` : null].filter(Boolean).join(" and ");
  const needLine = needs.length ? `${needs.length} ${needs.length === 1 ? "item needs" : "items need"} you${isAdminAccess(user) ? " as admin" : ""}.` : "";
  const summaryLine = [dueLine ? `${dueLine}.` : "", needLine].filter(Boolean).join(" ");

  const notices: NoticeItem[] = [
    ...monthLeave.map((l) => {
      const startISO = l.startDate.toISOString().slice(0, 10);
      const endISO = l.endDate.toISOString().slice(0, 10);
      const one = startISO === endISO;
      const now = startISO <= todayISO && endISO >= todayISO;
      // A short, formal line for everyone. Never the kind of leave.
      const tail = now
        ? (endISO === todayISO ? " is on leave today." : ` is on leave until ${shortDay(l.endDate)}.`)
        : one ? ` will be on leave on ${shortDay(l.startDate)}.` : ` will be on leave from ${shortDay(l.startDate)} to ${shortDay(l.endDate)}.`;
      return {
        kind: "leave" as const, id: l.id, userId: l.user.id, name: l.user.name?.trim() || l.user.email, tail,
        when: one ? `${DOW_SHORT[l.startDate.getUTCDay()]} ${shortDay(l.startDate)}` : `${shortDay(l.startDate)} – ${shortDay(l.endDate)}`,
        sortKey: startISO,
        now,
        past: endISO < todayISO,
      };
    }),
    // Birthdays: only the day before and the day itself.
    ...birthdays
      .filter((bd) => bd.days <= 1)
      .map((bd) => ({
        kind: "birthday" as const, id: bd.id, userId: bd.id, name: bd.name,
        lead: bd.days === 0 ? "It’s " : "",
        tail: bd.days === 0 ? "’s birthday today. Wish them well!" : "’s birthday is tomorrow.",
        when: bd.label,
        sortKey: bd.nextISO, now: bd.days === 0, past: false,
      })),
    ...monthHolidays.map((h) => {
      const iso = h.date.toISOString().slice(0, 10);
      return {
        kind: "holiday" as const, id: h.id, name: h.label,
        when: `Holiday, ${DOW_SHORT[h.date.getUTCDay()]} ${shortDay(h.date)}`,
        sortKey: iso, now: iso === todayISO, past: false,
      };
    }),
  ].sort((x, y) => x.sortKey.localeCompare(y.sortKey));

  return (
    <div className="pg hm2">
      <header className="pg-head">
        <div className="hm2-hello">
          <span className="hm2-date">{dateLine}</span>
          <h1 className="pg-title">{greeting}</h1>
          {summaryLine && <p className="hm2-sum">{summaryLine}</p>}
        </div>
        <div className="wt-head-btns">
          {SHOW_CLOCK_BUTTONS && clockGate.allowed && <ClockButtons clockedIn={todayEvents % 2 === 1} />}
          <AddTaskButton />
        </div>
      </header>

      <div className="pg-body">
        {workToday && <WorkTodayBar wt={workToday} />}
        <section aria-label="Summary" className="hm2-stats hm3-stats">
          {stats.map((s) => (
            <a key={s.label} href={s.href} className="pg-card hm2-stat">
              <span className="hm2-stat-label">
                <span className="hm2-stat-ico" aria-hidden="true">{STAT_ICONS[s.icon]}</span>
                {s.label}
              </span>
              <span className="hm2-num"><b>{s.num}</b><span>{s.unit}</span></span>
              <span className="hm2-bar" aria-hidden="true"><span style={{ width: `${s.pct}%` }} /></span>
              <span className="hm2-detail">{s.detail}</span>
            </a>
          ))}
        </section>

        {/* Who's in: the same weekly table as Team Records > Attendance. Admins only. */}
        {showWhosIn && <TeamBoard maxRows={10} plainLeave />}

        {SHOW_ACTIONS_AND_NOTICES ? (
          <div className="hm2-cols">
            <section aria-label="Action items" className="hm2-main">
              <ActionTimeline items={actionItems} todayISO={todayISO} team={team} />
            </section>
            <div className="hm2-side">
              {needs.length > 0 && <NeedsYou items={needs} admin={isAdminAccess(user)} />}
              <section aria-label="Notices">
                <Notices monthLabel={MONTHS_FULL[istNow.getUTCMonth()]} items={notices} />
              </section>
            </div>
          </div>
        ) : needs.length > 0 && <NeedsYou items={needs} admin={isAdminAccess(user)} />}
      </div>
    </div>
  );
}

// Action items and Notices are hidden for now (client, 2026-12-31); set true to bring them back.
const SHOW_ACTIONS_AND_NOTICES = false;

const DOW_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "25 Dec" */
const shortDay = (d: Date) => `${d.getUTCDate()} ${MON_SHORT[d.getUTCMonth()]}`;

const STAT_ICONS = {
  tasks: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="m8.5 12.5 2.5 2.5 4.5-5" /></svg>,
  tickets: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4z" /></svg>,
};

type Need = {
  key: string; icon: "key" | "inbox" | "alert" | "clock"; tone: "violet" | "grey" | "red" | "amber";
  title: string; sub: string; subTone?: "red"; href: string; action: string; primary?: boolean; link?: boolean;
};

const NEED_ICONS: Record<Need["icon"], React.ReactNode> = {
  key: <><circle cx="8" cy="15" r="4" /><path d="m11 12 9-9M17 6l2 2M15 8l2 2" /></>,
  inbox: <path d="M3 13h5l1.5 3h5L16 13h5M5 5h14l2 8v6H3v-6z" />,
  alert: <><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16.5v.5" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
};

function NeedsYou({ items, admin }: { items: Need[]; admin: boolean }) {
  return (
    <section aria-labelledby="needs-h" className="pg-card">
      <div className="pg-card-head">
        <span className="pg-ico" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6z" /></svg>
        </span>
        <div className="pg-card-titles">
          <h2 id="needs-h" className="pg-card-title">Needs you</h2>
          <div className="pg-card-sub">{items.length} {items.length === 1 ? "item" : "items"}{admin ? " · Admin" : ""}</div>
        </div>
      </div>
      {items.map((n) => (
        <div key={n.key} className="hm-need">
          <span className={`hm-need-ico t-${n.tone}`} aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{NEED_ICONS[n.icon]}</svg>
          </span>
          <span className="hm-ntext">
            <span className="hm-nname">{n.title}</span>
            <span className={`hm-nwhen${n.subTone === "red" ? " is-red" : ""}`}>{n.sub}</span>
          </span>
          {n.link
            ? <Link href={n.href} className="hm-need-link">{n.action}</Link>
            : <Link href={n.href} className={`pg-btn${n.primary ? " primary" : ""}`}>{n.action}</Link>}
        </div>
      ))}
    </section>
  );
}

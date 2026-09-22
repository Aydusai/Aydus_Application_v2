import { redirect } from "next/navigation";
import { requireUser, namesByIds, fmtDate, splitOwners, weekStart, weekLabel, toISODate, today } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { AssignTaskButton, MyWork, OnLeaveToday, AssignedTasks, type MyTask, type Bucket, type TaskBuckets, type GoalBuckets } from "./dashboard-client";
import { AddGoalButton, type SpaceGoals } from "../sheets/goals-client";
import { toGoalItem } from "../sheets/goal-item";

/**
 * What's on your plate: the goals across your spaces that name you as owner,
 * and the tasks sitting on your personal Kanban board.
 *
 * Everyone's goals — not just yours — live on Spaces → All Goals.
 * External logins are client/contractor accounts and don't get a Dashboard.
 */
export default async function DashboardPage() {
  const user = await requireUser();
  if (user.userType === "EXTERNAL") redirect("/kanban");

  const isSuper = user.role === "SUPER_ADMIN";
  // Goal.owner is a free-text label holding the same string the pickers offer.
  // Always a string: an account with neither a name nor an email owns nothing,
  // and the exact match below rejects "" anyway.
  const myLabel: string = user.name?.trim() || user.email || "";

  const todayDate = today();

  const [campaigns, people, myBoard, onLeaveToday, upcomingLeave, assignedByMeRows] = await Promise.all([
    // Spaces you can file into, with the goals that name you as owner.
    prisma.campaign.findMany({
      where: isSuper ? {} : { members: { some: { userId: user.id } } },
      orderBy: [{ order: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        members: {
          select: {
            user: { select: { name: true, email: true, userType: true, role: { select: { name: true } } } },
          },
        },
        goals: {
          // A goal can name several owners, stored as "Ann, Ben" — narrow in
          // the database, then match exactly in JS so "Sam" can't pick up
          // "Samantha".
          where: myLabel ? { owner: { contains: myLabel } } : undefined,
          orderBy: { order: "asc" },
          include: {
            updates: { orderBy: { createdAt: "desc" }, take: 1 },
          },
        },
      },
    }),
    // Anyone with a personal board to receive a task. The Super Admin is the
    // portal's own account rather than a member of staff, so it's left out of
    // assignee lists here as it is everywhere else.
    prisma.user.findMany({
      where: { status: "ACTIVE", userType: "EMPLOYEE", role: { name: { not: "SUPER_ADMIN" } } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, email: true },
    }),
    prisma.board.findUnique({
      where: { ownerId: user.id },
      select: {
        tasks: {
          orderBy: [{ status: "asc" }, { order: "asc" }, { createdAt: "asc" }],
          select: {
            id: true, title: true, description: true, status: true, deadline: true, createdById: true,
            // Task stars are still per-person; only goal stars are shared.
            stars: { where: { userId: user.id }, select: { userId: true } },
          },
        },
      },
    }),
    // Who's off today. Approved only — a pending request isn't leave yet — and
    // whole-team, since knowing who to expect isn't private.
    prisma.leaveRequest.findMany({
      where: {
        status: "APPROVED",
        startDate: { lte: todayDate },
        endDate: { gte: todayDate },
      },
      select: { id: true, endDate: true, user: { select: { name: true, email: true } } },
      orderBy: { startDate: "asc" },
    }),
    // Leave that hasn't started yet. Approved only, soonest first — the point is
    // to see who's about to be away, not to read the whole calendar.
    prisma.leaveRequest.findMany({
      where: { status: "APPROVED", startDate: { gt: todayDate } },
      select: {
        id: true, startDate: true, endDate: true,
        user: { select: { name: true, email: true } },
      },
      orderBy: { startDate: "asc" },
      take: 20,
    }),
    // Tasks you put on someone else's personal board. The other direction —
    // tasks on yours raised by someone else — is already in boardTasks.
    prisma.task.findMany({
      where: {
        createdById: user.id,
        board: { type: "DEFAULT", ownerId: { not: user.id } },
      },
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      select: {
        id: true, title: true, description: true, status: true, deadline: true, createdById: true,
        board: { select: { owner: { select: { name: true, email: true } } } },
      },
      take: 200,
    }),
  ]);

  const boardTasks = myBoard?.tasks ?? [];
  const names = await namesByIds([
    ...campaigns.flatMap((c) => c.goals.map((g) => g.createdById)),
    ...boardTasks.map((t) => t.createdById),
  ]);

  // Owner options match the space page: a space's own members, minus the Super
  // Admin, minus external logins unless you're the Super Admin.
  const membersOf = (c: (typeof campaigns)[number]) =>
    c.members
      .filter((m) => m.user.role.name !== "SUPER_ADMIN" && (isSuper || m.user.userType !== "EXTERNAL"))
      .map((m) => m.user.name?.trim() || m.user.email)
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));

  const isMine = (owner: string | null) => splitOwners(owner).includes(myLabel);

  // The same four bands All Goals uses, so the two screens read the same way.
  const thisKey = toISODate(weekStart(todayDate));
  const bandOf = (deadline: Date | null): Bucket => {
    if (!deadline) return "none";
    const key = toISODate(weekStart(deadline));
    return key === thisKey ? "this" : key < thisKey ? "past" : "upcoming";
  };

  const goals: GoalBuckets = { this: [], past: [], upcoming: [], none: [] };
  for (const c of campaigns) {
    const mine = c.goals.filter((g) => isMine(g.owner));
    if (mine.length === 0) continue;
    const split = new Map<Bucket, typeof mine>();
    for (const g of mine) {
      const band = bandOf(g.deadline);
      const list = split.get(band);
      if (list) list.push(g);
      else split.set(band, [g]);
    }
    for (const [band, list] of split) {
      goals[band].push({
        campaignId: c.id,
        name: c.name,
        href: `/sheets?c=${c.id}`,
        people: membersOf(c),
        goals: list.map((g) => toGoalItem(g, names)),
      });
    }
  }

  type TaskRow = { id: string; title: string; description: string | null; status: string; deadline: Date | null; createdById: string | null };
  const toTask = (t: TaskRow, starred: boolean): MyTask => ({
    id: t.id,
    title: t.title,
    description: t.description,
    status: t.status as MyTask["status"],
    deadline: t.deadline ? fmtDate(t.deadline) : null,
    deadlineISO: t.deadline ? toISODate(t.deadline) : null,
    // Only when someone else put it there — "assigned by yourself" is noise.
    assignedBy: t.createdById && t.createdById !== user.id ? names.get(t.createdById) ?? null : null,
    starred,
  });

  const tasks: TaskBuckets = { this: [], past: [], upcoming: [], none: [] };
  for (const t of boardTasks) {
    tasks[bandOf(t.deadline)].push(toTask(t, t.stars.length > 0));
  }

  // Starred means starred *and* yours: tasks on your own board, goals that name
  // you. Both are already loaded above, so nothing extra is fetched.
  const starredTasks = boardTasks.filter((t) => t.stars.length > 0).map((t) => toTask(t, true));

  // Assigned in either direction. "To you" means somebody else put it on your
  // board — a task you raised for yourself isn't an assignment.
  const assignedToMe = boardTasks
    .filter((t) => t.createdById && t.createdById !== user.id)
    .map((t) => toTask(t, t.stars.length > 0));

  const assignedByMe = assignedByMeRows.map((t) => ({
    ...toTask(t, false),
    assignedTo: t.board.owner ? t.board.owner.name?.trim() || t.board.owner.email : null,
  }));

  const starredGoals: SpaceGoals[] = campaigns
    .map((c) => ({
      campaignId: c.id,
      name: c.name,
      href: `/sheets?c=${c.id}`,
      people: membersOf(c),
      goals: c.goals
        .filter((g) => isMine(g.owner) && g.starred)
        .map((g) => toGoalItem(g, names)),
    }))
    .filter((g) => g.goals.length > 0);

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap", marginBottom: 30 }}>
        <h1 style={{ fontSize: "clamp(30px,5vw,42px)", margin: 0 }}>Dashboard.</h1>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <AddGoalButton spaces={campaigns.map((c) => ({ id: c.id, label: c.name, people: membersOf(c) }))} />
          <AssignTaskButton people={people.map((p) => ({ id: p.id, label: p.name?.trim() || p.email }))} />
        </div>
      </div>

      {/* Two columns on a wide screen, stacked once there isn't room for both. */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
          gap: 20,
          alignItems: "start",
        }}
      >
        <div className="card" style={{ padding: "22px 22px 26px" }}>
          <MyWork
            tasks={tasks}
            goals={goals}
            starredTasks={starredTasks}
            starredGoals={starredGoals}
            thisWeekLabel={weekLabel(new Date(`${thisKey}T00:00:00Z`))}
          />
        </div>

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

      {/* Full width below the pair: these tables need the room the two halves
          can't give them. */}
      <div className="card" style={{ padding: "22px 22px 26px", marginTop: 20 }}>
        <AssignedTasks byYou={assignedByMe} toYou={assignedToMe} />
      </div>
    </div>
  );
}

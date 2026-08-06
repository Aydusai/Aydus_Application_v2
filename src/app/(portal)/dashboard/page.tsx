import { redirect } from "next/navigation";
import { requireUser, namesByIds, fmtDate, splitOwners, weekStart, weekLabel, toISODate, today } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { AssignTaskButton, MyWork, type MyTask, type Bucket, type TaskBuckets, type GoalBuckets } from "./dashboard-client";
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

  const [campaigns, people, myBoard, starredTaskRows, starredGoalRows] = await Promise.all([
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
            stars: { where: { userId: user.id }, select: { userId: true } },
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
            stars: { where: { userId: user.id }, select: { userId: true } },
          },
        },
      },
    }),
    // Starred tasks from any board this person can still see — their own, the
    // shared ones they're on, or all of them for the Super Admin.
    prisma.task.findMany({
      where: {
        stars: { some: { userId: user.id } },
        ...(isSuper
          ? {}
          : { board: { OR: [{ ownerId: user.id }, { members: { some: { userId: user.id } } }] } }),
      },
      orderBy: [{ status: "asc" }, { order: "asc" }],
      select: { id: true, title: true, description: true, status: true, deadline: true, createdById: true },
      take: 200,
    }),
    // Starred goals need their own query: the campaigns above only fetch the
    // goals that name you, and you can star one that doesn't.
    prisma.goal.findMany({
      where: {
        stars: { some: { userId: user.id } },
        ...(isSuper ? {} : { campaign: { members: { some: { userId: user.id } } } }),
      },
      orderBy: { order: "asc" },
      include: {
        campaign: { select: { id: true, name: true } },
        updates: { orderBy: { createdAt: "desc" }, take: 1 },
        stars: { where: { userId: user.id }, select: { userId: true } },
      },
      take: 200,
    }),
  ]);

  const boardTasks = myBoard?.tasks ?? [];
  const names = await namesByIds([
    ...campaigns.flatMap((c) => c.goals.map((g) => g.createdById)),
    ...boardTasks.map((t) => t.createdById),
    ...starredTaskRows.map((t) => t.createdById),
    ...starredGoalRows.map((g) => g.createdById),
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
  const thisKey = toISODate(weekStart(today()));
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
    // Only when someone else put it there — "assigned by yourself" is noise.
    assignedBy: t.createdById && t.createdById !== user.id ? names.get(t.createdById) ?? null : null,
    starred,
  });

  const tasks: TaskBuckets = { this: [], past: [], upcoming: [], none: [] };
  for (const t of boardTasks) {
    tasks[bandOf(t.deadline)].push(toTask(t, t.stars.length > 0));
  }

  const starredTasks = starredTaskRows.map((t) => toTask(t, true));
  // Grouped by space, keeping the sidebar order where the space is one you're in.
  const memberOf = new Map(campaigns.map((c) => [c.id, membersOf(c)]));
  const starredBySpace = new Map<string, SpaceGoals>();
  for (const g of starredGoalRows) {
    let group = starredBySpace.get(g.campaign.id);
    if (!group) {
      group = {
        campaignId: g.campaign.id,
        name: g.campaign.name,
        href: `/sheets?c=${g.campaign.id}`,
        people: memberOf.get(g.campaign.id) ?? [],
        goals: [],
      };
      starredBySpace.set(g.campaign.id, group);
    }
    group.goals.push(toGoalItem(g, names));
  }
  const starredGoals: SpaceGoals[] = [...starredBySpace.values()];

  return (
    <div style={{ maxWidth: 900 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap", marginBottom: 10 }}>
        <h1 style={{ fontSize: "clamp(30px,5vw,42px)", margin: 0 }}>Dashboard.</h1>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <AddGoalButton spaces={campaigns.map((c) => ({ id: c.id, label: c.name, people: membersOf(c) }))} />
          <AssignTaskButton people={people.map((p) => ({ id: p.id, label: p.name?.trim() || p.email }))} />
        </div>
      </div>
      <p className="serif muted" style={{ fontSize: 18, margin: "0 0 30px" }}>
        Your tasks and goals
      </p>

      <MyWork
        tasks={tasks}
        goals={goals}
        starredTasks={starredTasks}
        starredGoals={starredGoals}
        thisWeekLabel={weekLabel(new Date(`${thisKey}T00:00:00Z`))}
      />
    </div>
  );
}

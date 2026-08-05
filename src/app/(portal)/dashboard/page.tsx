import { redirect } from "next/navigation";
import { requireUser, namesByIds, fmtDate, splitOwners } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import {
  AddGoalButton,
  AssignTaskButton,
  MyTasks,
  type MyTask,
} from "./dashboard-client";
import { GoalGroups, type SpaceGoals } from "../sheets/goals-client";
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

  const [campaigns, people, myBoard] = await Promise.all([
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
          include: { updates: { orderBy: { createdAt: "desc" }, take: 1 } },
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
          select: { id: true, title: true, description: true, status: true, deadline: true, createdById: true },
        },
      },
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

  const groups: SpaceGoals[] = campaigns
    .map((c) => ({
      campaignId: c.id,
      name: c.name,
      href: `/sheets?c=${c.id}`,
      people: membersOf(c),
      goals: c.goals.filter((g) => isMine(g.owner)).map((g) => toGoalItem(g, names)),
    }))
    .filter((g) => g.goals.length > 0);

  const tasks: MyTask[] = boardTasks.map((t) => ({
    id: t.id,
    title: t.title,
    description: t.description,
    status: t.status as MyTask["status"],
    deadline: t.deadline ? fmtDate(t.deadline) : null,
    // Only when someone else put it there — "assigned by yourself" is noise.
    assignedBy: t.createdById && t.createdById !== user.id ? names.get(t.createdById) ?? null : null,
  }));

  const nothing = groups.length === 0 && tasks.length === 0;

  return (
    <div style={{ maxWidth: 900 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap", marginBottom: 30 }}>
        <h1 style={{ fontSize: "clamp(30px,5vw,42px)", margin: 0 }}>Dashboard.</h1>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <AddGoalButton spaces={campaigns.map((c) => ({ id: c.id, label: c.name, people: membersOf(c) }))} />
          <AssignTaskButton people={people.map((p) => ({ id: p.id, label: p.name?.trim() || p.email }))} />
        </div>
      </div>

      {nothing ? (
        <div className="card" style={{ padding: "44px 26px", textAlign: "center" }}>
          <p className="serif muted" style={{ fontSize: 17, margin: 0, maxWidth: "46ch", marginInline: "auto" }}>
            Nothing assigned to you yet. Goals naming you as owner and tasks on your
            Kanban board will appear here. Every goal across your spaces lives under
            <strong> Spaces → All goals</strong>.
          </p>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 40 }}>
          {tasks.length > 0 && <MyTasks tasks={tasks} />}
          {groups.length > 0 && (
            <div>
              <div className="faint" style={{ fontSize: 11, letterSpacing: ".16em", textTransform: "uppercase", fontWeight: 700, marginBottom: 14 }}>
                My goals
              </div>
              {/* Not reorderable: these are only the goals that name you, and
                  ordering a partial list would shuffle the rest of the space. */}
              <GoalGroups groups={groups} reorderable={false} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

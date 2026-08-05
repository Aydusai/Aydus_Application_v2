import { redirect } from "next/navigation";
import { requireUser } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { AddGoalButton, AssignTaskButton, GoalGroups, type DashboardGroup } from "./dashboard-client";
import type { GoalItem } from "../sheets/goals-client";

/**
 * Every employee's landing page: one roll-up of the goals in every space they
 * belong to (the Super Admin sees every space). The goals are read live rather
 * than copied, so anything added in a space shows up here the moment it's
 * created, and anything raised here shows up in the space.
 * External logins are client/contractor accounts and don't get a Dashboard.
 */
export default async function DashboardPage() {
  const user = await requireUser();
  if (user.userType === "EXTERNAL") redirect("/kanban");

  const isSuper = user.role === "SUPER_ADMIN";

  const [campaigns, people] = await Promise.all([
    // Spaces this person can file work into — and their goals in one go.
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
          orderBy: { order: "asc" },
          include: { updates: { orderBy: { createdAt: "desc" }, take: 1 } },
        },
      },
    }),
    // Anyone with a personal board to receive the task. The Super Admin is the
    // portal's own account rather than a member of staff, so it's left out of
    // assignee lists here as it is everywhere else.
    prisma.user.findMany({
      where: { status: "ACTIVE", userType: "EMPLOYEE", role: { name: { not: "SUPER_ADMIN" } } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, email: true },
    }),
  ]);

  type GoalRow = (typeof campaigns)[number]["goals"][number];
  const toItem = (g: GoalRow): GoalItem => {
    const u = g.updates[0];
    return {
      id: g.id,
      title: g.title,
      description: g.description,
      owner: g.owner,
      format: g.format as GoalItem["format"],
      current: g.current,
      target: g.target,
      deadline: g.deadline ? g.deadline.toISOString() : null,
      lastUpdate: u ? { from: u.fromValue, to: u.toValue, at: u.createdAt.toISOString() } : null,
    };
  };

  // Owner options match the space page: a space's own members, minus the Super
  // Admin, minus external logins unless you're the Super Admin.
  const membersOf = (c: (typeof campaigns)[number]) =>
    c.members
      .filter((m) => m.user.role.name !== "SUPER_ADMIN" && (isSuper || m.user.userType !== "EXTERNAL"))
      .map((m) => m.user.name?.trim() || m.user.email)
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));

  const groups: DashboardGroup[] = [];
  for (const c of campaigns) {
    if (!c.goals.length) continue;
    groups.push({
      campaignId: c.id,
      name: c.name,
      href: `/sheets?c=${c.id}`,
      people: membersOf(c),
      goals: c.goals.map(toItem),
    });
  }

  return (
    <div style={{ maxWidth: 900 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap", marginBottom: 30 }}>
        <h1 style={{ fontSize: "clamp(30px,5vw,42px)", margin: 0 }}>Dashboard.</h1>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <AddGoalButton
            spaces={campaigns.map((c) => ({ id: c.id, label: c.name, people: membersOf(c) }))}
          />
          <AssignTaskButton
            people={people.map((p) => ({ id: p.id, label: p.name?.trim() || p.email }))}
          />
        </div>
      </div>

      {groups.length === 0 ? (
        <div className="card" style={{ padding: "44px 26px", textAlign: "center" }}>
          <p className="serif muted" style={{ fontSize: 17, margin: 0, maxWidth: "44ch", marginInline: "auto" }}>
            No goals yet. <strong>Add Goal</strong> files work into a space, and every
            goal in your spaces shows up here. <strong>Assign Task</strong> puts it on
            someone’s personal Kanban board instead.
          </p>
        </div>
      ) : (
        <GoalGroups groups={groups} />
      )}
    </div>
  );
}

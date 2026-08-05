import { requireUser, namesByIds } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { AddGoalButton, GoalGroups, type SpaceGoals } from "../goals-client";
import { toGoalItem } from "../goal-item";

/**
 * Every goal across every space you belong to, on one screen — the Super Admin
 * sees all spaces, as everywhere else.
 *
 * The lists are complete (not filtered), so reordering is safe here: dragging a
 * goal writes the same order the space itself uses.
 */
export default async function AllGoalsPage() {
  const user = await requireUser();
  const isSuper = user.role === "SUPER_ADMIN";

  const campaigns = await prisma.campaign.findMany({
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
  });

  const raiserNames = await namesByIds(campaigns.flatMap((c) => c.goals.map((g) => g.createdById)));

  const groups: SpaceGoals[] = campaigns
    .filter((c) => c.goals.length > 0)
    .map((c) => ({
      campaignId: c.id,
      name: c.name,
      href: `/sheets?c=${c.id}`,
      // Owner options match the space page: its members, minus the Super Admin,
      // minus external logins unless you're the Super Admin.
      people: c.members
        .filter((m) => m.user.role.name !== "SUPER_ADMIN" && (isSuper || m.user.userType !== "EXTERNAL"))
        .map((m) => m.user.name?.trim() || m.user.email)
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b)),
      goals: c.goals.map((g) => toGoalItem(g, raiserNames)),
    }));

  const total = groups.reduce((n, g) => n + g.goals.length, 0);

  // Every space you can file into — not just the ones that already have goals.
  const spaceOptions = campaigns.map((c) => ({
    id: c.id,
    label: c.name,
    people: c.members
      .filter((m) => m.user.role.name !== "SUPER_ADMIN" && (isSuper || m.user.userType !== "EXTERNAL"))
      .map((m) => m.user.name?.trim() || m.user.email)
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b)),
  }));

  return (
    <div style={{ maxWidth: 900 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap", marginBottom: 10 }}>
        <h1 style={{ fontSize: "clamp(30px,5vw,42px)", margin: 0 }}>All goals.</h1>
        <AddGoalButton spaces={spaceOptions} />
      </div>
      <p className="serif muted" style={{ fontSize: 18, margin: "0 0 30px", maxWidth: "56ch" }}>
        {total > 0
          ? "Every goal in your spaces, grouped by space. Collapse a space with the caret; drag to reorder, or use a goal’s ⋯ menu on a phone."
          : "Every goal in your spaces will appear here."}
      </p>

      {groups.length === 0 ? (
        <div className="card" style={{ padding: "40px 26px", textAlign: "center" }}>
          <p className="serif muted" style={{ fontSize: 17, margin: 0 }}>
            No goals yet. Add one with <strong>+ Add Goal</strong>, or from inside a space.
          </p>
        </div>
      ) : (
        <GoalGroups groups={groups} />
      )}
    </div>
  );
}

import { requireUser, namesByIds } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { spaceHref } from "@/lib/space-url";
import { SpaceGoalsTable, AddGoalButton, type GoalItem } from "../goals-client";
import { toGoalItem } from "../goal-item";

export default async function AllGoalsPage() {
  const user = await requireUser();
  const isSuper = user.role === "SUPER_ADMIN";

  const campaigns = await prisma.campaign.findMany({
    where: isSuper
      ? { kind: "CAMPAIGN" }
      : { kind: "CAMPAIGN", members: { some: { userId: user.id } } },
    orderBy: [{ order: "asc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      slug: true,
      kind: true,
      members: {
        select: {
          user: { select: { name: true, email: true, userType: true, role: { select: { name: true } } } },
        },
      },
      goals: {
        orderBy: { order: "asc" },
        include: {
          updates: { orderBy: { createdAt: "desc" }, take: 1 },
        },
      },
    },
  });

  const raiserNames = await namesByIds(campaigns.flatMap((c) => c.goals.map((g) => g.createdById)));

  const membersOf = (c: (typeof campaigns)[number]) =>
    c.members
      .filter((m) => m.user.role.name !== "SUPER_ADMIN" && (isSuper || m.user.userType !== "EXTERNAL"))
      .map((m) => m.user.name?.trim() || m.user.email)
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));

  const spaces = campaigns.map((c) => ({ id: c.id, label: c.name, people: membersOf(c) }));

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap", marginBottom: 30 }}>
        <h1 style={{ fontSize: "clamp(30px,5vw,42px)", margin: 0 }}>All Goals / Tasks.</h1>
        <AddGoalButton spaces={spaces} />
      </div>

      {campaigns.length === 0 && (
        <p style={{ color: "var(--soft)", fontSize: 14 }}>No campaigns yet.</p>
      )}

      {campaigns.map((c) => {
        const goals: GoalItem[] = c.goals.map((g) => toGoalItem(g, raiserNames));
        const people = membersOf(c);
        return (
          <div key={c.id} style={{ marginBottom: 40 }}>
            <h2 style={{ fontSize: 18, fontWeight: 600, marginBottom: 12 }}>
              <a href={spaceHref(c)} style={{ color: "inherit", textDecoration: "none" }}>
                {c.name}
              </a>
            </h2>
            <SpaceGoalsTable campaignId={c.id} goals={goals} people={people} />
          </div>
        );
      })}
    </div>
  );
}

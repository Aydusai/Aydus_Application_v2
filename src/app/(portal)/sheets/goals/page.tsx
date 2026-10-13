import { requireUser, namesByIds } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { spaceHref } from "@/lib/space-url";
import { SpaceGoalsTable, AddGoalButton, type GoalItem } from "../goals-client";
import { toGoalItem } from "../goal-item";
import { StudioHead } from "../../studio";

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
    <div className="studio-page" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <StudioHead title="All goals" subtitle="Every space's goals in one place." tint="mint">
        <AddGoalButton spaces={spaces} />
      </StudioHead>

      {campaigns.length === 0 && (
        <div className="studio-card" style={{ textAlign: "center", padding: "40px 24px", color: "var(--soft)", fontSize: 15 }}>No spaces yet.</div>
      )}

      {campaigns.map((c) => {
        const goals: GoalItem[] = c.goals.map((g) => toGoalItem(g, raiserNames));
        const people = membersOf(c);
        return (
          <section key={c.id} className="studio-card">
            <h2 className="studio-card-title" style={{ marginBottom: 6 }}>
              <a href={spaceHref(c)} style={{ color: "inherit", textDecoration: "none" }}>
                {c.name}
              </a>
            </h2>
            <SpaceGoalsTable campaignId={c.id} goals={goals} people={people} />
          </section>
        );
      })}
    </div>
  );
}

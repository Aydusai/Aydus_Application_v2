import { requireUser, namesByIds, weekStart, weekLabel, toISODate, today } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { AddGoalButton, type SpaceGoals, type GoalItem } from "../goals-client";
import { toGoalItem } from "../goal-item";
import { WeeklyGoals, type WeekBucket } from "./weekly-client";

/**
 * Every goal across every space you belong to (all spaces for the Super Admin),
 * sorted into the week its deadline falls in.
 *
 * A goal whose deadline has passed sits in the week it was due, which is what
 * puts overdue work under "Past weeks". Goals with no deadline can't belong to
 * a week at all, so they get their own section rather than being dropped.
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
        include: {
          updates: { orderBy: { createdAt: "desc" }, take: 1 },
        },
      },
    },
  });

  const raiserNames = await namesByIds(campaigns.flatMap((c) => c.goals.map((g) => g.createdById)));

  // Owner options match the space page: its members, minus the Super Admin,
  // minus external logins unless you're the Super Admin.
  const membersOf = (c: (typeof campaigns)[number]) =>
    c.members
      .filter((m) => m.user.role.name !== "SUPER_ADMIN" && (isSuper || m.user.userType !== "EXTERNAL"))
      .map((m) => m.user.name?.trim() || m.user.email)
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));

  const spaceOptions = campaigns.map((c) => ({ id: c.id, label: c.name, people: membersOf(c) }));
  // The same list the table's Space column moves goals between.
  const spaceRows = campaigns.map((c) => ({ id: c.id, name: c.name, people: membersOf(c) }));
  const meta = new Map(campaigns.map((c) => [c.id, { name: c.name, people: membersOf(c) }]));

  // week key (the "YYYY-MM-DD" of its Monday) → space id → that space's goals.
  const byWeek = new Map<string, Map<string, GoalItem[]>>();
  const undated = new Map<string, GoalItem[]>();
  // Starred goals cut across the weeks — a star says "watch this", not "this
  // is due then", so they get their own view of everything.
  const starred = new Map<string, GoalItem[]>();

  const push = (into: Map<string, GoalItem[]>, campaignId: string, goal: GoalItem) => {
    const list = into.get(campaignId);
    if (list) list.push(goal);
    else into.set(campaignId, [goal]);
  };

  for (const c of campaigns) {
    for (const g of c.goals) {
      const item = toGoalItem(g, raiserNames);
      if (item.starred) push(starred, c.id, item);
      if (!g.deadline) {
        push(undated, c.id, item);
        continue;
      }
      const key = toISODate(weekStart(g.deadline));
      let week = byWeek.get(key);
      if (!week) {
        week = new Map();
        byWeek.set(key, week);
      }
      push(week, c.id, item);
    }
  }

  // Spaces keep their sidebar order inside every week.
  const toGroups = (bySpace: Map<string, GoalItem[]>): SpaceGoals[] =>
    campaigns
      .filter((c) => bySpace.has(c.id))
      .map((c) => ({
        campaignId: c.id,
        name: meta.get(c.id)!.name,
        href: `/sheets?c=${c.id}`,
        people: meta.get(c.id)!.people,
        goals: bySpace.get(c.id)!,
      }));

  const thisKey = toISODate(weekStart(today()));

  const buckets: WeekBucket[] = [...byWeek.entries()].map(([key, bySpace]) => {
    const groups = toGroups(bySpace);
    return {
      key,
      label: weekLabel(new Date(`${key}T00:00:00Z`)),
      count: groups.reduce((n, g) => n + g.goals.length, 0),
      groups,
    };
  });

  // Keys are ISO dates, so a string comparison is a date comparison. Most recent
  // first looking back, soonest first looking forward — both read outward from now.
  const thisWeek = buckets.find((b) => b.key === thisKey) ?? null;
  const past = buckets.filter((b) => b.key < thisKey).sort((a, b) => b.key.localeCompare(a.key));
  const upcoming = buckets.filter((b) => b.key > thisKey).sort((a, b) => a.key.localeCompare(b.key));

  return (
    <div style={{ maxWidth: 900 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap", marginBottom: 30 }}>
        <h1 style={{ fontSize: "clamp(30px,5vw,42px)", margin: 0 }}>All goals.</h1>
        <AddGoalButton spaces={spaceOptions} />
      </div>

      <WeeklyGoals
        thisWeek={thisWeek}
        thisWeekLabel={weekLabel(new Date(`${thisKey}T00:00:00Z`))}
        past={past}
        upcoming={upcoming}
        undated={toGroups(undated)}
        starred={toGroups(starred)}
        spaces={spaceRows}
      />
    </div>
  );
}

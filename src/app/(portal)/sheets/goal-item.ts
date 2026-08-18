import type { GoalItem } from "./goals-client";

/** The shape every screen needs from a Goal row, plus its latest update. */
type GoalRow = {
  id: string;
  title: string;
  description: string | null;
  owner: string | null;
  format: string;
  commitment: string;
  current: number;
  target: number;
  deadline: Date | null;
  createdById: string | null;
  starred: boolean;
  updates: { fromValue: number; toValue: number; createdAt: Date }[];
};

/**
 * Prisma row → the client's GoalItem. Dates become ISO strings because a Server
 * Component can't hand a Date across to a client component.
 *
 * `names` maps user id → display name; see namesByIds in lib/core.
 */
export function toGoalItem(g: GoalRow, names?: Map<string, string>): GoalItem {
  const u = g.updates[0];
  return {
    createdBy: (g.createdById && names?.get(g.createdById)) || null,
    starred: g.starred,
    id: g.id,
    title: g.title,
    description: g.description,
    owner: g.owner,
    format: g.format as GoalItem["format"],
    commitment: g.commitment as GoalItem["commitment"],
    current: g.current,
    target: g.target,
    deadline: g.deadline ? g.deadline.toISOString() : null,
    lastUpdate: u ? { from: u.fromValue, to: u.toValue, at: u.createdAt.toISOString() } : null,
  };
}

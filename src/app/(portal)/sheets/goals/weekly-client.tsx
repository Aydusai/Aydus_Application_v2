"use client";

import { useState } from "react";
import { GoalGroups, type SpaceGoals } from "../goals-client";
import { Toggle, Empty } from "../../toggle";

/** One week's worth of goals, already grouped by space. */
export type WeekBucket = {
  /** The "YYYY-MM-DD" of the week's Monday. Sorts as a date. */
  key: string;
  /** "3 – 9 August 2026" */
  label: string;
  count: number;
  groups: SpaceGoals[];
};

/**
 * All goals by deadline week: this week, the weeks behind, the weeks ahead, and
 * the ones with no deadline at all.
 *
 * Past and upcoming open into one toggle per week rather than a flat list, so
 * a year of history stays one line until you ask for it. Only weeks that
 * actually hold goals appear — empty weeks aren't worth a row. Goals with no
 * deadline get their own band: they aren't due later, they simply aren't dated.
 */
export function WeeklyGoals({
  thisWeek,
  thisWeekLabel,
  past,
  upcoming,
  undated,
}: {
  thisWeek: WeekBucket | null;
  thisWeekLabel: string;
  past: WeekBucket[];
  upcoming: WeekBucket[];
  undated: SpaceGoals[];
}) {
  const undatedCount = undated.reduce((n, g) => n + g.goals.length, 0);
  const nothing =
    !thisWeek && past.length === 0 && upcoming.length === 0 && undatedCount === 0;

  if (nothing) {
    return (
      <div className="card" style={{ padding: "40px 26px", textAlign: "center" }}>
        <p className="serif muted" style={{ fontSize: 17, margin: 0 }}>
          No goals yet. Add one with <strong>+ Add Goal</strong>, or from inside a space.
        </p>
      </div>
    );
  }

  const sum = (weeks: WeekBucket[]) => weeks.reduce((n, w) => n + w.count, 0);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {/* This week is the one you're working in, so it starts open. */}
      <Toggle title="This week’s goals" note={thisWeekLabel} count={thisWeek?.count ?? 0} defaultOpen>
        {thisWeek ? (
          <GoalGroups groups={thisWeek.groups} />
        ) : (
          <Empty>Nothing is due this week.</Empty>
        )}
      </Toggle>

      <Toggle title="Previous weeks’ goals" count={sum(past)}>
        {past.length === 0 ? <Empty>Nothing was due in an earlier week.</Empty> : <Weeks weeks={past} />}
      </Toggle>

      <Toggle title="Upcoming weeks’ goals" count={sum(upcoming)}>
        {upcoming.length === 0 ? <Empty>Nothing is due in a later week.</Empty> : <Weeks weeks={upcoming} />}
      </Toggle>

      {/* Its own band rather than folded into Upcoming: a goal with no deadline
          isn't due later, it simply isn't dated. */}
      <Toggle title="No deadlines" count={undatedCount}>
        {undatedCount === 0 ? <Empty>Every goal has a deadline.</Empty> : <GoalGroups groups={undated} />}
      </Toggle>

    </div>
  );
}

/** One toggle per week — a year of history stays one line until asked for. */
function Weeks({ weeks }: { weeks: WeekBucket[] }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {weeks.map((w) => (
        <Toggle key={w.key} title={w.label} count={w.count} nested>
          <GoalGroups groups={w.groups} />
        </Toggle>
      ))}
    </div>
  );
}

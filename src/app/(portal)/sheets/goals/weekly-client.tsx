"use client";

import { useState } from "react";
import { GoalGroups, type SpaceGoals } from "../goals-client";

/** One week's worth of goals, already grouped by space. */
export type WeekBucket = {
  /** The "YYYY-MM-DD" of the week's Monday. Sorts as a date. */
  key: string;
  /** "3 – 8 August 2026" */
  label: string;
  count: number;
  groups: SpaceGoals[];
};

/**
 * All goals, by deadline week: this week, the weeks behind, the weeks ahead.
 *
 * Past and upcoming open into one toggle per week rather than a flat list, so
 * a year of history stays one line until you ask for it. Only weeks that
 * actually hold goals appear — empty weeks aren't worth a row. Goals with no
 * deadline sit under Upcoming, since nothing has ruled them out of a week yet.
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

      <Toggle title="Past weeks’ goals" count={sum(past)}>
        {past.length === 0 ? <Empty>Nothing was due in an earlier week.</Empty> : <Weeks weeks={past} />}
      </Toggle>

      {/* Goals with no deadline live here too: they belong to no week, and
          nothing has ruled them out of one still to come. */}
      <Toggle title="Upcoming weeks’ goals" count={sum(upcoming) + undatedCount}>
        {upcoming.length === 0 && undatedCount === 0 ? (
          <Empty>Nothing is due in a later week.</Empty>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {upcoming.map((w) => (
              <Toggle key={w.key} title={w.label} count={w.count} nested>
                <GoalGroups groups={w.groups} />
              </Toggle>
            ))}
            {undatedCount > 0 && (
              <Toggle title="No deadline set" count={undatedCount} nested>
                <GoalGroups groups={undated} />
              </Toggle>
            )}
          </div>
        )}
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

function Toggle({
  title,
  note,
  count,
  nested = false,
  defaultOpen = false,
  children,
}: {
  title: string;
  note?: string;
  count: number;
  nested?: boolean;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div
      style={{
        borderTop: "1px solid var(--line)",
        paddingTop: nested ? 10 : 14,
        marginTop: nested ? 0 : 2,
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        style={{
          display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left",
          background: "none", border: "none", cursor: "pointer", padding: 0,
          fontFamily: "var(--font-sans)",
        }}
      >
        <span style={{ color: "var(--soft)", fontSize: 11, width: 14, flexShrink: 0 }}>{open ? "▾" : "▸"}</span>
        <span
          style={{
            fontSize: nested ? 13 : 14.5,
            fontWeight: nested ? 500 : 700,
            color: nested ? "var(--soft)" : "var(--ink)",
          }}
        >
          {title}
        </span>
        {note && <span className="faint" style={{ fontSize: 12.5 }}>{note}</span>}
        <span className="faint" style={{ fontSize: 12.5, marginLeft: "auto", flexShrink: 0 }}>{count}</span>
      </button>

      {open && <div style={{ padding: nested ? "14px 0 18px 24px" : "18px 0 22px" }}>{children}</div>}
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="faint serif" style={{ fontSize: 15, margin: 0 }}>{children}</p>;
}

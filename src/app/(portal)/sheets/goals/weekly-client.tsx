"use client";

import { useEffect, useState } from "react";
import { GoalList, type SpaceGoals, type SpaceOptionRow } from "../goals-client";
import { Empty } from "../../toggle";

/** One week's worth of goals, already grouped by space. */
export type WeekBucket = {
  /** The "YYYY-MM-DD" of the week's Monday. Sorts as a date. */
  key: string;
  /** "3 – 9 August 2026" */
  label: string;
  count: number;
  groups: SpaceGoals[];
};

type Mode = "starred" | "all" | "weekly";
type WeekKey = "this" | "past" | "upcoming" | "none";

/**
 * Every goal you can see, as an editable table.
 *
 * Three ways in: the shortlist, everything at once, or by deadline. The week
 * bands sit under "Weekly goals" rather than alongside it — they're four
 * answers to one question, and putting all six on a line made the two that
 * aren't about dates hard to find.
 *
 * There are no cards here any more: the table shows more in less space and can
 * be edited in place, which is what the cards couldn't do.
 */
export function WeeklyGoals({
  thisWeek,
  thisWeekLabel,
  past,
  upcoming,
  undated,
  starred,
  spaces,
}: {
  thisWeek: WeekBucket | null;
  thisWeekLabel: string;
  past: WeekBucket[];
  upcoming: WeekBucket[];
  undated: SpaceGoals[];
  starred: SpaceGoals[];
  spaces: SpaceOptionRow[];
}) {
  const [mode, setMode] = useState<Mode>("starred");
  const [adding, setAdding] = useState(false);
  const [week, setWeek] = useState<WeekKey>("this");

  const sum = (weeks: WeekBucket[]) => weeks.reduce((n, w) => n + w.count, 0);
  const count = (groups: SpaceGoals[]) => groups.reduce((n, g) => n + g.goals.length, 0);
  const flat = (weeks: WeekBucket[]) => weeks.flatMap((w) => w.groups);

  const undatedCount = count(undated);
  const starredCount = count(starred);

  // Every goal, once. The same goal can't sit in two bands, so concatenating
  // the bands is the whole list — no de-duplication needed.
  const everything: SpaceGoals[] = [
    ...(thisWeek?.groups ?? []),
    ...flat(past),
    ...flat(upcoming),
    ...undated,
  ];
  const total = count(everything);


  const modes: { key: Mode; label: string; count: number }[] = [
    { key: "starred", label: "★ Starred", count: starredCount },
    { key: "all", label: "All goals", count: total },
    { key: "weekly", label: "Weekly goals", count: total },
  ];
  const weeks: { key: WeekKey; label: string; count: number }[] = [
    { key: "this", label: "This week’s goals", count: thisWeek?.count ?? 0 },
    { key: "past", label: "Previous weeks’ goals", count: sum(past) },
    { key: "upcoming", label: "Upcoming weeks’ goals", count: sum(upcoming) },
    { key: "none", label: "No deadlines", count: undatedCount },
  ];

  const shown =
    mode === "starred" ? starred
    : mode === "all" ? everything
    : week === "this" ? (thisWeek?.groups ?? [])
    : week === "past" ? flat(past)
    : week === "upcoming" ? flat(upcoming)
    : undated;

  const emptyNote =
    mode === "starred" ? "Nothing starred yet. Use a goal’s ⋯ menu to add a star."
    : mode === "all" ? "No goals yet."
    : week === "this" ? "Nothing is due this week."
    : week === "past" ? "Nothing was due in an earlier week."
    : week === "upcoming" ? "Nothing is due in a later week."
    : "Every goal has a deadline.";

  const nothingAtAll = total === 0 && !adding;

  return (
    <div>
      {/* The heading shares this component so "+ Add Goal" can open the blank
          row in the table below it. */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap", marginBottom: 26 }}>
        <h1 style={{ fontSize: "clamp(30px,5vw,42px)", margin: 0 }}>All goals.</h1>
        {spaces.length > 0 && (
          <button
            type="button"
            className="btn"
            style={{ padding: "10px 20px", fontSize: 13.5 }}
            onClick={() => { setMode("all"); setAdding(true); }}
          >
            + Add Goal
          </button>
        )}
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {modes.map((m) => (
          <TabButton key={m.key} label={m.label} count={m.count} active={mode === m.key} onClick={() => setMode(m.key)} />
        ))}
      </div>

      {mode === "weekly" && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10, paddingLeft: 2 }}>
          {weeks.map((w) => (
            <TabButton key={w.key} label={w.label} count={w.count} active={week === w.key} onClick={() => setWeek(w.key)} quiet />
          ))}
        </div>
      )}

      {/* The dates describe one band only, so they show on that one. */}
      <div className="faint" style={{ fontSize: 12.5, minHeight: 18, margin: "12px 0 16px" }}>
        {mode === "weekly" && week === "this" ? thisWeekLabel : ""}
      </div>

      {nothingAtAll ? (
        <div className="card" style={{ padding: "40px 26px", textAlign: "center" }}>
          <p className="serif muted" style={{ fontSize: 17, margin: 0 }}>
            No goals yet. Add one with <strong>+ Add Goal</strong>, or from inside a space.
          </p>
        </div>
      ) : shown.length === 0 && !adding ? (
        <Empty>{emptyNote}</Empty>
      ) : (
        <GoalList
          groups={shown}
          spaces={spaces}
          adding={adding}
          onDoneAdding={() => setAdding(false)}
        />
      )}
    </div>
  );
}

function TabButton({
  label,
  count,
  active,
  onClick,
  quiet = false,
}: {
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
  /** The nested week buttons, drawn lighter so the row above still leads. */
  quiet?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      style={{
        display: "inline-flex", alignItems: "center", gap: 8,
        fontFamily: "var(--font-sans)", fontSize: 12.5, fontWeight: 600,
        padding: "8px 14px", borderRadius: 999, cursor: "pointer", whiteSpace: "nowrap",
        background: active ? (quiet ? "var(--panel)" : "var(--ink)") : "var(--sheet)",
        color: active ? (quiet ? "var(--ink)" : "var(--paper)") : "var(--soft)",
        border: `1px solid ${active ? (quiet ? "var(--soft)" : "var(--ink)") : "var(--line)"}`,
        transition: "background .15s, color .15s, border-color .15s",
      }}
    >
      {label}
      <span
        style={{
          fontSize: 11.5, fontWeight: 700, minWidth: 18, padding: "1px 6px", borderRadius: 999,
          background: active && !quiet ? "rgba(255,255,255,.18)" : "var(--panel)",
          color: active && !quiet ? "var(--paper)" : "var(--faint)",
        }}
      >
        {count}
      </span>
    </button>
  );
}

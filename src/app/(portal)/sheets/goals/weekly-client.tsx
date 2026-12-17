"use client";

import { useEffect, useState } from "react";
import { GoalList, openCount, type SpaceGoals, type SpaceOptionRow } from "../goals-client";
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
 * bands sit under "Weekly goals" rather than alongside it - they're four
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

  // Counted here rather than taken from the bucket's own total: every number on
  // this page means "still to do", and the bucket counts everything.
  const flat = (weeks: WeekBucket[]) => weeks.flatMap((w) => w.groups);
  const sum = (weeks: WeekBucket[]) => openCount(flat(weeks));
  const count = (groups: SpaceGoals[]) => openCount(groups);

  const undatedCount = count(undated);
  const starredCount = count(starred);

  // Every goal, once. The same goal can't sit in two bands, so concatenating
  // the bands is the whole list - no de-duplication needed.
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
    // This week's, since that's the band it opens on - the grand total was
    // the same number as "All goals" beside it, which told you nothing.
    { key: "weekly", label: "Weekly goals", count: count(thisWeek?.groups ?? []) },
  ];
  const weeks: { key: WeekKey; label: string; count: number }[] = [
    { key: "this", label: "This week’s goals", count: count(thisWeek?.groups ?? []) },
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
        <h1 style={{ fontSize: "clamp(30px,5vw,42px)", margin: 0 }}>All goals</h1>
        {spaces.length > 0 && (
          <button
            type="button"
            className="o3-primary"
            onClick={() => { setMode("all"); setAdding(true); }}
          >
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
            Add goal
          </button>
        )}
      </div>

      {/* Left, with the heading above and the table below - the page reads down
          one edge instead of jumping left, centre, left. No rule of its own
          either: the only line is under whichever tab is chosen. */}
      <nav style={{ display: "flex", gap: 26, flexWrap: "wrap" }}>
        {modes.map((m) => (
          <Tab key={m.key} label={m.label} count={m.count} active={mode === m.key} onClick={() => setMode(m.key)} />
        ))}
      </nav>

      {mode === "weekly" && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 14, marginLeft: -12 }}>
          {weeks.map((w) => (
            <Chip key={w.key} label={w.label} count={w.count} active={week === w.key} onClick={() => setWeek(w.key)} />
          ))}
        </div>
      )}

      {/* The dates describe one band only, so they show on that one. */}
      <div className="faint" style={{ fontSize: 12.5, minHeight: 18, margin: "12px 0 14px" }}>
        {mode === "weekly" && week === "this" ? thisWeekLabel : ""}
      </div>

      {nothingAtAll ? (
        <div className="card" style={{ padding: "40px 26px", textAlign: "center" }}>
          <p className="serif muted" style={{ fontSize: 17, margin: 0 }}>
            No goals yet. Add one with <strong>Add goal</strong>, or from inside a space.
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

/** A top-level tab: a label, a quiet count, and a rule under the active one. */
function Tab({
  label,
  count,
  active,
  onClick,
}: {
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      style={{
        display: "inline-flex", alignItems: "center", gap: 7, whiteSpace: "nowrap",
        background: "none", border: 0, cursor: "pointer", padding: "0 0 11px",
        fontFamily: "var(--font-sans)", fontSize: 14.5, fontWeight: active ? 600 : 500,
        color: active ? "var(--ink)" : "var(--soft)",
        borderBottom: `2px solid ${active ? "var(--ink)" : "transparent"}`,
      }}
    >
      {label}
      <span style={{ fontSize: 12, fontWeight: 600, color: "var(--faint)" }}>{count}</span>
    </button>
  );
}

/** The nested week choice: quiet, so the tabs above still lead. */
function Chip({
  label,
  count,
  active,
  onClick,
}: {
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      style={{
        display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap",
        fontFamily: "var(--font-sans)", fontSize: 12.5, fontWeight: active ? 600 : 500,
        padding: "6px 12px", borderRadius: 7, cursor: "pointer",
        background: active ? "var(--panel)" : "transparent",
        color: active ? "var(--ink)" : "var(--soft)",
        border: `1px solid ${active ? "var(--line)" : "transparent"}`,
      }}
    >
      {label}
      <span style={{ fontSize: 11.5, fontWeight: 600, color: "var(--faint)" }}>{count}</span>
    </button>
  );
}

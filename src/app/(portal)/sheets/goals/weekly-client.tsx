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

type TabKey = "starred" | "this" | "past" | "upcoming" | "none";
type Mode = "ALL" | "WEEKLY";

/**
 * Every goal you can see, as an editable table.
 *
 * Two ways in. "All goals" is the whole list at once, starred first — the view
 * for scanning or tidying up. "Weekly goals" narrows to a deadline band, which
 * is the view for working out what's due.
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
  const [mode, setMode] = useState<Mode>("ALL");
  const [tab, setTab] = useState<TabKey>("starred");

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

  if (total === 0) {
    return (
      <div className="card" style={{ padding: "40px 26px", textAlign: "center" }}>
        <p className="serif muted" style={{ fontSize: 17, margin: 0 }}>
          No goals yet. Add one with <strong>+ Add Goal</strong>, or from inside a space.
        </p>
      </div>
    );
  }

  const tabs: { key: TabKey; label: string; count: number }[] = [
    { key: "starred", label: "★ Starred", count: starredCount },
    { key: "this", label: "This week’s goals", count: thisWeek?.count ?? 0 },
    { key: "past", label: "Previous weeks’ goals", count: sum(past) },
    { key: "upcoming", label: "Upcoming weeks’ goals", count: sum(upcoming) },
    { key: "none", label: "No deadlines", count: undatedCount },
  ];

  const weeklyGroups =
    tab === "starred" ? starred
    : tab === "this" ? (thisWeek?.groups ?? [])
    : tab === "past" ? flat(past)
    : tab === "upcoming" ? flat(upcoming)
    : undated;

  return (
    <div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
        <TabButton label="All goals" count={total} active={mode === "ALL"} onClick={() => setMode("ALL")} />
        <TabButton label="Weekly goals" count={total} active={mode === "WEEKLY"} onClick={() => setMode("WEEKLY")} />
      </div>

      {mode === "WEEKLY" && (
        <>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
            {tabs.map((t) => (
              <TabButton key={t.key} label={t.label} count={t.count} active={tab === t.key} onClick={() => setTab(t.key)} small />
            ))}
          </div>
          {/* The dates describe one band only, so they show on that one. */}
          <div className="faint" style={{ fontSize: 12.5, minHeight: 18, marginBottom: 16 }}>
            {tab === "this" ? thisWeekLabel : ""}
          </div>
        </>
      )}

      {mode === "ALL" ? (
        <GoalList groups={everything} spaces={spaces} />
      ) : weeklyGroups.length === 0 ? (
        <Empty>
          {tab === "starred" ? "Nothing starred yet. Use a goal’s ⋯ menu to add a star."
            : tab === "this" ? "Nothing is due this week."
            : tab === "past" ? "Nothing was due in an earlier week."
            : tab === "upcoming" ? "Nothing is due in a later week."
            : "Every goal has a deadline."}
        </Empty>
      ) : (
        <GoalList groups={weeklyGroups} spaces={spaces} />
      )}
    </div>
  );
}

function TabButton({
  label,
  count,
  active,
  onClick,
  small = false,
}: {
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
  small?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      style={{
        display: "inline-flex", alignItems: "center", gap: 8,
        fontFamily: "var(--font-sans)", fontSize: small ? 12.5 : 13.5, fontWeight: 600,
        padding: small ? "8px 14px" : "10px 18px", borderRadius: 999, cursor: "pointer",
        background: active ? "var(--ink)" : "var(--sheet)",
        color: active ? "var(--paper)" : "var(--soft)",
        border: `1px solid ${active ? "var(--ink)" : "var(--line)"}`,
        transition: "background .15s, color .15s, border-color .15s",
      }}
    >
      {label}
      <span
        style={{
          fontSize: 11.5, fontWeight: 700, minWidth: 18, padding: "1px 6px", borderRadius: 999,
          background: active ? "rgba(255,255,255,.18)" : "var(--panel)",
          color: active ? "var(--paper)" : "var(--faint)",
        }}
      >
        {count}
      </span>
    </button>
  );
}

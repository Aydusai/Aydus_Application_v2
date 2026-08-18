"use client";

import { useEffect, useState } from "react";
import { GoalGroups, GoalList, type SpaceGoals } from "../goals-client";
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

type TabKey = "this" | "past" | "upcoming" | "none" | "starred";

/**
 * All goals by deadline week, behind buttons: this week, the weeks behind, the
 * weeks ahead, the ones with no deadline — and the starred ones, which cut
 * across all of it and appear in both their week and here.
 *
 * Buttons rather than four stacked folds — only one of them is ever the answer
 * to "what am I looking at", so showing one at a time keeps the page short.
 * Previous and Upcoming open into one row per week, so a year of history stays
 * one line until you ask for it; only weeks that hold goals appear.
 */
export function WeeklyGoals({
  thisWeek,
  thisWeekLabel,
  past,
  upcoming,
  undated,
  starred,
}: {
  thisWeek: WeekBucket | null;
  thisWeekLabel: string;
  past: WeekBucket[];
  upcoming: WeekBucket[];
  undated: SpaceGoals[];
  starred: SpaceGoals[];
}) {
  // Starred leads and opens first: it's the shortlist people come back to.
  const [tab, setTab] = useState<TabKey>("starred");
  // Cards or a table. Remembered per person, and it's the same goals either
  // way — the tab chooses which, this chooses how they're drawn.
  const [view, setView] = useState<"CARDS" | "LIST">("CARDS");
  useEffect(() => {
    try {
      if (localStorage.getItem(VIEW_KEY) === "LIST") setView("LIST");
    } catch { /* private browsing */ }
  }, []);
  function chooseView(v: "CARDS" | "LIST") {
    setView(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* private browsing */ }
  }

  // In a table the week headings are just noise — every row carries its own
  // deadline, so past and upcoming flatten into one list.
  const flat = (weeks: WeekBucket[]) => weeks.flatMap((w) => w.groups);

  const sum = (weeks: WeekBucket[]) => weeks.reduce((n, w) => n + w.count, 0);
  const undatedCount = undated.reduce((n, g) => n + g.goals.length, 0);
  const starredCount = starred.reduce((n, g) => n + g.goals.length, 0);

  const tabs: { key: TabKey; label: string; count: number }[] = [
    { key: "starred", label: "★ Starred", count: starredCount },
    { key: "this", label: "This week’s goals", count: thisWeek?.count ?? 0 },
    { key: "past", label: "Previous weeks’ goals", count: sum(past) },
    { key: "upcoming", label: "Upcoming weeks’ goals", count: sum(upcoming) },
    { key: "none", label: "No deadlines", count: undatedCount },
  ];

  if (tabs.every((t) => t.count === 0)) {
    return (
      <div className="card" style={{ padding: "40px 26px", textAlign: "center" }}>
        <p className="serif muted" style={{ fontSize: 17, margin: 0 }}>
          No goals yet. Add one with <strong>+ Add Goal</strong>, or from inside a space.
        </p>
      </div>
    );
  }

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 8 }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {tabs.map((t) => (
            <TabButton
              key={t.key}
              label={t.label}
              count={t.count}
              active={tab === t.key}
              onClick={() => setTab(t.key)}
            />
          ))}
        </div>

        <div style={{ display: "inline-flex", border: "1px solid var(--line)", borderRadius: 9, overflow: "hidden", flexShrink: 0 }}>
          <ViewTab label="Cards" active={view === "CARDS"} onClick={() => chooseView("CARDS")} />
          <ViewTab label="List" active={view === "LIST"} onClick={() => chooseView("LIST")} />
        </div>
      </div>

      <div style={{ marginTop: 20 }}>
        {/* Every week view is a dated row with a count, this one included —
            otherwise the current week would be the odd one out. */}
        {view === "LIST" ? (
        <>
          {tab === "this" && <GoalList groups={thisWeek?.groups ?? []} />}
          {tab === "past" && <GoalList groups={flat(past)} />}
          {tab === "upcoming" && <GoalList groups={flat(upcoming)} />}
          {tab === "none" && <GoalList groups={undated} />}
          {tab === "starred" && <GoalList groups={starred} />}
        </>
      ) : (
        <>
          {tab === "this" &&
            (thisWeek ? (
              <Weeks weeks={[thisWeek]} />
            ) : (
              <Weeks
                weeks={[{ key: "empty", label: thisWeekLabel, count: 0, groups: [] }]}
                emptyNote="Nothing is due this week."
              />
            ))}

          {tab === "past" &&
            (past.length === 0 ? <Empty>Nothing was due in an earlier week.</Empty> : <Weeks weeks={past} />)}

          {tab === "upcoming" &&
            (upcoming.length === 0 ? <Empty>Nothing is due in a later week.</Empty> : <Weeks weeks={upcoming} />)}

          {tab === "none" &&
            (undatedCount === 0 ? <Empty>Every goal has a deadline.</Empty> : <GoalGroups groups={undated} />)}

          {tab === "starred" &&
            (starredCount === 0 ? (
              <Empty>Nothing starred yet. Use a goal’s ⋯ menu to add a star.</Empty>
            ) : (
              <GoalGroups groups={starred} />
            ))}
        </>
      )}
      </div>
    </div>
  );
}

function TabButton({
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
        display: "inline-flex", alignItems: "center", gap: 8,
        fontFamily: "var(--font-sans)", fontSize: 13, fontWeight: 600,
        padding: "9px 16px", borderRadius: 999, cursor: "pointer",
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

const VIEW_KEY = "aydus.goals.view";

function ViewTab({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      style={{
        border: "none", cursor: "pointer", fontFamily: "var(--font-sans)", fontSize: 12.5, fontWeight: 600,
        padding: "8px 16px",
        background: active ? "var(--ink)" : "var(--sheet)",
        color: active ? "var(--paper)" : "var(--soft)",
      }}
    >
      {label}
    </button>
  );
}

/** One row per week — a year of history stays one line until asked for. */
function Weeks({ weeks, emptyNote }: { weeks: WeekBucket[]; emptyNote?: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {weeks.map((w) => (
        <Toggle key={w.key} title={w.label} count={w.count} nested defaultOpen={weeks.length === 1}>
          {w.groups.length === 0 ? <Empty>{emptyNote ?? "Nothing here."}</Empty> : <GoalGroups groups={w.groups} />}
        </Toggle>
      ))}
    </div>
  );
}

"use client";

import { useState, useEffect, useLayoutEffect, useRef, useTransition } from "react";
import type { CSSProperties, RefObject } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { DatePicker } from "../timeoff/timeoff-client";
import { Empty } from "../toggle";
import { ConfirmDialog } from "../confirm";
import { Chevron } from "../chevron";
import { Th, td } from "./table-cells";
import {
  createGoalAction,
  updateGoalAction,
  deleteGoalAction,
  setGoalProgressAction,
  reorderGoalsAction,
  toggleGoalStarAction,
  updateGoalRowAction,
  createGoalInlineAction,
} from "@/app/actions";

export type GoalFormat = "NUMBER" | "PERCENT" | "CHECK";

/** How binding a goal is - separate from how it's measured. */
export type GoalCommitment = "COMMITTED" | "NON_NEGOTIABLE";

export const COMMITMENTS: { key: GoalCommitment; label: string }[] = [
  { key: "COMMITTED", label: "Committed" },
  { key: "NON_NEGOTIABLE", label: "Non negotiable" },
];

export type GoalItem = {
  id: string;
  title: string;
  description: string | null;
  owner: string | null;
  format: GoalFormat;
  commitment: GoalCommitment;
  current: number;
  target: number;
  deadline: string | null; // ISO
  lastUpdate: { from: number; to: number; at: string } | null;
  /** Display name of whoever raised it, when the account still exists. */
  createdBy: string | null;
  /** Whether the person looking at it has starred it. Stars are personal. */
  starred: boolean;
};

// ── formatting helpers (client-safe) ──
function compact(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return trim(n / 1_000_000) + "M";
  if (abs >= 1_000) return trim(n / 1_000) + "K";
  return String(Math.round(n * 100) / 100); // keep up to 2 decimals for floats
}
function trim(x: number): string {
  return (Math.round(x * 10) / 10).toString().replace(/\.0$/, "");
}
// Parse "60k", "1.5M", "60000", "40,000", "86.3" → a number (or null if unparseable).
function parseHuman(s: string): number | null {
  const t = s.trim().toLowerCase().replace(/,/g, "");
  if (!t) return null;
  const m = t.match(/^(\d*\.?\d+)\s*([km])?$/);
  if (!m) return null;
  let n = parseFloat(m[1]);
  if (m[2] === "k") n *= 1_000;
  else if (m[2] === "m") n *= 1_000_000;
  return n; // floats allowed
}
function showValue(format: GoalFormat, v: number): string {
  if (format === "CHECK") return v >= 1 ? "Done" : "Open";
  if (format === "PERCENT") return `${v}%`;
  return compact(v);
}
function fraction(g: { format: GoalFormat; current: number; target: number }): number {
  let f: number;
  if (g.format === "CHECK") f = g.current >= 1 ? 1 : 0;
  else if (g.format === "PERCENT") f = g.current / 100;
  else f = g.target > 0 ? g.current / g.target : 0;
  return Math.max(0, Math.min(1, f));
}
function deadlineInfo(iso: string): { label: string; overdue: boolean; soon: boolean } {
  const now = new Date();
  const todayUTC = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const days = Math.round((new Date(iso).getTime() - todayUTC) / 86_400_000);
  if (days < 0) return { label: `${-days}d overdue`, overdue: true, soon: false };
  if (days === 0) return { label: "due today", overdue: false, soon: true };
  if (days === 1) return { label: "due tomorrow", overdue: false, soon: true };
  return { label: `${days}d left`, overdue: false, soon: days <= 3 };
}
function logTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
// The string shown in the editable field (compact for numbers, raw for %).
function editableStr(g: GoalItem): string {
  return g.format === "PERCENT" ? String(g.current) : compact(g.current);
}
const OK = "var(--ok, #2f9e6b)";

/** Nothing started reads as a warning, nearly there as success. */
function pctColour(pct: number): string {
  if (pct <= 0) return "var(--err)";
  if (pct < 80) return "#a8710f";
  return OK;
}

/** Number of unfinished goals - used for the "Goals" tab badge. */
export function activeGoalCount(goals: GoalItem[]): number {
  return goals.filter((g) => fraction(g) < 1).length;
}

/**
 * Unfinished goals across a set of spaces.
 *
 * Every count on the page means "still to do". Including finished ones made a
 * space of four completed goals read as four outstanding, which is the opposite
 * of what the number is for.
 */
export function openCount(groups: SpaceGoals[]): number {
  return groups.reduce((n, g) => n + activeGoalCount(g.goals), 0);
}

/** One space's goals, as shown on a roll-up screen rather than in the space. */
export type SpaceGoals = {
  campaignId: string;
  name: string;
  href: string;
  people: string[];
  goals: GoalItem[];
};

/**
 * Goals from several spaces on one screen, grouped by space.
 *
 * Each group is its own list, so reordering stays inside a space and never
 * disturbs another's order. `reorderable` is off when the groups have been
 * filtered - see GoalsPanel.
 */
export function GoalGroups({ groups, reorderable = true }: { groups: SpaceGoals[]; reorderable?: boolean }) {
  // Collapsed rather than expanded is the state worth tracking: a space is open
  // by default, so an empty set means everything is showing.
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const toggle = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 30 }}>
      {groups.map((g) => {
        const open = !collapsed.has(g.campaignId);
        return (
          <div key={g.campaignId}>
            <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 14 }}>
              <button
                type="button"
                onClick={() => toggle(g.campaignId)}
                aria-expanded={open}
                title={open ? `Collapse ${g.name}` : `Expand ${g.name}`}
                style={{
                  display: "inline-flex", alignItems: "center", justifyContent: "center",
                  background: "none", border: "none", cursor: "pointer", color: "var(--soft)",
                  padding: "2px 3px", width: 18,
                }}
              >
                <Chevron color="var(--soft)" rotate={open ? 0 : -90} />
              </button>
              <Link href={g.href} style={{ textDecoration: "none" }} title={`Open ${g.name}`}>
                <span style={{ fontSize: 11, letterSpacing: ".16em", textTransform: "uppercase", fontWeight: 700, color: "var(--soft)" }}>
                  {g.name} · {g.goals.length}
                </span>
              </Link>
            </div>

            {open && (
              <GoalsPanel
                campaignId={g.campaignId}
                goals={g.goals}
                people={g.people}
                showNew={false}
                reorderable={reorderable}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

/** A space the goals can be moved into, with the people who can own one there. */
export type SpaceOptionRow = { id: string; name: string; people: string[] };

const COLUMNS = ["Goal", "Owner", "Deadline", "Priority", "Progress", ""];
const DEFAULT_WIDTHS = [300, 140, 155, 110, 165, 24];
const MIN_WIDTH = 70;
const WIDTHS_KEY = "aydus.goals.columns.v2";

/**
 * The goals as a table.
 *
 * Cells read as plain text and become controls only when clicked. Rendering
 * every cell as a live input turned twenty rows into a hundred and fifty
 * bordered boxes - the same information, unreadable. Borders now appear where
 * you're working and nowhere else.
 *
 * There's no Space column: rows sit under a space heading that already says it,
 * and moving a goal elsewhere belongs in the "⋯" form where it's deliberate
 * rather than a dropdown you can nudge by accident.
 */
export function GoalList({
  groups,
  spaces,
  adding,
  onDoneAdding,
}: {
  groups: SpaceGoals[];
  spaces: SpaceOptionRow[];
  /** A blank row at the top, opened by "+ Add Goal". */
  adding?: boolean;
  onDoneAdding?: () => void;
}) {
  const { widths, template, startResize, total } = useColumnWidths();

  // Several bands can contribute the same space, so merge before drawing -
  // otherwise a space would appear twice with its goals split between them.
  const bySpace = new Map<string, SpaceGoals>();
  for (const g of groups) {
    const existing = bySpace.get(g.campaignId);
    if (existing) existing.goals = [...existing.goals, ...g.goals];
    else bySpace.set(g.campaignId, { ...g, goals: [...g.goals] });
  }
  const spaceGroups = [...bySpace.values()].filter((g) => g.goals.length > 0);
  if (spaceGroups.length === 0 && !adding) return <Empty>Nothing here.</Empty>;

  return (
    // Narrow screens scroll this table, never the page itself.
    <div style={{ overflowX: "auto" }}>
      {/* The widths live on the wrapper as a custom property so every row picks
          up a resize without each one having to be told about it. */}
      <div style={{ minWidth: total, ["--goal-cols" as string]: template } as React.CSSProperties}>
        <GRow header>
          {COLUMNS.map((label, i) => (
            <span key={label || i} style={{ position: "relative", minWidth: 0 }}>
              <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
              {i < widths.length - 1 && (
                <span
                  onMouseDown={(e) => startResize(i, e.clientX)}
                  title="Drag to resize"
                  style={{ position: "absolute", top: -8, bottom: -8, right: -9, width: 12, cursor: "col-resize", userSelect: "none" }}
                />
              )}
            </span>
          ))}
        </GRow>

        {adding && <DraftRow spaces={spaces} onDone={() => onDoneAdding?.()} />}

        {spaceGroups.map((g) => (
          <SpaceBlock key={g.campaignId} group={g} spaces={spaces} />
        ))}
      </div>
    </div>
  );
}

/**
 * Drag-to-resize columns, remembered per person.
 *
 * Widths become fixed pixels once they're a person's choice - a column that
 * kept re-flowing after being set by hand wouldn't have been set at all.
 */
function useColumnWidths() {
  const [widths, setWidths] = useState<number[]>(DEFAULT_WIDTHS);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(WIDTHS_KEY) || "null");
      if (Array.isArray(saved) && saved.length === DEFAULT_WIDTHS.length && saved.every((n) => typeof n === "number")) {
        setWidths(saved);
      }
    } catch { /* private browsing, or something older stored under this key */ }
  }, []);

  function startResize(index: number, startX: number) {
    const startWidth = widths[index];
    const move = (e: MouseEvent) => {
      const next = [...widths];
      next[index] = Math.max(MIN_WIDTH, Math.round(startWidth + (e.clientX - startX)));
      setWidths(next);
    };
    const up = () => {
      document.removeEventListener("mousemove", move);
      document.removeEventListener("mouseup", up);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      setWidths((w) => {
        try { localStorage.setItem(WIDTHS_KEY, JSON.stringify(w)); } catch { /* private browsing */ }
        return w;
      });
    };
    // Held on the body so the drag survives the pointer leaving the handle.
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    document.addEventListener("mousemove", move);
    document.addEventListener("mouseup", up);
  }

  const GAP = 10;
  return {
    widths,
    template: widths.map((w) => `${w}px`).join(" "),
    total: widths.reduce((a, b) => a + b, 0) + GAP * (widths.length - 1),
    startResize,
  };
}

/**
 * One space's goals, as the same table All Goals uses.
 *
 * Shared rather than reimplemented: two tables of the same thing drift, and
 * anything learned in one place should hold in the other.
 */
// One width per column, in table order - Goal, Owner, Deadline, Priority,
// Progress, menu. Fixed, like every other table in the portal now - no
// per-person drag-to-resize here, since this is the one space you're
// already looking at, not a combined view worth customizing.
const SPACE_GOAL_WIDTHS = [320, 150, 140, 130, 220, 50];

/**
 * A single space's goals - the same fixed-width table pattern as Creators
 * (plain rows, a colgroup, click-to-edit cells) rather than the CSS-grid,
 * resizable-column table All Goals uses. There's also no space-name header
 * above the rows: the page's own title already says which space this is,
 * so repeating it in a collapsible band directly above the table was purely
 * redundant chrome on a page that can only ever show one space.
 */
export function SpaceGoalsTable({
  campaignId,
  goals,
  people,
}: {
  campaignId: string;
  goals: GoalItem[];
  people: string[];
}) {
  const [adding, setAdding] = useState(false);
  const [showDone, setShowDone] = useState(false);

  const live = goals.filter((g) => fraction(g) < 1).sort((a, b) => (a.starred === b.starred ? 0 : a.starred ? -1 : 1));
  const finished = goals.filter((g) => fraction(g) >= 1);

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 18 }}>
        <button className="btn" style={{ padding: "10px 20px", fontSize: 13 }} onClick={() => setAdding(true)}>
          + New goal
        </button>
      </div>

      {goals.length === 0 && !adding ? (
        <div className="card" style={{ padding: "34px 24px", textAlign: "center" }}>
          <p className="serif muted" style={{ fontSize: 18, margin: "0 0 4px" }}>No goals yet.</p>
          <p className="faint" style={{ fontSize: 14, margin: 0 }}>
            Add your first goal with <strong>+ New goal</strong> to start tracking progress.
          </p>
        </div>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table className="space-goals" style={{ borderCollapse: "collapse", width: "100%", minWidth: SPACE_GOAL_WIDTHS.reduce((a, b) => a + b, 0), tableLayout: "fixed" }}>
            <colgroup>
              {SPACE_GOAL_WIDTHS.map((w, i) => <col key={i} style={{ width: w }} />)}
            </colgroup>
            <thead>
              <tr style={{ fontSize: 11, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--soft)" }}>
                <Th>Goal</Th>
                <Th>Owner</Th>
                <Th>Deadline</Th>
                <Th>Priority</Th>
                <Th>Progress</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {adding && <SpaceDraftRow campaignId={campaignId} people={people} onDone={() => setAdding(false)} />}

              {live.map((goal) => (
                <SpaceGoalRow key={goal.id} goal={goal} campaignId={campaignId} people={people} />
              ))}

              {finished.length > 0 && (
                <>
                  <tr className="space-goals-fold">
                    <td colSpan={SPACE_GOAL_WIDTHS.length} style={{ padding: "10px 0", borderTop: live.length > 0 || adding ? "1px solid var(--line)" : undefined }}>
                      <button
                        type="button"
                        onClick={() => setShowDone((v) => !v)}
                        aria-expanded={showDone}
                        style={{ display: "flex", alignItems: "center", gap: 8, background: "none", border: 0, cursor: "pointer", fontFamily: "var(--font-sans)", padding: 0 }}
                      >
                        <Chevron color="var(--faint)" rotate={showDone ? 0 : -90} />
                        <span style={{ fontSize: 13.5, fontWeight: 700, color: "var(--soft)" }}>Completed goals</span>
                        <span className="studio-count">{finished.length}</span>
                      </button>
                    </td>
                  </tr>
                  {showDone && finished.map((goal) => (
                    <SpaceGoalRow key={goal.id} goal={goal} campaignId={campaignId} people={people} />
                  ))}
                </>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function SpaceGoalRow({
  goal,
  campaignId,
  people,
}: {
  goal: GoalItem;
  campaignId: string;
  people: string[];
}) {
  const router = useRouter();
  const [pending, startT] = useTransition();
  const [editing, setEditing] = useState<null | "owner" | "deadline" | "type" | "value">(null);
  const [fullEdit, setFullEdit] = useState(false);
  const [unstarring, setUnstarring] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const menuAnchor = useRef<HTMLSpanElement>(null);
  const menuAt = useAnchored(menuAnchor, menu, { height: 92, align: "right" });
  const [deleting, setDeleting] = useState(false);

  function toggleStar() {
    startT(async () => {
      const res = await toggleGoalStarAction(goal.id);
      if (!res.ok) alert(res.message || "Couldn't change the star.");
      setUnstarring(false);
      router.refresh();
    });
  }

  function remove() {
    startT(async () => {
      const res = await deleteGoalAction(goal.id);
      if (!res.ok) alert(res.message || "Couldn't delete.");
      setDeleting(false);
      router.refresh();
    });
  }

  const f = fraction(goal);
  const pct = Math.round(f * 100);
  const done = f >= 1;
  const di = goal.deadline && !done ? deadlineInfo(goal.deadline) : null;
  const owners = splitOwnerLabels(goal.owner);

  function save(input: Parameters<typeof updateGoalRowAction>[1]) {
    setEditing(null);
    startT(async () => {
      const res = await updateGoalRowAction(goal.id, input);
      if (!res.ok) alert(res.message || "Couldn't save.");
      router.refresh();
    });
  }

  function saveValue(value: number) {
    setEditing(null);
    startT(async () => {
      const res = await setGoalProgressAction(goal.id, value, "");
      if (!res.ok) alert(res.message || "Couldn't update.");
      router.refresh();
    });
  }

  const overdue = !!di?.overdue;

  return (
    <tr className={`data-row${done ? " data-row-done" : overdue ? " data-row-overdue" : ""}`} style={{ borderTop: "1px solid var(--line)" }}>
      <td style={{ ...td, overflow: "hidden" }}>
        <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
          <button
            type="button"
            onClick={() => (goal.starred ? setUnstarring(true) : toggleStar())}
            title={goal.starred ? "Starred - click to remove" : "Add a star"}
            style={{ background: "none", border: 0, cursor: "pointer", padding: 0, flexShrink: 0, fontSize: 14, lineHeight: 1, color: goal.starred ? "#c99a17" : "var(--faint)" }}
          >
            {goal.starred ? "★" : "☆"}
          </button>
          {goal.description && <DescPreview text={goal.description} onOpen={() => setNoteOpen(true)} />}
          <Plain onClick={() => setNoteOpen(true)} title="Click to open">
            {goal.title}
          </Plain>
        </span>
      </td>

      <td style={td}>
        {editing === "owner" ? (
          <OwnerEditor people={people} selected={owners} onDone={(next) => save({ owner: next.join(", ") })} />
        ) : (
          <Plain onClick={() => setEditing("owner")} title={owners.length ? owners.join(", ") : "Click to assign"} muted={owners.length === 0}>
            {ownerLabel(owners)}
          </Plain>
        )}
      </td>

      <td style={td}>
        {editing === "deadline" ? (
          <DatePicker compact value={goal.deadline ? goal.deadline.slice(0, 10) : ""} onChange={(v) => save({ deadline: v })} />
        ) : (
          <Plain onClick={() => setEditing("deadline")} title="Click to set a deadline" muted={!goal.deadline}>
            {goal.deadline ? (
              <>
                {fmtShort(goal.deadline)}
                {di && (
                  <span style={{ marginLeft: 6, fontSize: 11.5, color: di.overdue ? "var(--err)" : di.soon ? "#a8710f" : "var(--faint)" }}>
                    {di.label}
                  </span>
                )}
              </>
            ) : "-"}
          </Plain>
        )}
      </td>

      <td style={td}>
        {editing === "type" ? (
          <select autoFocus value={goal.commitment} onChange={(e) => save({ commitment: e.target.value })} onBlur={() => setEditing(null)} style={cell}>
            {COMMITMENTS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </select>
        ) : (
          <Plain onClick={() => setEditing("type")} title="Click to change">
            {COMMITMENTS.find((c) => c.key === goal.commitment)?.label ?? goal.commitment}
          </Plain>
        )}
      </td>

      <td style={td}>
        <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          {goal.format === "CHECK" ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => saveValue(done ? 0 : 1)}
              title={done ? "Mark as not done" : "Mark done"}
              style={{ ...plainBtn, ...valueCell, color: done ? OK : "var(--soft)", fontWeight: 600 }}
            >
              {done ? "Done" : "Mark done"}
            </button>
          ) : editing === "value" ? (
            <ValueEditor goal={goal} onDone={saveValue} onCancel={() => setEditing(null)} />
          ) : (
            <button type="button" disabled={pending} onClick={() => setEditing("value")} title="Click to update" style={{ ...plainBtn, ...valueCell }}>
              {goal.format === "PERCENT" ? `${compact(goal.current)}%` : `${compact(goal.current)}/${compact(goal.target)}`}
            </button>
          )}
          <span style={{ flex: 1, height: 6, borderRadius: 999, background: "var(--panel)", overflow: "hidden", minWidth: 24 }}>
            <span style={{ display: "block", height: "100%", width: `${pct}%`, background: done ? OK : "var(--ink)", borderRadius: 999 }} />
          </span>
          <span style={{ fontSize: 12, fontWeight: 700, color: pctColour(pct), flexShrink: 0, width: 32, textAlign: "right" }}>
            {pct}%
          </span>
        </span>
      </td>

      <td style={td}>
        <span ref={menuAnchor} style={{ position: "relative" }}>
          <button
            type="button"
            onClick={() => setMenu((m) => !m)}
            title="Goal options"
            style={{ background: "none", border: 0, cursor: "pointer", color: "var(--faint)", fontSize: 15, padding: 0, lineHeight: 1 }}
          >
            ⋯
          </button>
          {menu && menuAt && createPortal(
            <>
              <span onClick={() => setMenu(false)} style={{ position: "fixed", inset: 0, zIndex: 79 }} />
              <span
                style={{
                  ...menuAt, minWidth: 150,
                  background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 10,
                  boxShadow: "0 12px 30px rgba(23,21,15,.14)", animation: "ui-pop-in .18s var(--ease-out)", transformOrigin: "top center", overflow: "hidden", display: "block",
                }}
              >
                <button type="button" onClick={() => { setMenu(false); setFullEdit(true); }} style={menuItem("var(--ink)")}>
                  Edit goal
                </button>
                <button type="button" onClick={() => { setMenu(false); setDeleting(true); }} style={menuItem("var(--err)")}>
                  Delete goal
                </button>
              </span>
            </>,
            document.body
          )}
        </span>

        {fullEdit && (
          <GoalFormModal campaignId={campaignId} goal={goal} people={people} onClose={() => setFullEdit(false)} />
        )}
        {noteOpen && (
          <NoteModal
            initialTitle={goal.title}
            initialText={goal.description ?? ""}
            pending={pending}
            onClose={() => setNoteOpen(false)}
            onSave={(title, description) => { setNoteOpen(false); save({ title, description }); }}
          />
        )}
        {unstarring && (
          <ConfirmDialog
            title="Remove the star?"
            body={<>"{goal.title}" will drop out of the Starred list for everyone.</>}
            confirmLabel="Remove star"
            pending={pending}
            onCancel={() => setUnstarring(false)}
            onConfirm={toggleStar}
          />
        )}
        {deleting && (
          <ConfirmDialog
            title="Delete this goal?"
            body={<>"{goal.title}" and its update history will be removed. This can't be undone.</>}
            confirmLabel="Delete goal"
            pending={pending}
            onCancel={() => setDeleting(false)}
            onConfirm={remove}
          />
        )}
      </td>
    </tr>
  );
}

/** The "+ New goal" blank row - same fields as DraftRow, just as table cells,
 *  and with no Space picker: on a space's own page there's only ever one. */
function SpaceDraftRow({ campaignId, people, onDone }: { campaignId: string; people: string[]; onDone: () => void }) {
  const router = useRouter();
  const [pending, startT] = useTransition();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [owners, setOwners] = useState<string[]>([]);
  const [deadline, setDeadline] = useState("");
  const [commitment, setCommitment] = useState<GoalCommitment>("COMMITTED");
  const [starred, setStarred] = useState(false);
  const [pickingOwners, setPickingOwners] = useState(false);
  const [format, setFormat] = useState<GoalFormat>("CHECK");
  const [target, setTarget] = useState("10");

  function create() {
    startT(async () => {
      const res = await createGoalInlineAction({
        campaignId, title, description, owner: owners.join(", "), deadline, commitment, starred,
        format, target: Number(target) || 1,
      });
      if (!res.ok) { alert(res.message); return; }
      onDone();
      router.refresh();
    });
  }

  return (
    <tr style={{ borderTop: "1px solid var(--line)" }}>
      <td style={{ ...td, verticalAlign: "top" }}>
        <span style={{ display: "flex", gap: 7, minWidth: 0 }}>
          <span style={{ width: 16, flexShrink: 0, display: "flex", justifyContent: "center", paddingTop: 8 }}>
            <button
              type="button"
              onClick={() => setStarred((v) => !v)}
              aria-pressed={starred}
              title={starred ? "Starred" : "Add a star"}
              style={{ background: "none", border: 0, cursor: "pointer", padding: 0, fontSize: 15, lineHeight: 1, height: 16, color: starred ? "#c99a17" : "var(--faint)" }}
            >
              {starred ? "★" : "☆"}
            </button>
          </span>
          <span style={{ display: "flex", flexDirection: "column", gap: 5, minWidth: 0, flex: 1 }}>
            <input
              autoFocus
              value={title}
              disabled={pending}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") create(); if (e.key === "Escape") onDone(); }}
              placeholder="New goal"
              style={cell}
            />
            <input
              value={description}
              disabled={pending}
              onChange={(e) => setDescription(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") create(); if (e.key === "Escape") onDone(); }}
              placeholder="Description (optional)"
              style={cell}
            />
          </span>
        </span>
      </td>

      <td style={{ ...td, verticalAlign: "top" }}>
        {pickingOwners ? (
          <OwnerEditor people={people} selected={owners} onDone={(next) => { setOwners(next); setPickingOwners(false); }} />
        ) : (
          <Plain onClick={() => setPickingOwners(true)} title="Click to assign" muted={owners.length === 0}>
            {owners.length ? owners.join(", ") : "Unassigned"}
          </Plain>
        )}
      </td>

      <td style={{ ...td, verticalAlign: "top" }}>
        <DatePicker compact disabled={pending} value={deadline} onChange={setDeadline} />
      </td>

      <td style={{ ...td, verticalAlign: "top" }}>
        <select value={commitment} disabled={pending} onChange={(e) => setCommitment(e.target.value as GoalCommitment)} style={cell}>
          {COMMITMENTS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
      </td>

      <td style={{ ...td, verticalAlign: "top" }}>
        <span style={{ display: "flex", flexDirection: "column", gap: 5, minWidth: 0 }}>
          <select value={format} disabled={pending} onChange={(e) => setFormat(e.target.value as GoalFormat)} title="How it's measured" style={cell}>
            <option value="CHECK">Done / not done</option>
            <option value="PERCENT">Percentage</option>
            <option value="NUMBER">Number count</option>
          </select>
          {format === "NUMBER" && (
            <input
              value={target}
              disabled={pending}
              onChange={(e) => setTarget(e.target.value)}
              type="number"
              step="any"
              min="1"
              placeholder="Target"
              title="Target"
              style={cell}
            />
          )}
          <button className="btn" style={{ padding: "6px 14px", fontSize: 12 }} disabled={pending || !title.trim()} onClick={create}>
            {pending ? "Adding…" : "Add"}
          </button>
        </span>
      </td>

      <td style={{ ...td, verticalAlign: "top" }}>
        <button
          type="button"
          onClick={onDone}
          title="Discard"
          style={{ background: "none", border: 0, cursor: "pointer", color: "var(--faint)", fontSize: 14, padding: 0, lineHeight: 1 }}
        >
          ✕
        </button>
      </td>
    </tr>
  );
}

/** One space's rows, foldable - a long list is mostly other people's spaces. */
function SpaceBlock({ group, spaces }: { group: SpaceGoals; spaces: SpaceOptionRow[] }) {
  const [open, setOpen] = useState(true);

  // Finished goals fold away below the live ones: they're a record, not work,
  // and a space that's mostly done shouldn't read as a space that's mostly busy.
  const [showDone, setShowDone] = useState(false);

  const live = group.goals.filter((g) => fraction(g) < 1).sort((a, b) => (a.starred === b.starred ? 0 : a.starred ? -1 : 1));
  const finished = group.goals.filter((g) => fraction(g) >= 1);
  const ordered = group.goals;

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title={open ? `Collapse ${group.name}` : `Expand ${group.name}`}
        className="data-head"
      >
        <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 12 }}>
          <Chevron color="var(--ink)" rotate={open ? 0 : -90} />
        </span>
        <span style={{ fontSize: 11.5, letterSpacing: ".16em", textTransform: "uppercase", fontWeight: 800, color: "var(--ink)" }}>
          {group.name}
        </span>
        <span
          title={`${activeGoalCount(ordered)} still to do of ${ordered.length}`}
          style={{ fontSize: 11.5, fontWeight: 700, color: "var(--soft)", background: "var(--sheet)", borderRadius: 999, padding: "1px 8px" }}
        >
          {activeGoalCount(ordered)}
        </span>
      </button>

      {open && (
        <>
          {live.map((goal, i) => (
            <GoalTableRow
              key={goal.id}
              goal={goal}
              space={group}
              spaces={spaces}
              last={i === live.length - 1 && finished.length === 0}
            />
          ))}

          {finished.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => setShowDone((v) => !v)}
                aria-expanded={showDone}
                style={{
                  display: "flex", alignItems: "center", gap: 8, width: "100%", textAlign: "left",
                  background: "none", border: 0, borderBottom: showDone ? "1px solid var(--line)" : "none",
                  padding: "9px 0 9px 2px", cursor: "pointer", fontFamily: "var(--font-sans)",
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 12 }}>
                  <Chevron color="var(--faint)" rotate={showDone ? 0 : -90} />
                </span>
                <span style={{ fontSize: 12.5, color: "var(--faint)" }}>
                  Completed goals
                </span>
                <span style={{ fontSize: 11.5, fontWeight: 700, color: "var(--faint)" }}>{finished.length}</span>
              </button>

              {showDone && finished.map((goal, i) => (
                <GoalTableRow
                  key={goal.id}
                  goal={goal}
                  space={group}
                  spaces={spaces}
                  last={i === finished.length - 1}
                />
              ))}
            </>
          )}
        </>
      )}
    </div>
  );
}

function GoalTableRow({
  goal,
  space,
  spaces,
  last = false,
}: {
  goal: GoalItem;
  space: SpaceGoals;
  spaces: SpaceOptionRow[];
  last?: boolean;
}) {
  const router = useRouter();
  const [pending, startT] = useTransition();
  const [editing, setEditing] = useState<null | "title" | "owner" | "deadline" | "type" | "value">(null);
  const [fullEdit, setFullEdit] = useState(false);
  const [unstarring, setUnstarring] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const menuAnchor = useRef<HTMLSpanElement>(null);
  const menuAt = useAnchored(menuAnchor, menu, { height: 92, align: "right" });
  const [deleting, setDeleting] = useState(false);

  function toggleStar() {
    startT(async () => {
      const res = await toggleGoalStarAction(goal.id);
      if (!res.ok) alert(res.message || "Couldn't change the star.");
      setUnstarring(false);
      router.refresh();
    });
  }

  function remove() {
    startT(async () => {
      const res = await deleteGoalAction(goal.id);
      if (!res.ok) alert(res.message || "Couldn't delete.");
      setDeleting(false);
      router.refresh();
    });
  }

  const f = fraction(goal);
  const pct = Math.round(f * 100);
  const done = f >= 1;
  const di = goal.deadline && !done ? deadlineInfo(goal.deadline) : null;
  const owners = splitOwnerLabels(goal.owner);
  const people = spaces.find((s) => s.id === space.campaignId)?.people ?? space.people;

  function save(input: Parameters<typeof updateGoalRowAction>[1]) {
    setEditing(null);
    startT(async () => {
      const res = await updateGoalRowAction(goal.id, input);
      if (!res.ok) alert(res.message || "Couldn't save.");
      router.refresh();
    });
  }

  function saveValue(value: number) {
    setEditing(null);
    startT(async () => {
      const res = await setGoalProgressAction(goal.id, value, "");
      if (!res.ok) alert(res.message || "Couldn't update.");
      router.refresh();
    });
  }

  const overdue = !!di?.overdue;

  return (
    <GRow row last={last} tone={done ? "done" : overdue ? "overdue" : undefined}>
      {/* Goal */}
      {(
        <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
          <button
            type="button"
            onClick={() => (goal.starred ? setUnstarring(true) : toggleStar())}
            title={goal.starred ? "Starred - click to remove" : "Add a star"}
            style={{ background: "none", border: 0, cursor: "pointer", padding: 0, flexShrink: 0, fontSize: 14, lineHeight: 1, color: goal.starred ? "#c99a17" : "var(--faint)" }}
          >
            {goal.starred ? "★" : "☆"}
          </button>

          {/* A note lives behind an icon rather than in the row: descriptions
              vary from three words to three lines, and inline they made every
              title fight for the same space. */}
          {goal.description && (
            <DescPreview text={goal.description} onOpen={() => setNoteOpen(true)} />
          )}

          <Plain onClick={() => setNoteOpen(true)} title="Click to open">
            {goal.title}
          </Plain>
        </span>
      )}

      {/* Owner */}
      {editing === "owner" ? (
        <OwnerEditor people={people} selected={owners} onDone={(next) => save({ owner: next.join(", ") })} />
      ) : (
        <Plain onClick={() => setEditing("owner")} title={owners.length ? owners.join(", ") : "Click to assign"} muted={owners.length === 0}>
          {ownerLabel(owners)}
        </Plain>
      )}

      {/* Deadline */}
      {editing === "deadline" ? (
        <DatePicker compact value={goal.deadline ? goal.deadline.slice(0, 10) : ""} onChange={(v) => save({ deadline: v })} />
      ) : (
        <Plain onClick={() => setEditing("deadline")} title="Click to set a deadline" muted={!goal.deadline}>
          {goal.deadline ? (
            <>
              {fmtShort(goal.deadline)}
              {di && (
                <span style={{ marginLeft: 6, fontSize: 11.5, color: di.overdue ? "var(--err)" : di.soon ? "#a8710f" : "var(--faint)" }}>
                  {di.label}
                </span>
              )}
            </>
          ) : "-"}
        </Plain>
      )}

      {/* Type */}
      {editing === "type" ? (
        <select
          autoFocus
          value={goal.commitment}
          onChange={(e) => save({ commitment: e.target.value })}
          onBlur={() => setEditing(null)}
          style={cell}
        >
          {COMMITMENTS.map((c) => (
            <option key={c.key} value={c.key}>{c.label}</option>
          ))}
        </select>
      ) : (
        <Plain onClick={() => setEditing("type")} title="Click to change">
          {COMMITMENTS.find((c) => c.key === goal.commitment)?.label ?? goal.commitment}
        </Plain>
      )}

      {/* Progress */}
      <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, paddingTop: 1 }}>
        {goal.format === "CHECK" ? (
          <button
            type="button"
            disabled={pending}
            onClick={() => saveValue(done ? 0 : 1)}
            title={done ? "Mark as not done" : "Mark done"}
            style={{ ...plainBtn, ...valueCell, color: done ? OK : "var(--soft)", fontWeight: 600 }}
          >
            {done ? "Done" : "Mark done"}
          </button>
        ) : editing === "value" ? (
          <ValueEditor goal={goal} onDone={saveValue} onCancel={() => setEditing(null)} />
        ) : (
          <button
            type="button"
            disabled={pending}
            onClick={() => setEditing("value")}
            title="Click to update"
            style={{ ...plainBtn, ...valueCell }}
          >
            {goal.format === "PERCENT" ? `${compact(goal.current)}%` : `${compact(goal.current)}/${compact(goal.target)}`}
          </button>
        )}

        <span style={{ flex: 1, height: 6, borderRadius: 999, background: "var(--panel)", overflow: "hidden", minWidth: 24 }}>
          <span style={{ display: "block", height: "100%", width: `${pct}%`, background: done ? OK : "var(--ink)", borderRadius: 999 }} />
        </span>
        <span style={{ fontSize: 12, fontWeight: 700, color: pctColour(pct), flexShrink: 0, width: 32, textAlign: "right" }}>
          {pct}%
        </span>
      </span>

      <span ref={menuAnchor} style={{ position: "relative" }}>
        <button
          type="button"
          onClick={() => setMenu((m) => !m)}
          title="Goal options"
          style={{ background: "none", border: 0, cursor: "pointer", color: "var(--faint)", fontSize: 15, padding: 0, lineHeight: 1 }}
        >
          ⋯
        </button>
        {menu && menuAt && createPortal(
          <>
            <span onClick={() => setMenu(false)} style={{ position: "fixed", inset: 0, zIndex: 79 }} />
            <span
              style={{
                ...menuAt, minWidth: 150,
                background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 10,
                boxShadow: "0 12px 30px rgba(23,21,15,.14)", animation: "ui-pop-in .18s var(--ease-out)", transformOrigin: "top center", overflow: "hidden", display: "block",
              }}
            >
              <button type="button" onClick={() => { setMenu(false); setFullEdit(true); }} style={menuItem("var(--ink)")}>
                Edit goal
              </button>
              <button type="button" onClick={() => { setMenu(false); setDeleting(true); }} style={menuItem("var(--err)")}>
                Delete goal
              </button>
            </span>
          </>,
          document.body
        )}
      </span>

      {fullEdit && (
        <GoalFormModal campaignId={space.campaignId} goal={goal} people={people} onClose={() => setFullEdit(false)} />
      )}

      {noteOpen && (
        <NoteModal
          initialTitle={goal.title}
          initialText={goal.description ?? ""}
          pending={pending}
          onClose={() => setNoteOpen(false)}
          onSave={(title, description) => { setNoteOpen(false); save({ title, description }); }}
        />
      )}

      {unstarring && (
        <ConfirmDialog
          title="Remove the star?"
          body={<>"{goal.title}" will drop out of the Starred list for everyone.</>}
          confirmLabel="Remove star"
          pending={pending}
          onCancel={() => setUnstarring(false)}
          onConfirm={toggleStar}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title="Delete this goal?"
          body={<>"{goal.title}" and its update history will be removed. This can't be undone.</>}
          confirmLabel="Delete goal"
          pending={pending}
          onCancel={() => setDeleting(false)}
          onConfirm={remove}
        />
      )}
    </GRow>
  );
}

/**
 * The note behind an icon, the way a Kanban card carries one: hover reads it,
 * clicking opens it to edit. Descriptions run from three words to three lines,
 * and inline every title was fighting them for the same space.
 */
function DescPreview({ text, onOpen }: { text: string; onOpen: () => void }) {
  const [show, setShow] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const at = useAnchored(ref, show, { height: 220, prefer: "above" });
  return (
    <span
      ref={ref}
      style={{ position: "relative", display: "inline-flex", alignItems: "center", flexShrink: 0 }}
      onMouseEnter={() => setShow(true)}
      onMouseLeave={() => setShow(false)}
    >
      <button
        type="button"
        onClick={onOpen}
        title="Description"
        aria-label="Description"
        style={{ background: "none", border: 0, cursor: "pointer", padding: 0, display: "inline-flex", color: "var(--soft)" }}
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
          <line x1="4" y1="7" x2="20" y2="7" /><line x1="4" y1="12" x2="16" y2="12" /><line x1="4" y1="17" x2="12" y2="17" />
        </svg>
      </button>
      {show && at && createPortal(
        <span
          style={{
            ...at,
            width: 250, maxWidth: "72vw", background: "var(--sheet)", color: "var(--ink)",
            border: "1px solid var(--line)", borderRadius: 12, padding: "11px 13px",
            fontFamily: "var(--font-serif, Georgia, serif)", fontSize: 14, lineHeight: 1.5,
            whiteSpace: "pre-wrap", wordBreak: "break-word", maxHeight: 220, overflow: "auto",
            boxShadow: "0 14px 34px rgba(23,21,15,.14)", animation: "ui-pop-in .18s var(--ease-out)", transformOrigin: "top center", pointerEvents: "none",
          }}
        >
          {text}
        </span>,
        document.body
      )}
    </span>
  );
}

/** The goal's name and note, full size, as a board's task detail opens it. */
function NoteModal({
  initialTitle,
  initialText,
  pending,
  onClose,
  onSave,
}: {
  initialTitle: string;
  initialText: string;
  pending: boolean;
  onClose: () => void;
  onSave: (title: string, description: string) => void;
}) {
  const [title, setTitle] = useState(initialTitle);
  const [draft, setDraft] = useState(initialText);
  const clean = title.trim();

  return (
    <div onClick={onClose} style={overlay}>
      <div onClick={(e) => e.stopPropagation()} style={modal}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 16 }}>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Goal"
            style={{
              flex: 1, minWidth: 0, fontFamily: "var(--font-serif)", fontSize: 21, fontWeight: 500,
              color: "var(--ink)", background: "transparent", border: 0,
              borderBottom: "1px solid var(--line)", padding: "0 0 6px", outline: "none",
            }}
          />
          <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", fontSize: 15, color: "var(--soft)", flexShrink: 0, marginTop: 4 }} aria-label="Close">✕</button>
        </div>
        <label style={{ display: "block", fontSize: 11, letterSpacing: ".12em", textTransform: "uppercase", fontWeight: 600, color: "var(--soft)", margin: "0 0 8px" }}>
          Description
        </label>
        <textarea
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Add notes, links, or context for this goal…"
          style={{ width: "100%", minHeight: 160, resize: "vertical", fontFamily: "var(--font-serif, Georgia, serif)", fontSize: 15.5, lineHeight: 1.55, color: "var(--ink)", background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 10, padding: "12px 13px", outline: "none" }}
        />
        <div style={{ display: "flex", gap: 10, marginTop: 16, justifyContent: "flex-end" }}>
          <button className="btn btn-ghost" style={{ padding: "10px 16px", fontSize: 13 }} onClick={onClose}>Cancel</button>
          <button
            className="btn"
            style={{ padding: "10px 20px", fontSize: 13 }}
            /* A nameless goal is a row nobody can identify. */
            disabled={pending || !clean}
            onClick={() => onSave(clean, draft)}
          >
            {pending ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** A cell at rest: text, with a click target the size of the cell. */
function Plain({
  onClick,
  title,
  muted = false,
  children,
}: {
  onClick: () => void;
  title: string;
  muted?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      style={{
        ...plainBtn,
        width: "100%", textAlign: "left", minWidth: 0, display: "block",
        overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
        color: muted ? "var(--faint)" : "var(--ink)",
      }}
    >
      {children}
    </button>
  );
}

/** Fixed so every bar starts at the same x, whatever the value reads. */
const valueCell: React.CSSProperties = {
  width: 76, flexShrink: 0, textAlign: "left",
  overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
};

const plainBtn: React.CSSProperties = {
  background: "none", border: 0, padding: "1px 0", cursor: "pointer",
  fontFamily: "var(--font-sans)", fontSize: 14, lineHeight: 1.5, color: "var(--ink)",
};

/** The name and note, opened by clicking the title. */
/** Several owners, ticked from the space's members. */
/**
 * Where a popover should sit, in screen coordinates.
 *
 * The goals table scrolls sideways, and a box that scrolls in one direction
 * clips in both - so anything drawn inside a row was cut off at the table's
 * edge. Popovers are drawn on the body instead and positioned against the cell
 * they belong to, which also lets them flip above it when the window has no
 * room below.
 */
function useAnchored(
  ref: RefObject<HTMLElement | null>,
  open: boolean,
  opts: { height: number; align?: "left" | "right"; prefer?: "below" | "above" }
): CSSProperties | null {
  const { height, align = "left", prefer = "below" } = opts;
  const [at, setAt] = useState<CSSProperties | null>(null);

  useLayoutEffect(() => {
    if (!open) { setAt(null); return; }
    const place = () => {
      const el = ref.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const below = window.innerHeight - r.bottom - 12;
      const above = r.top - 12;
      const up = prefer === "above" ? above >= height || above > below : below < height && above > below;
      const style: CSSProperties = {
        position: "fixed",
        zIndex: 80,
        top: up ? r.top - 6 : r.bottom + 6,
        ...(up ? { transform: "translateY(-100%)" } : null),
        ...(align === "right"
          ? { right: Math.max(8, window.innerWidth - r.right) }
          : { left: Math.max(8, r.left) }),
      };
      setAt(style);
    };
    place();
    // Anything that moves the cell moves the popover with it.
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [ref, open, height, align, prefer]);

  return at;
}

function OwnerEditor({
  people,
  selected,
  onDone,
}: {
  people: string[];
  selected: string[];
  onDone: (next: string[]) => void;
}) {
  const [picked, setPicked] = useState(selected);
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const at = useAnchored(ref, true, { height: Math.min(232, Math.max(56, people.length * 34 + 14)) });

  // Committed on the way out rather than per tick, so choosing three people is
  // one save instead of three.
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || menuRef.current?.contains(t)) return;
      onDone(picked);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onDone(selected); };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [picked, onDone, selected]);

  const toggle = (name: string) =>
    setPicked((p) => (p.includes(name) ? p.filter((n) => n !== name) : [...p, name]));

  const menu = at && (
    <div
      ref={menuRef}
      style={{
        ...at, minWidth: 200,
        background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 10,
        boxShadow: "0 18px 44px rgba(23,21,15,.14)", animation: "ui-pop-in .18s var(--ease-out)", transformOrigin: "top center", padding: 6, maxHeight: 232, overflowY: "auto",
      }}
    >
      {people.length === 0 && (
        <div className="faint" style={{ fontSize: 13, padding: "8px 10px" }}>No members in this space.</div>
      )}
      {people.map((p) => (
        <label key={p} style={{ display: "flex", alignItems: "center", gap: 9, padding: "7px 9px", borderRadius: 7, cursor: "pointer", fontSize: 13.5, whiteSpace: "nowrap" }}>
          <input type="checkbox" checked={picked.includes(p)} onChange={() => toggle(p)} />
          <span>{p}</span>
        </label>
      ))}
    </div>
  );

  return (
    <div ref={ref} style={{ position: "relative", minWidth: 0 }}>
      <span style={{ ...cell, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {picked.length ? picked.join(", ") : "Unassigned"}
      </span>
      {typeof document !== "undefined" && menu ? createPortal(menu, document.body) : null}
    </div>
  );
}

/** The number behind a counted or percentage goal. */
function ValueEditor({
  goal,
  onDone,
  onCancel,
}: {
  goal: GoalItem;
  onDone: (value: number) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(String(goal.current));

  function commit() {
    const parsed = goal.format === "PERCENT"
      ? (draft.trim() === "" ? null : Math.min(100, Math.max(0, Number(draft))))
      : parseHuman(draft);
    if (parsed == null || !Number.isFinite(parsed) || parsed === goal.current) { onCancel(); return; }
    onDone(parsed);
  }

  return (
    <input
      autoFocus
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") onCancel(); }}
      onFocus={(e) => e.target.select()}
      title="Type e.g. 60000, 60k or 1.5M"
      style={{ ...cell, width: 62, textAlign: "right", flexShrink: 0 }}
    />
  );
}

/**
 * The blank row. Filled in place and saved with one button, rather than saving
 * per cell as the existing rows do - there's nothing to save against until the
 * goal exists, and a half-written row shouldn't become a real goal.
 */
function DraftRow({ spaces, onDone }: { spaces: SpaceOptionRow[]; onDone: () => void }) {
  const router = useRouter();
  const [pending, startT] = useTransition();
  // Nothing preselected when there's a choice to make - a goal filed into
  // whichever space sorted first is worse than one that asks. With a single
  // space there's no choice, so it's filled in.
  const [campaignId, setCampaignId] = useState(spaces.length === 1 ? spaces[0].id : "");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [owners, setOwners] = useState<string[]>([]);
  const [deadline, setDeadline] = useState("");
  const [commitment, setCommitment] = useState<GoalCommitment>("COMMITTED");
  const [starred, setStarred] = useState(false);
  const [pickingOwners, setPickingOwners] = useState(false);
  const [format, setFormat] = useState<GoalFormat>("CHECK");
  const [target, setTarget] = useState("10");

  const people = spaces.find((sp) => sp.id === campaignId)?.people ?? [];
  // On a space's own page there's only ever one space, and it's the page you're
  // already looking at - asking which one would be asking a question the screen
  // has already answered. The All Goals table still needs it.
  const askSpace = spaces.length > 1;

  function create() {
    startT(async () => {
      const res = await createGoalInlineAction({
        campaignId, title, description, owner: owners.join(", "), deadline, commitment, starred,
        format, target: Number(target) || 1,
      });
      if (!res.ok) { alert(res.message); return; }
      onDone();
      router.refresh();
    });
  }

  return (
    <GRow row>
      {/* The star sits in its own gutter so the three fields line up as one
          column rather than the middle one being pushed in. */}
      <span style={{ display: "flex", gap: 7, minWidth: 0 }}>
        <span style={{ width: 16, flexShrink: 0, display: "flex", justifyContent: "center", paddingTop: askSpace ? 30 : 8 }}>
          <button
            type="button"
            onClick={() => setStarred((v) => !v)}
            aria-pressed={starred}
            title={starred ? "Starred" : "Add a star"}
            style={{ background: "none", border: 0, cursor: "pointer", padding: 0, fontSize: 15, lineHeight: 1, height: 16, color: starred ? "#c99a17" : "var(--faint)" }}
          >
            {starred ? "★" : "☆"}
          </button>
        </span>

        <span style={{ display: "flex", flexDirection: "column", gap: 5, minWidth: 0, flex: 1 }}>
          {/* The space lives here because the table has no Space column - a new
              goal still has to be told where it goes. */}
          {askSpace && (
            <select
              value={campaignId}
              disabled={pending}
              onChange={(e) => { setCampaignId(e.target.value); setOwners([]); }}
              title="Which space"
              style={{ ...cell, color: campaignId ? "var(--ink)" : "var(--faint)" }}
            >
              <option value="">Select space</option>
              {spaces.map((sp) => (
                <option key={sp.id} value={sp.id}>{sp.name}</option>
              ))}
            </select>
          )}
          <input
            autoFocus
            value={title}
            disabled={pending}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") create(); if (e.key === "Escape") onDone(); }}
            placeholder="New goal"
            style={cell}
          />
          <input
            value={description}
            disabled={pending}
            onChange={(e) => setDescription(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") create(); if (e.key === "Escape") onDone(); }}
            placeholder="Description (optional)"
            style={cell}
          />
        </span>
      </span>

      {pickingOwners ? (
        <OwnerEditor people={people} selected={owners} onDone={(next) => { setOwners(next); setPickingOwners(false); }} />
      ) : (
        <Plain onClick={() => setPickingOwners(true)} title="Click to assign" muted={owners.length === 0}>
          {owners.length ? owners.join(", ") : "Unassigned"}
        </Plain>
      )}

      <DatePicker compact disabled={pending} value={deadline} onChange={setDeadline} />

      <select
        value={commitment}
        disabled={pending}
        onChange={(e) => setCommitment(e.target.value as GoalCommitment)}
        style={cell}
      >
        {COMMITMENTS.map((c) => (
          <option key={c.key} value={c.key}>{c.label}</option>
        ))}
      </select>

      <span style={{ display: "flex", flexDirection: "column", gap: 5, minWidth: 0 }}>
        <select
          value={format}
          disabled={pending}
          onChange={(e) => setFormat(e.target.value as GoalFormat)}
          title="How it's measured"
          style={cell}
        >
          <option value="CHECK">Done / not done</option>
          <option value="PERCENT">Percentage</option>
          <option value="NUMBER">Number count</option>
        </select>
        {format === "NUMBER" && (
          <input
            value={target}
            disabled={pending}
            onChange={(e) => setTarget(e.target.value)}
            type="number"
            step="any"
            min="1"
            placeholder="Target"
            title="Target"
            style={cell}
          />
        )}
        <button className="btn" style={{ padding: "6px 14px", fontSize: 12 }} disabled={pending || !title.trim() || !campaignId} onClick={create}>
          {pending ? "Adding…" : "Add"}
        </button>
      </span>

      <button
        type="button"
        onClick={onDone}
        title="Discard"
        style={{ background: "none", border: 0, cursor: "pointer", color: "var(--faint)", fontSize: 14, padding: 0, lineHeight: 1 }}
      >
        ✕
      </button>
    </GRow>
  );
}

/**
 * "Mathew Varghese, Ann, Ben" → "Mathew +2".
 *
 * A truncated list read as "Mathew Varghese …" - the ellipsis hid whether one
 * more person was on it or five. A first name and a tally says which.
 */
function ownerLabel(owners: string[]): string {
  if (owners.length === 0) return "Unassigned";
  const first = owners[0].trim().split(/\s+/)[0];
  return owners.length === 1 ? first : `${first} +${owners.length - 1}`;
}

/** "Ann, Ben" → ["Ann", "Ben"] - the client-side twin of splitOwners. */
function splitOwnerLabels(label: string | null): string[] {
  return (label || "").split(",").map((x) => x.trim()).filter(Boolean);
}

/** "12 Aug 2026" from the stored ISO date. */
function fmtShort(isoDate: string): string {
  const d = new Date(isoDate);
  return `${d.getUTCDate()} ${MON_SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
const MON_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const cell: React.CSSProperties = {
  width: "100%", fontFamily: "var(--font-sans)", fontSize: 13.5, color: "var(--ink)",
  background: "var(--paper)", border: "1px solid var(--soft)", borderRadius: 7,
  padding: "6px 8px", outline: "none", minWidth: 0,
};

function GRow({
  header = false,
  row = false,
  last = false,
  tone,
  children,
}: {
  header?: boolean;
  row?: boolean;
  /** The last row in a space: the next heading is divider enough. */
  last?: boolean;
  /** Overdue reads warm, finished reads green - visible at a glance, quiet enough to read over. */
  tone?: "overdue" | "done";
  children: React.ReactNode;
}) {
  return (
    <div
      className={row ? `data-row${tone ? ` data-row-${tone}` : ""}` : undefined}
      style={{
        display: "grid",
        gridTemplateColumns: "var(--goal-cols)",
        gap: 10,
        alignItems: header ? "center" : "start",
        padding: header ? "0 0 9px" : "10px 0",
        borderBottom: last ? "none" : "1px solid var(--line)",
        ...(header
          ? { fontSize: 10.5, letterSpacing: ".14em", textTransform: "uppercase" as const, color: "var(--soft)", fontWeight: 700 }
          : {}),
      }}
    >
      {children}
    </div>
  );
}

/**
 * One space's goals: drag-reorderable, editable in place.
 *
 * The Dashboard renders one of these per space, which is why the header and the
 * "+ New goal" button are optional - ordering stays inside a single space, so
 * dragging on the Dashboard never disturbs another space's order.
 */
export function GoalsPanel({
  campaignId,
  goals,
  people,
  showNew = true,
  reorderable = true,
  header,
}: {
  campaignId: string;
  goals: GoalItem[];
  people: string[];
  showNew?: boolean;
  /**
   * Off when `goals` is only part of the space's list. Reordering writes
   * positions for the goals it's given, so reordering a filtered view would
   * shuffle the ones it can't see.
   */
  reorderable?: boolean;
  header?: React.ReactNode;
}) {
  const router = useRouter();
  const [formFor, setFormFor] = useState<GoalItem | "new" | null>(null);
  const [, startReorder] = useTransition();
  const [dragId, setDragId] = useState<string | null>(null);

  // Active (unfinished) goals stay on top in priority order; finished goals sink
  // to a "Completed" list below, most-recently-finished first.
  const active = goals.filter((g) => fraction(g) < 1);
  const completed = goals
    .filter((g) => fraction(g) >= 1)
    .sort((a, b) => (b.lastUpdate ? Date.parse(b.lastUpdate.at) : 0) - (a.lastUpdate ? Date.parse(a.lastUpdate.at) : 0));

  // Optimistic order for drag-reorder; re-synced from the server when the set of
  // active goals changes (after a refresh, add, or completion).
  const activeById = new Map(active.map((g) => [g.id, g]));
  const propsOrder = active.map((g) => g.id);
  const [order, setOrder] = useState<string[]>(propsOrder);
  const propsSig = propsOrder.join(",");
  useEffect(() => { setOrder(propsOrder); }, [propsSig]); // eslint-disable-line react-hooks/exhaustive-deps
  const orderedActive = order.map((id) => activeById.get(id)).filter(Boolean) as GoalItem[];

  function dragOver(overId: string) {
    if (!dragId || dragId === overId) return;
    setOrder((prev) => {
      const from = prev.indexOf(dragId);
      const to = prev.indexOf(overId);
      if (from === -1 || to === -1 || from === to) return prev;
      const next = [...prev];
      next.splice(from, 1);
      next.splice(to, 0, dragId);
      return next;
    });
  }

  function persist(finalOrder: string[]) {
    startReorder(async () => {
      const res = await reorderGoalsAction(campaignId, finalOrder);
      if (!res.ok) alert(res.message || "Couldn't reorder.");
      router.refresh();
    });
  }

  function dragEnd() {
    if (!dragId) return;
    setDragId(null);
    persist(order);
  }

  /**
   * Reordering without dragging. HTML5 drag events never fire on touch, so on a
   * phone this is the only way to reorder - and it's the only route for keyboard
   * users on any device.
   */
  function nudge(id: string, dir: -1 | 1) {
    const from = order.indexOf(id);
    const to = from + dir;
    if (from === -1 || to < 0 || to >= order.length) return;
    const next = [...order];
    next.splice(from, 1);
    next.splice(to, 0, id);
    setOrder(next);
    persist(next);
  }

  return (
    <div>
      {(header || showNew) && (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 14 }}>
          <div style={{ minWidth: 0 }}>{header}</div>
          {showNew && (
            <button className="btn" style={{ padding: "11px 20px", fontSize: 13, flexShrink: 0 }} onClick={() => setFormFor("new")}>+ New goal</button>
          )}
        </div>
      )}

      {goals.length === 0 ? (
        <div className="card" style={{ padding: "34px 24px", textAlign: "center" }}>
          <p className="serif muted" style={{ fontSize: 18, margin: "0 0 4px" }}>No goals yet.</p>
          <p className="faint" style={{ fontSize: 14, margin: 0 }}>Add your first goal with <strong>+ New goal</strong> to start tracking progress.</p>
        </div>
      ) : (
        <>
          {orderedActive.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {orderedActive.map((g, i) => (
                <GoalRow
                  key={g.id}
                  goal={g}
                  index={i}
                  onEdit={() => setFormFor(g)}
                  drag={
                    reorderable
                      ? {
                          dragging: dragId === g.id,
                          onStart: () => setDragId(g.id),
                          onOver: () => dragOver(g.id),
                          onEnd: dragEnd,
                        }
                      : undefined
                  }
                  onMoveUp={reorderable && i > 0 ? () => nudge(g.id, -1) : undefined}
                  onMoveDown={reorderable && i < orderedActive.length - 1 ? () => nudge(g.id, 1) : undefined}
                />
              ))}
            </div>
          )}

          {completed.length > 0 && (
            <div style={{ marginTop: orderedActive.length ? 30 : 0 }}>
              <div className="faint" style={{ fontSize: 11, letterSpacing: ".16em", textTransform: "uppercase", fontWeight: 700, marginBottom: 10 }}>
                Completed · {completed.length}
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {completed.map((g, i) => (
                  <GoalRow key={g.id} goal={g} index={i} onEdit={() => setFormFor(g)} completed />
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {formFor && (
        <GoalFormModal
          campaignId={campaignId}
          goal={formFor === "new" ? null : formFor}
          people={people}
          onClose={() => setFormFor(null)}
        />
      )}
    </div>
  );
}

type DragProps = { dragging: boolean; onStart: () => void; onOver: () => void; onEnd: () => void };

function GoalRow({
  goal,
  index,
  onEdit,
  drag,
  onMoveUp,
  onMoveDown,
  completed = false,
}: {
  goal: GoalItem;
  index: number;
  onEdit: () => void;
  drag?: DragProps;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  completed?: boolean;
}) {
  const router = useRouter();
  const [pending, startT] = useTransition();
  const [menu, setMenu] = useState(false);
  const [draft, setDraft] = useState(editableStr(goal));
  const [focused, setFocused] = useState(false);
  const [fullEdit, setFullEdit] = useState(false);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(false);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [menu]);

  // Keep the field in sync with the saved value when we're not editing it.
  useEffect(() => {
    if (!focused) setDraft(editableStr(goal));
  }, [goal.current, goal.format, focused]); // eslint-disable-line react-hooks/exhaustive-deps

  const f = fraction(goal);
  const pct = Math.round(f * 100);
  const done = f >= 1;
  const di = goal.deadline ? deadlineInfo(goal.deadline) : null;

  function saveValue(value: number) {
    startT(async () => {
      const res = await setGoalProgressAction(goal.id, value, "");
      if (!res.ok) alert(res.message || "Couldn't update.");
      else router.refresh();
    });
  }

  function commitField() {
    setFocused(false);
    const parsed = goal.format === "PERCENT"
      ? (draft.trim() === "" ? null : Math.min(100, Math.max(0, Number(draft))))
      : parseHuman(draft);
    if (parsed == null || !Number.isFinite(parsed) || parsed === goal.current) return; // effect resets the field
    saveValue(parsed);
  }

  function toggleStar() {
    setMenu(false);
    startT(async () => {
      const res = await toggleGoalStarAction(goal.id);
      if (!res.ok) alert(res.message || "Couldn't change the star.");
      else router.refresh();
    });
  }

  function remove() {
    setMenu(false);
    if (!confirm(`Delete the goal "${goal.title}"? Its update history will be removed too.`)) return;
    startT(async () => {
      const res = await deleteGoalAction(goal.id);
      if (!res.ok) alert(res.message || "Couldn't delete.");
      else router.refresh();
    });
  }

  // Draggable to reorder, except while editing the value field or with the menu open.
  const canDrag = !!drag && !focused && !menu;

  return (
    <div
      className="card"
      draggable={canDrag}
      onDragStart={drag ? (e) => { drag.onStart(); e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", goal.id); } catch { /* some browsers */ } } : undefined}
      onDragOver={drag ? (e) => { e.preventDefault(); drag.onOver(); } : undefined}
      onDrop={drag ? (e) => e.preventDefault() : undefined}
      onDragEnd={drag ? drag.onEnd : undefined}
      style={{
        padding: "16px 18px",
        background: completed ? "var(--panel)" : "var(--sheet)",
        opacity: drag?.dragging ? 0.4 : completed ? 0.9 : 1,
        boxShadow: completed ? "none" : "0 1px 2px rgba(23,21,15,.04)",
        cursor: canDrag ? "grab" : "default",
        transition: "opacity .12s ease",
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", gap: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0, paddingTop: 2 }}>
          <div className="faint" style={{ fontSize: 13, fontWeight: 600, width: 22, textAlign: "center", color: completed ? OK : "var(--faint)" }}>
            {completed ? "✓" : String(index + 1).padStart(2, "0")}
          </div>
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
            {goal.starred && <span title="Starred" style={{ color: "var(--kf-C99A17)", fontSize: 14 }}>★</span>}
            <span style={{ fontSize: 17, fontWeight: 600, color: "var(--ink)" }}>{goal.title}</span>
            {goal.owner && <span className="faint" style={{ fontSize: 12.5 }}>{goal.owner}</span>}
            {di && (
              <span style={{ fontSize: 12.5, fontWeight: 600, color: di.overdue ? "var(--err)" : di.soon ? "#a8710f" : "var(--soft)" }}>
                {di.label}
              </span>
            )}
          </div>
          {goal.description && <div className="muted serif" style={{ fontSize: 14.5, marginTop: 3 }}>{goal.description}</div>}

          {/* progress bar + % */}
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 12 }}>
            <div style={{ flex: 1, height: 7, borderRadius: 999, background: "var(--panel)", overflow: "hidden" }}>
              <div style={{ height: "100%", width: `${pct}%`, background: done ? OK : "var(--ink)", borderRadius: 999, transition: "width .25s ease" }} />
            </div>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: done ? OK : "var(--soft)", width: 40, textAlign: "right" }}>{pct}%</span>
          </div>

          {/* provenance + most recent update */}
          {(goal.createdBy || goal.lastUpdate) && (
            <div className="faint" style={{ fontSize: 12, marginTop: 8, display: "flex", gap: 8, flexWrap: "wrap" }}>
              {goal.createdBy && <span>Goal created by {goal.createdBy}</span>}
              {goal.createdBy && goal.lastUpdate && <span aria-hidden>·</span>}
              {goal.lastUpdate && (
                <span>
                  {showValue(goal.format, goal.lastUpdate.from)} → {showValue(goal.format, goal.lastUpdate.to)} · {logTime(goal.lastUpdate.at)}
                </span>
              )}
            </div>
          )}
        </div>

        {/* value (editable) + options */}
        <div style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 8, position: "relative", paddingTop: 2 }}>
          {goal.format === "CHECK" ? (
            <button disabled={pending} onClick={() => saveValue(done ? 0 : 1)} style={miniBtn(done)}>
              {done ? "Reopen" : "Mark done"}
            </button>
          ) : (
            <div style={{ display: "flex", alignItems: "baseline", gap: 4 }}>
              <input
                value={draft}
                disabled={pending}
                onChange={(e) => setDraft(e.target.value)}
                onFocus={(e) => { setFocused(true); setDraft(String(goal.current)); e.target.select(); }}
                onBlur={commitField}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { setFocused(false); e.currentTarget.blur(); } }}
                inputMode={goal.format === "PERCENT" ? "numeric" : "text"}
                style={valueInput(done)}
                title="Click to edit - type e.g. 60000, 60k or 1.5M"
              />
              <span className="faint" style={{ fontSize: 14 }}>
                {goal.format === "PERCENT" ? "%" : `/ ${compact(goal.target)}`}
              </span>
            </div>
          )}

          <button
            onClick={(e) => { e.stopPropagation(); setMenu((v) => !v); }}
            title="Goal options"
            style={{ background: "none", border: "none", cursor: "pointer", color: "var(--faint)", fontSize: 16, padding: "0 2px", alignSelf: "center" }}
          >
            ⋯
          </button>
          {menu && (
            <div onClick={(e) => e.stopPropagation()} style={{ position: "absolute", top: "100%", right: 0, marginTop: 6, background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 10, boxShadow: "0 12px 30px rgba(23,21,15,.12)", zIndex: 20, minWidth: 140, overflow: "hidden" }}>
              <button onClick={toggleStar} style={menuItem("var(--ink)")}>
                {goal.starred ? "Remove star" : "Add star"}
              </button>
              <div style={{ height: 1, background: "var(--line)" }} />
              {onMoveUp && <button onClick={() => { setMenu(false); onMoveUp(); }} style={menuItem("var(--ink)")}>Move up</button>}
              {onMoveDown && <button onClick={() => { setMenu(false); onMoveDown(); }} style={menuItem("var(--ink)")}>Move down</button>}
              {(onMoveUp || onMoveDown) && <div style={{ height: 1, background: "var(--line)" }} />}
              <button onClick={() => { setMenu(false); onEdit(); }} style={menuItem("var(--ink)")}>Edit goal</button>
              <button onClick={remove} style={menuItem("var(--err)")}>Delete goal</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** One option in a picker: a stable id and what the reader sees. */
export type PickerOption = { id: string; label: string };

/** A space, plus the members who can be its goal owners. */
export type SpaceOption = PickerOption & { people: string[] };

/**
 * Add Goal - files a goal into one space, exactly as the space's own "+ New
 * goal" would. The space is picked first because the Owner list is that space's
 * members; picking an owner is optional. Nothing here touches Kanban boards.
 */
export function AddGoalButton({ spaces }: { spaces: SpaceOption[] }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" className="o3-primary" onClick={() => setOpen(true)}>
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
        Add goal
      </button>
      {open && <AddGoalModal spaces={spaces} onClose={() => setOpen(false)} />}
    </>
  );
}

function AddGoalModal({ spaces, onClose }: { spaces: SpaceOption[]; onClose: () => void }) {
  const router = useRouter();
  const [campaignId, setCampaignId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [deadline, setDeadline] = useState("");
  const [owners, setOwners] = useState<string[]>([]);
  const [err, setErr] = useState("");
  const [pending, startT] = useTransition();

  const space = spaces.find((s) => s.id === campaignId) ?? null;

  // Whoever was picked may not belong to the newly chosen space.
  function pickSpace(id: string) {
    setCampaignId(id);
    setOwners([]);
  }

  function submit() {
    setErr("");
    if (!campaignId) { setErr("Choose a space for this goal."); return; }
    startT(async () => {
      const res = await createGoalAction(campaignId, {
        title,
        description,
        // Goal.owner is one free-text label; several people read as a list.
        owner: owners.join(", "),
        format: "CHECK", // a task-shaped goal is done or it isn't
        target: 1,
        deadline,
      });
      if (!res.ok) { setErr(res.message || "Couldn't save the goal."); return; }
      onClose();
      router.refresh();
    });
  }

  return (
    <div onClick={onClose} style={overlay}>
      <div onClick={(e) => e.stopPropagation()} style={modal}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <h3 style={{ fontSize: 19, margin: 0 }}>New goal</h3>
          <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", fontSize: 15, color: "var(--soft)" }} aria-label="Close">✕</button>
        </div>
        {err && (
          <div className="badge-err" style={{ display: "block", padding: "9px 12px", borderRadius: 8, fontSize: 13, marginBottom: 14, textTransform: "none", letterSpacing: 0, fontWeight: 400 }}>
            {err}
          </div>
        )}

        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <Labeled label="Space">
            {spaces.length === 0 ? (
              <div className="faint" style={{ fontSize: 13, padding: "10px 0" }}>
                You don't have access to any spaces.
              </div>
            ) : (
              <select style={fInp} value={campaignId} onChange={(e) => pickSpace(e.target.value)} autoFocus>
                <option value="">- Choose a space -</option>
                {spaces.map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </select>
            )}
          </Labeled>

          <Labeled label="Goal name">
            <input style={fInp} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Draft the Q3 report" />
          </Labeled>

          <Labeled label="Description (optional)">
            <textarea
              style={{ ...fInp, minHeight: 70, resize: "vertical", lineHeight: 1.5 }}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short context"
            />
          </Labeled>

          <Labeled label="Deadline (optional)">
            <DatePicker value={deadline} onChange={setDeadline} />
          </Labeled>

          <Labeled label="Owner (optional)">
            {!space ? (
              <div className="faint" style={{ fontSize: 13, padding: "10px 0" }}>
                Choose a space first - owners are its members.
              </div>
            ) : (
              <MultiPicker
                options={space.people.map((p) => ({ id: p, label: p }))}
                selected={owners}
                onChange={setOwners}
                empty={`${space.label} has no members to assign.`}
                placeholder="Choose people"
              />
            )}
          </Labeled>

          <p className="faint" style={{ fontSize: 12, margin: 0, lineHeight: 1.5 }}>
            This goes into the space only. To put work on someone's Kanban board, use
            <strong> Assign Task</strong>.
          </p>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 22 }}>
          <button className="btn btn-ghost" onClick={onClose} disabled={pending}>Cancel</button>
          <button className="btn" onClick={submit} disabled={pending}>{pending ? "Adding…" : "Add goal"}</button>
        </div>
      </div>
    </div>
  );
}

/**
 * A checkbox list in a dropdown, with a filter box once the list is long enough
 * to scroll. Native <select multiple> requires modifier-click to pick more than
 * one, which people don't discover.
 */
export function MultiPicker({
  options,
  selected,
  onChange,
  placeholder,
  empty,
}: {
  options: PickerOption[];
  selected: string[];
  onChange: (v: string[]) => void;
  placeholder: string;
  empty: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [dropPos, setDropPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const dropRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    // The list is portaled to <body>, outside btnRef - a press inside it is not
    // an outside click, or the list would close before the tick registered.
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || dropRef.current?.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  useEffect(() => { if (!open) setQuery(""); }, [open]);

  function handleOpen() {
    if (open) { setOpen(false); return; }
    const r = btnRef.current?.getBoundingClientRect();
    if (r) setDropPos({ top: r.bottom + 6, left: r.left, width: r.width });
    setOpen(true);
  }

  const toggle = (id: string) =>
    onChange(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);

  const q = query.trim().toLowerCase();
  const shown = q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options;

  const label = selected.length
    ? options.filter((o) => selected.includes(o.id)).map((o) => o.label).join(", ")
    : placeholder;

  if (options.length === 0) {
    return <div className="faint" style={{ fontSize: 13, padding: "10px 0" }}>{empty}</div>;
  }

  return (
    <div style={{ position: "relative" }}>
      <button
        ref={btnRef}
        type="button"
        onClick={handleOpen}
        style={{
          ...fInp,
          textAlign: "left",
          cursor: "pointer",
          color: selected.length ? "var(--ink)" : "var(--faint)",
          display: "flex",
          justifyContent: "space-between",
          gap: 10,
          alignItems: "center",
        }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
        <span style={{ color: "var(--soft)", fontSize: 11 }}>{open ? "▲" : "▼"}</span>
      </button>

      {open && dropPos && createPortal(
        <div
          ref={dropRef}
          style={{
            position: "fixed", zIndex: 1000,
            top: dropPos.top, left: dropPos.left, width: dropPos.width,
            background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 10,
            boxShadow: "0 18px 44px rgba(23,21,15,.14)", animation: "ui-pop-in .18s var(--ease-out)", transformOrigin: "top center", padding: 6,
          }}
        >
          <input autoComplete="off" autoCorrect="off" spellCheck={false} data-1p-ignore data-lpignore="true"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search names…"
            style={{
              width: "100%", fontFamily: "var(--font-sans)", fontSize: 13.5, color: "var(--ink)",
              background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 7,
              padding: "7px 9px", outline: "none", marginBottom: 6, boxSizing: "border-box",
            }}
          />
          <div style={{ maxHeight: 200, overflowY: "auto" }}>
            {shown.length === 0 && (
              <div className="faint" style={{ fontSize: 13, padding: "10px 10px" }}>No one matches &ldquo;{query}&rdquo;.</div>
            )}
            {shown.map((o) => (
              <label
                key={o.id}
                style={{
                  display: "flex", alignItems: "center", gap: 10, padding: "8px 10px",
                  borderRadius: 7, cursor: "pointer", fontSize: 14,
                }}
              >
                <input type="checkbox" checked={selected.includes(o.id)} onChange={() => toggle(o.id)} />
                <span>{o.label}</span>
              </label>
            ))}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

// ── Add / edit goal modal ──
function GoalFormModal({ campaignId, goal, people, onClose }: { campaignId: string; goal: GoalItem | null; people: string[]; onClose: () => void }) {
  const router = useRouter();
  const [pending, startT] = useTransition();
  const [err, setErr] = useState("");
  const [title, setTitle] = useState(goal?.title ?? "");
  const [owner, setOwner] = useState(goal?.owner ?? "");
  const [description, setDescription] = useState(goal?.description ?? "");
  const [format, setFormat] = useState<GoalFormat>(goal?.format ?? "NUMBER");
  const [target, setTarget] = useState(goal ? String(goal.target) : "10");

  const [deadline, setDeadline] = useState(goal?.deadline ? goal.deadline.slice(0, 10) : "");

  function submit() {
    setErr("");
    const input = {
      title,
      owner,
      description,
      format,
      target: format === "NUMBER" ? Number(target) || 1 : format === "PERCENT" ? 100 : 1,
      deadline,
    };
    startT(async () => {
      const res = goal ? await updateGoalAction(goal.id, input) : await createGoalAction(campaignId, input);
      if (!res.ok) { setErr(res.message || "Couldn't save the goal."); return; }
      onClose();
      router.refresh();
    });
  }

  return (
    <div onClick={onClose} style={overlay}>
      <div onClick={(e) => e.stopPropagation()} style={modal}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <h3 style={{ fontSize: 19, margin: 0 }}>{goal ? "Edit goal" : "New goal"}</h3>
          <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", fontSize: 15, color: "var(--soft)" }} aria-label="Close">✕</button>
        </div>
        {err && <div className="badge-err" style={{ display: "block", padding: "9px 12px", borderRadius: 8, fontSize: 13, marginBottom: 14, textTransform: "none", letterSpacing: 0, fontWeight: 400 }}>{err}</div>}

        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <Labeled label="Goal">
            <input style={fInp} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Sales hire" autoFocus />
          </Labeled>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 14 }}>
            <Labeled label="Owner (optional)">
              <select style={fInp} value={owner} onChange={(e) => setOwner(e.target.value)}>
                <option value="">- Unassigned -</option>
                {/* Keep a pre-existing owner selectable even if they're no longer a member. */}
                {owner && !people.includes(owner) && <option value={owner}>{owner}</option>}
                {people.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </Labeled>
            <Labeled label="Deadline (optional)">
              <input style={fInp} type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
            </Labeled>
          </div>

          <Labeled label="Description (optional)">
            <input style={fInp} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Short context" />
          </Labeled>

          <div style={{ display: "grid", gridTemplateColumns: format === "NUMBER" ? "repeat(auto-fit, minmax(150px, 1fr))" : "1fr", gap: 14 }}>
            <Labeled label="Type">
              <select style={fInp} value={format} onChange={(e) => setFormat(e.target.value as GoalFormat)}>
                <option value="NUMBER">Number / count</option>
                <option value="PERCENT">Percentage</option>
                <option value="CHECK">Done / not done</option>
              </select>
            </Labeled>
            {format === "NUMBER" && (
              <Labeled label="Target">
                <input style={fInp} type="number" step="any" min={0} value={target} onChange={(e) => setTarget(e.target.value)} placeholder="e.g. 10000000" />
              </Labeled>
            )}
          </div>
          {format === "PERCENT" && <p className="faint" style={{ fontSize: 12, margin: "-4px 0 0" }}>Tracks 0-100%.</p>}
          {format === "CHECK" && <p className="faint" style={{ fontSize: 12, margin: "-4px 0 0" }}>A simple done / not-done milestone.</p>}
        </div>

        <div style={{ display: "flex", gap: 10, marginTop: 22, justifyContent: "flex-end" }}>
          <button className="btn btn-ghost" style={{ padding: "10px 16px", fontSize: 13 }} onClick={onClose}>Cancel</button>
          <button className="btn" style={{ padding: "10px 20px", fontSize: 13 }} disabled={pending} onClick={submit}>
            {pending ? "Saving…" : goal ? "Save changes" : "Add goal"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label style={{ display: "block", fontSize: 11, letterSpacing: ".12em", textTransform: "uppercase", fontWeight: 600, color: "var(--soft)", margin: "0 0 7px" }}>{label}</label>
      {children}
    </div>
  );
}

function valueInput(done: boolean): React.CSSProperties {
  return {
    width: 92, textAlign: "right",
    fontFamily: "var(--font-serif, Georgia, serif)", fontSize: 24, lineHeight: 1.1,
    color: done ? OK : "var(--ink)",
    background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 8, padding: "4px 8px", outline: "none",
  };
}
function miniBtn(active: boolean): React.CSSProperties {
  return {
    border: `1px solid ${active ? OK : "var(--line)"}`,
    background: active ? "rgba(47,158,107,.08)" : "var(--sheet)",
    color: active ? OK : "var(--soft)",
    borderRadius: 8, padding: "6px 10px", fontSize: 12, fontWeight: 600, cursor: "pointer",
    fontFamily: "var(--font-sans)", whiteSpace: "nowrap", flexShrink: 0,
  };
}
function menuItem(color: string): React.CSSProperties {
  return { display: "block", width: "100%", textAlign: "left", background: "none", border: "none", cursor: "pointer", padding: "10px 14px", fontFamily: "var(--font-sans)", fontSize: 13.5, color };
}

const overlay: React.CSSProperties = {
  position: "fixed", inset: 0, background: "var(--kb-17150F-a04)", animation: "ui-scrim-in .2s ease", zIndex: 60,
  display: "flex", alignItems: "center", justifyContent: "center", padding: 24,
};
const modal: React.CSSProperties = {
  animation: "ui-sheet-in .3s var(--ease-out)",
  background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 16,
  padding: "24px 24px", width: "100%", maxWidth: 520, maxHeight: "88vh", overflowY: "auto",
};
const fInp: React.CSSProperties = {
  width: "100%", fontFamily: "var(--font-sans)", fontSize: 14.5, color: "var(--ink)",
  background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 8, padding: "10px 12px", outline: "none",
};

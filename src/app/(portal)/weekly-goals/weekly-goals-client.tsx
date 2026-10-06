"use client";

import { useState, useEffect, useRef, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  addWeeklyGoalAction, deleteTaskAction, moveTaskAction, setTaskDescriptionAction,
  setTaskDeadlineAction, renameTaskAction, reorderTasksAction, setTaskProbabilityAction,
  saveWeeklyGoalNoteAction,
} from "@/app/actions";
import { ConfirmDialog } from "../confirm";
import { DatePicker } from "../timeoff/timeoff-client";
import { PillSelect } from "../pill";
import type { BoardTask, TaskStatus } from "../kanban/kanban-client";
import { BoardModeSwitch } from "../board-mode-switch";

// ── Week helpers (weeks run Monday to Saturday) ──────────────────────────────

function toWeekMonday(isoDate: string): string {
  const d = new Date(isoDate + "T00:00:00Z");
  const dow = d.getUTCDay();
  d.setUTCDate(d.getUTCDate() + (dow === 0 ? -6 : 1 - dow));
  return d.toISOString().slice(0, 10);
}

function addDays(isoDate: string, n: number): string {
  const d = new Date(isoDate + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function weekLabel(mondayISO: string): string {
  const mon = new Date(mondayISO + "T00:00:00Z");
  const sat = new Date(addDays(mondayISO, 5) + "T00:00:00Z");
  const d1 = mon.getUTCDate(), m1 = MONTHS[mon.getUTCMonth()], y1 = mon.getUTCFullYear();
  const d2 = sat.getUTCDate(), m2 = MONTHS[sat.getUTCMonth()], y2 = sat.getUTCFullYear();
  if (y1 !== y2) return `${d1} ${m1} ${y1} – ${d2} ${m2} ${y2}`;
  if (m1 !== m2) return `${d1} ${m1} – ${d2} ${m2} ${y1}`;
  return `${d1} – ${d2} ${m1} ${y1}`;
}

function fmtDeadlineLabel(isoDate: string): string {
  const d = new Date(isoDate + "T00:00:00Z");
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

const WG_STATUS_OPTIONS = [
  { value: "NOT_STARTED", label: "Not done", tone: "red" as const },
  { value: "IN_PROGRESS", label: "In progress", tone: "amber" as const },
  { value: "COMPLETE", label: "Done", tone: "green" as const },
];

/** Probability is 0 or 1. */
const clampProb = (v: number) => (Number.isFinite(v) && v >= 0.5 ? 1 : 0);

// The task column takes whatever the fixed ones leave - the title is what matters.
type ColKey = "task" | "deadline" | "status" | "prob" | "actions";
const COLUMNS: { key: ColKey; label: string; width?: number; hideable?: boolean }[] = [
  { key: "task", label: "Task" },
  { key: "deadline", label: "Deadline", width: 130, hideable: true },
  { key: "status", label: "Status", width: 130, hideable: true },
  { key: "prob", label: "Probability", width: 120, hideable: true },
  { key: "actions", label: "", width: 36 },
];
const HIDDEN_KEY = "aydus.weeklyGoals.hiddenColumns";
const WIDTHS_KEY = "aydus.weeklyGoals.columnWidths";

// ── Page ──────────────────────────────────────────────────────────────────────

export type Person = { key: string; label: string };
export type PersonNote = { personId: string; personName: string; content: string; updatedAt: string | null; updatedBy: string | null };

export function WeeklyGoalsPage({
  people, selectedKey, boardId, tasks, note, canPick, title = "Board", tasksHref = null,
}: {
  people: Person[];
  selectedKey: string | null;
  boardId: string | null;
  tasks: BoardTask[];
  note?: PersonNote;
  /** Team Weekly Goals access: choose whose goals to see. */
  canPick: boolean;
  /** "Board" for your own, "Akshara's Board" for someone else's. */
  title?: string;
  /** The same person's Tasks, for the Weekly goals | Tasks switch. Null hides it. */
  tasksHref?: string | null;
}) {
  const selected = people.find((p) => p.key === selectedKey) ?? null;
  return (
    <div className="full-bleed">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, flexWrap: "wrap", marginBottom: 22 }}>
        <h1 style={{ fontSize: "clamp(28px,4.5vw,40px)", margin: 0 }}>{title}</h1>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          {canPick && <PersonPicker people={people} selected={selected} />}
          {tasksHref && <BoardModeSwitch mode="goals" goalsHref="#" tasksHref={tasksHref} />}
        </div>
      </div>
      {boardId && selected ? (
        <WeeklyGoalsTable key={boardId} boardId={boardId} tasks={tasks} note={note} canEdit />
      ) : (
        <div className="card" style={{ padding: "48px 26px", textAlign: "center" }}>
          <p className="serif muted" style={{ fontSize: 17, margin: 0 }}>Pick a person to see and set their weekly goals.</p>
        </div>
      )}
    </div>
  );
}

function PersonPicker({ people, selected }: { people: Person[]; selected: Person | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = q ? people.filter((p) => p.label.toLowerCase().includes(q)) : people;

  return (
    <div style={{ position: "relative" }}>
      <button
        type="button"
        onClick={() => { setOpen((v) => !v); setQuery(""); }}
        style={{ display: "inline-flex", alignItems: "center", gap: 10, minWidth: 220, justifyContent: "space-between", fontFamily: "var(--font-sans)", fontSize: 14, fontWeight: 600, padding: "10px 16px", borderRadius: 10, cursor: "pointer", background: "var(--sheet)", color: selected ? "var(--ink)" : "var(--soft)", border: "1.5px solid var(--line)" }}
      >
        {selected?.label ?? "Choose a person"}
        <Chevron up={open} />
      </button>
      {open && (
        <>
          <div onClick={() => setOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 49 }} />
          <div style={{ position: "absolute", top: "calc(100% + 6px)", right: 0, zIndex: 50, width: 280, background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 12, boxShadow: "0 14px 34px rgba(23,21,15,.14)", padding: 6 }}>
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search people…"
              onKeyDown={(e) => {
                if (e.key === "Enter" && shown[0]) { setOpen(false); router.push(`/weekly-goals?p=${encodeURIComponent(shown[0].key)}`); }
                if (e.key === "Escape") setOpen(false);
              }}
              style={{ width: "100%", boxSizing: "border-box", fontFamily: "var(--font-sans)", fontSize: 13.5, padding: "8px 10px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--paper)", outline: "none", marginBottom: 4 }}
            />
            <div style={{ maxHeight: 300, overflowY: "auto" }}>
              {shown.length === 0 && <div className="faint" style={{ fontSize: 13, padding: "10px 10px" }}>No one matches.</div>}
              {shown.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => { setOpen(false); router.push(`/weekly-goals?p=${encodeURIComponent(p.key)}`); }}
                  className="sidebar-search-hit"
                  style={{ display: "block", width: "100%", textAlign: "left", background: p.key === selected?.key ? "var(--panel)" : "none", border: "none", cursor: "pointer", padding: "8px 10px", borderRadius: 7, fontFamily: "var(--font-sans)", fontSize: 13.5, color: "var(--ink)", fontWeight: p.key === selected?.key ? 600 : 400 }}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Chevron({ up }: { up: boolean }) {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
      {up ? <path d="M18 15l-6-6-6 6" /> : <path d="M6 9l6 6 6-6" />}
    </svg>
  );
}

function CheckBox({ checked }: { checked: boolean }) {
  return (
    <span style={{ width: 16, height: 16, borderRadius: 4, border: "1.5px solid var(--line)", background: checked ? "var(--ink)" : "transparent", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
      {checked && <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="var(--paper)" strokeWidth="2" strokeLinecap="round"><path d="M2 6l3 3 5-5" /></svg>}
    </span>
  );
}

// ── Table for one person ─────────────────────────────────────────────────────

function WeeklyGoalsTable({
  boardId, tasks: incoming, note, canEdit,
}: {
  boardId: string;
  tasks: BoardTask[];
  note?: PersonNote;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [, startT] = useTransition();
  const [tasks, setTasks] = useState<BoardTask[]>(incoming);
  const sig = incoming.map((t) => `${t.id}:${t.status}:${t.title}:${t.probability}:${t.weekOf}:${t.campaignId}:${t.description}:${t.deadlineISO}`).join("|");
  useEffect(() => { setTasks(incoming); }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps

  // Weeks created from the dropdown that have no goals yet.
  const [extraWeeks, setExtraWeeks] = useState<string[]>([]);
  const [selectedWeeks, setSelectedWeeks] = useState<Set<string> | null>(null); // null = all
  const [weekDropOpen, setWeekDropOpen] = useState(false);
  const [creatingWeek, setCreatingWeek] = useState(false);
  const [addingWeek, setAddingWeek] = useState<string | null>(null);
  // Weeks folded shut with the arrow beside their heading. All open by default.
  // Which weeks are open. Null until someone touches an arrow: then only the
  // latest week is open, older ones folded.
  const [opened, setOpened] = useState<Set<string> | null>(null);
  const [detail, setDetail] = useState<BoardTask | null>(null);
  const [notepadOpen, setNotepadOpen] = useState(false);

  // Column layout, remembered per browser: which are hidden, and dragged widths.
  const [hidden, setHidden] = useState<Set<ColKey>>(new Set());
  const [widths, setWidths] = useState<Partial<Record<ColKey, number>>>({});
  const [colMenu, setColMenu] = useState<"closed" | "open" | "hide">("closed");
  useEffect(() => {
    try {
      const h = JSON.parse(localStorage.getItem(HIDDEN_KEY) || "[]") as ColKey[];
      setHidden(new Set(h.filter((k) => COLUMNS.some((c) => c.key === k && c.hideable))));
      setWidths(JSON.parse(localStorage.getItem(WIDTHS_KEY) || "{}"));
    } catch { /* private browsing */ }
  }, []);
  function toggleHidden(key: ColKey) {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      try { localStorage.setItem(HIDDEN_KEY, JSON.stringify([...next])); } catch { /* private browsing */ }
      return next;
    });
  }
  const visibleCols = COLUMNS.filter((c) => !hidden.has(c.key));
  const widthOf = (c: (typeof COLUMNS)[number]) => widths[c.key] ?? c.width;
  // Once the Task column has a dragged width every column is fixed, so the
  // table is as wide as their sum (scrolling sideways if that's wider).
  const fixedTotal = widths.task ? visibleCols.reduce((n, c) => n + (widthOf(c) ?? 0), 0) : null;

  function startResize(e: React.MouseEvent, key: ColKey) {
    e.preventDefault();
    e.stopPropagation();
    const row = (e.currentTarget as HTMLElement).closest("tr");
    if (!row) return;
    // Freeze every visible column at its current on-screen width first.
    const measured: Partial<Record<ColKey, number>> = {};
    Array.from(row.children).forEach((th, i) => {
      const c = visibleCols[i];
      if (c) measured[c.key] = Math.round((th as HTMLElement).getBoundingClientRect().width);
    });
    const startX = e.clientX;
    const startW = measured[key] ?? 120;
    let latest = { ...widths, ...measured };
    const onMove = (ev: MouseEvent) => {
      latest = { ...latest, [key]: Math.max(key === "task" ? 160 : 60, startW + ev.clientX - startX) };
      setWidths(latest);
    };
    const onUp = () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
      try { localStorage.setItem(WIDTHS_KEY, JSON.stringify(latest)); } catch { /* private browsing */ }
    };
    document.body.style.cursor = "col-resize";
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  }

  const grouped = new Map<string, BoardTask[]>();
  for (const t of tasks) {
    const key = t.weekOf ?? "undated";
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(t);
  }
  for (const w of extraWeeks) if (!grouped.has(w)) grouped.set(w, []);
  // Within a week: earliest deadline first, no deadline last; ties keep their order.
  for (const list of grouped.values()) {
    list.sort((a, b) => (a.deadlineISO ?? "9999-99-99").localeCompare(b.deadlineISO ?? "9999-99-99"));
  }
  // Latest week first; goals with no week sink to the bottom.
  const allWeeks = [...grouped.keys()].sort((a, b) => (a === "undated" ? 1 : b === "undated" ? -1 : b.localeCompare(a)));
  const openWeeks = opened ?? new Set(allWeeks.slice(0, 1));
  const setWeekOpen = (week: string, open: boolean) =>
    setOpened(() => { const next = new Set(openWeeks); if (open) next.add(week); else next.delete(week); return next; });
  const activeWeeks = selectedWeeks ?? new Set(allWeeks);
  const allSelected = allWeeks.every((w) => activeWeeks.has(w));

  function toggleWeek(week: string) {
    setSelectedWeeks((prev) => {
      const next = new Set(prev ?? allWeeks);
      if (next.has(week)) next.delete(week); else next.add(week);
      return allWeeks.every((w) => next.has(w)) ? null : next;
    });
  }

  function createWeek(dateISO: string) {
    if (!dateISO) return;
    const monday = toWeekMonday(dateISO);
    setExtraWeeks((prev) => (prev.includes(monday) ? prev : [...prev, monday]));
    setSelectedWeeks((prev) => (prev ? new Set([...prev, monday]) : prev));
    setCreatingWeek(false);
    setWeekDropOpen(false);
    setAddingWeek(monday);
  }

  const refresh = () => router.refresh();
  const patch = (id: string, updates: Partial<BoardTask>) =>
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, ...updates } : t)));
  const run = (fn: () => Promise<{ ok: boolean; message?: string }>) =>
    startT(async () => {
      const res = await fn();
      if (!res.ok) { setTasks(incoming); alert(res.message || "Couldn't save that."); }
      refresh();
    });

  function onMove(id: string, status: TaskStatus) {
    patch(id, { status });
    run(() => moveTaskAction(id, status));
  }
  function onRemove(id: string) {
    setTasks((prev) => prev.filter((t) => t.id !== id));
    run(() => deleteTaskAction(id));
  }
  function onProbability(id: string, p: number) {
    patch(id, { probability: p });
    run(() => setTaskProbabilityAction(id, p));
  }
  function onDeadline(id: string, date: string) {
    patch(id, { deadlineISO: date || null, deadline: date ? fmtDeadlineLabel(date) : null, ...(date ? { weekOf: toWeekMonday(date) } : {}) });
    run(() => setTaskDeadlineAction(id, date));
  }
  function onDetailSave(id: string, title: string, desc: string) {
    const before = tasks.find((t) => t.id === id);
    patch(id, { title, description: desc || null });
    startT(async () => {
      const saves: Promise<{ ok: boolean; message?: string }>[] = [setTaskDescriptionAction(id, desc)];
      if (before && title !== before.title) saves.push(renameTaskAction(id, title));
      const results = await Promise.all(saves);
      const failed = results.find((r) => !r.ok);
      if (failed) { setTasks(incoming); alert(failed.message || "Couldn't save that."); }
      refresh();
    });
  }
  function onReorder(orderedIds: string[]) {
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const moved = orderedIds.map((id) => byId.get(id)).filter(Boolean) as BoardTask[];
    setTasks([...tasks.filter((t) => !orderedIds.includes(t.id)), ...moved]);
    run(() => reorderTasksAction(boardId, orderedIds));
  }

  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [overBelow, setOverBelow] = useState(false);
  function handleDrop(weekKey: string, overTaskId: string) {
    const weekTasks = grouped.get(weekKey) ?? [];
    const ids = weekTasks.map((t) => t.id);
    const from = ids.indexOf(dragId ?? "");
    const to = ids.indexOf(overTaskId);
    if (from === -1 || to === -1 || from === to) return;
    ids.splice(from, 1);
    ids.splice(overBelow ? to + (from < to ? 0 : 1) : to - (from < to ? 1 : 0), 0, dragId!);
    onReorder(ids);
    setDragId(null); setOverId(null);
  }

  const dropItem: React.CSSProperties = { display: "flex", alignItems: "center", gap: 9, width: "100%", background: "none", border: "none", cursor: "pointer", padding: "9px 14px", fontFamily: "var(--font-sans)", fontSize: 13, color: "var(--ink)", textAlign: "left" };

  const done = tasks.filter((t) => t.status === "COMPLETE").length;
  const inProgress = tasks.filter((t) => t.status === "IN_PROGRESS").length;
  const notDone = tasks.length - done - inProgress;
  const score = tasks.length ? Math.round((done / tasks.length) * 100) : 0;

  return (
    <div>
      {/* All of this person's weekly goals, every week. */}
      <div style={{ display: "flex", marginBottom: 24, borderRadius: 12, overflow: "hidden", border: "1px solid var(--line)" }}>
        {[
          { label: "Not done", count: String(notDone), dot: "#c0392b" },
          { label: "In progress", count: String(inProgress), dot: "#c99a17" },
          { label: "Done", count: String(done), dot: "var(--ok, #2f9e6b)" },
          { label: "Weekly goals achievement score", count: `${score}%`, dot: "var(--accent, #4b3fd6)" },
        ].map((st, i) => (
          <div key={st.label} style={{ flex: 1, padding: "14px 20px", textAlign: "center", borderLeft: i > 0 ? "1px solid var(--line)" : "none" }}>
            <div style={{ fontSize: 26, fontWeight: 700, lineHeight: 1.1 }}>{st.count}</div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, marginTop: 4 }}>
              <span style={{ width: 7, height: 7, borderRadius: "50%", background: st.dot, flexShrink: 0 }} />
              <span style={{ fontSize: 11.5, color: "var(--soft)", fontWeight: 600, letterSpacing: ".05em" }}>{st.label}</span>
            </div>
          </div>
        ))}
      </div>

      {/* Week filter (with "Create a week"), column filter - and the notepad at the far end */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 22 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <div style={{ position: "relative", display: "inline-block" }}>
        <button
          type="button"
          onClick={() => { setWeekDropOpen((v) => !v); setCreatingWeek(false); }}
          style={{ display: "inline-flex", alignItems: "center", gap: 8, fontFamily: "var(--font-sans)", fontSize: 13, fontWeight: 700, padding: "9px 16px", borderRadius: 999, cursor: "pointer", background: "var(--ink)", color: "var(--paper)", border: "1.5px solid var(--ink)" }}
        >
          {allSelected
            ? "All weeks"
            : activeWeeks.size === 0
              ? "No weeks"
              : activeWeeks.size === 1
                ? (() => { const w = [...activeWeeks][0]; return w === "undated" ? "No week" : weekLabel(w); })()
                : `${activeWeeks.size} weeks`}
          <Chevron up={weekDropOpen} />
        </button>
        {weekDropOpen && (
          <>
            <div onClick={() => setWeekDropOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 49 }} />
            <div style={{ position: "absolute", top: "calc(100% + 6px)", left: 0, zIndex: 50, minWidth: 240, background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 12, boxShadow: "0 14px 34px rgba(23,21,15,.14)", overflow: "hidden", padding: "6px 0" }}>
              {allWeeks.length > 0 && (
                <button type="button" onClick={() => setSelectedWeeks(allSelected ? new Set() : null)} style={{ ...dropItem, fontWeight: 700, borderBottom: "1px solid var(--line)" }}>
                  <CheckBox checked={allSelected} /> Select All
                </button>
              )}
              {allWeeks.map((week) => (
                <button key={week} type="button" onClick={() => toggleWeek(week)} style={dropItem}>
                  <CheckBox checked={activeWeeks.has(week)} />
                  {week === "undated" ? "No week assigned" : weekLabel(week)}
                </button>
              ))}
              {canEdit && (
                <div style={{ borderTop: allWeeks.length ? "1px solid var(--line)" : "none", marginTop: allWeeks.length ? 4 : 0, paddingTop: 4 }}>
                  {creatingWeek ? (
                    <div style={{ padding: "8px 14px" }}>
                      <div className="faint" style={{ fontSize: 11.5, marginBottom: 6 }}>Pick any day in the week</div>
                      <input
                        type="date"
                        autoFocus
                        onChange={(e) => createWeek(e.target.value)}
                        style={{ width: "100%", boxSizing: "border-box", fontFamily: "var(--font-sans)", fontSize: 13, padding: "7px 9px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--paper)", color: "var(--ink)", outline: "none" }}
                      />
                    </div>
                  ) : (
                    <button type="button" onClick={() => setCreatingWeek(true)} style={{ ...dropItem, fontWeight: 600 }}>
                      <span style={{ width: 16, textAlign: "center", fontSize: 15, lineHeight: 1 }}>+</span> Create a week
                    </button>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </div>

        {/* Column filter: Hide columns ▸ Deadline / Status / Probability */}
        <div style={{ position: "relative" }}>
          <button
            type="button"
            onClick={() => setColMenu((m) => (m === "closed" ? "open" : "closed"))}
            title="Columns"
            aria-label="Column options"
            style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 38, height: 38, borderRadius: 999, cursor: "pointer", background: hidden.size ? "var(--ink)" : "var(--sheet)", color: hidden.size ? "var(--paper)" : "var(--ink)", border: hidden.size ? "1.5px solid var(--ink)" : "1.5px solid var(--line)" }}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><line x1="4" y1="7" x2="20" y2="7" /><line x1="7" y1="12" x2="17" y2="12" /><line x1="10" y1="17" x2="14" y2="17" /></svg>
          </button>
          {colMenu !== "closed" && (
            <>
              <div onClick={() => setColMenu("closed")} style={{ position: "fixed", inset: 0, zIndex: 49 }} />
              <div style={{ position: "absolute", top: "calc(100% + 6px)", left: 0, zIndex: 50, minWidth: 190, background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 12, boxShadow: "0 14px 34px rgba(23,21,15,.14)", padding: "6px 0" }}>
                <div
                  onMouseEnter={() => setColMenu("hide")}
                  style={{ position: "relative" }}
                >
                  <button type="button" onClick={() => setColMenu((m) => (m === "hide" ? "open" : "hide"))} style={{ ...dropItem, justifyContent: "space-between", background: colMenu === "hide" ? "var(--panel)" : "none" }}>
                    <span>Hide columns{hidden.size ? ` (${hidden.size})` : ""}</span>
                    <span style={{ color: "var(--soft)" }}>›</span>
                  </button>
                  {colMenu === "hide" && (
                    <div style={{ position: "absolute", top: -6, left: "100%", marginLeft: 4, minWidth: 180, background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 12, boxShadow: "0 14px 34px rgba(23,21,15,.14)", padding: "6px 0" }}>
                      {COLUMNS.filter((c) => c.hideable).map((c) => (
                        <button key={c.key} type="button" onClick={() => toggleHidden(c.key)} style={dropItem} title={hidden.has(c.key) ? "Hidden - click to show" : "Shown - click to hide"}>
                          <CheckBox checked={hidden.has(c.key)} /> {c.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
        {note && (
          <button
            type="button"
            onClick={() => setNotepadOpen(true)}
            style={{ display: "inline-flex", alignItems: "center", gap: 8, fontFamily: "var(--font-sans)", fontSize: 13, fontWeight: 600, padding: "9px 16px", borderRadius: 999, cursor: "pointer", background: "var(--sheet)", color: "var(--ink)", border: "1.5px solid var(--line)" }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="8" y1="13" x2="16" y2="13" /><line x1="8" y1="17" x2="13" y2="17" /></svg>
            Notepad{note.content.trim() ? " •" : ""}
          </button>
        )}
      </div>

      {notepadOpen && note && <NotepadModal note={note} onClose={() => setNotepadOpen(false)} />}

      {allWeeks.length === 0 && (
        <div className="card" style={{ padding: "48px 26px", textAlign: "center" }}>
          <p style={{ fontSize: 17, margin: "0 0 8px", fontWeight: 600 }}>No weekly goals yet.</p>
          <p className="faint" style={{ fontSize: 14, margin: 0 }}>
            Open <strong>All weeks</strong> and choose <strong>Create a week</strong> to start one.
          </p>
        </div>
      )}

      {allWeeks.filter((w) => activeWeeks.has(w)).map((weekKey) => {
        const weekTasks = grouped.get(weekKey) ?? [];
        const lbl = weekKey === "undated" ? "No week assigned" : weekLabel(weekKey);
        const canAddHere = canEdit && weekKey !== "undated";
        const isCollapsed = !openWeeks.has(weekKey) && addingWeek !== weekKey;
        return (
          <div key={weekKey} style={{ marginBottom: 36 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: isCollapsed ? 0 : 12 }}>
              <button
                type="button"
                onClick={() => setWeekOpen(weekKey, isCollapsed)}
                aria-expanded={!isCollapsed}
                title={isCollapsed ? "Show this week" : "Hide this week"}
                style={{ display: "inline-flex", alignItems: "center", gap: 8, background: "none", border: "none", padding: 0, cursor: "pointer", color: "var(--soft)" }}
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"
                  style={{ transform: isCollapsed ? "rotate(-90deg)" : "none", transition: "transform .15s" }}>
                  <path d="M6 9l6 6 6-6" />
                </svg>
                <span style={{ fontSize: 13, fontWeight: 800, letterSpacing: ".12em", textTransform: "uppercase" }}>Week: {lbl}</span>
              </button>
              <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 22, height: 22, borderRadius: "50%", background: "var(--line)", color: "var(--ink)", fontSize: 11, fontWeight: 700, flexShrink: 0 }}>{weekTasks.length}</span>
              {canAddHere && (
                <button
                  type="button"
                  onClick={() => { setAddingWeek(weekKey); setWeekOpen(weekKey, true); }}
                  title="Add a goal to this week"
                  aria-label="Add a goal to this week"
                  style={{ marginLeft: "auto", background: "none", border: "none", cursor: "pointer", color: "var(--soft)", fontSize: 21, lineHeight: 1, padding: "0 4px" }}
                >
                  +
                </button>
              )}
            </div>
            <div style={{ overflowX: "auto", display: isCollapsed ? "none" : undefined }}>
              <table style={{ width: fixedTotal ?? "100%", borderCollapse: "collapse", tableLayout: "fixed", minWidth: fixedTotal ? undefined : 560 }}>
                <colgroup>{visibleCols.map((c) => { const w = widthOf(c); return <col key={c.key} style={w ? { width: w } : undefined} />; })}</colgroup>
                <thead>
                  <tr>
                    {visibleCols.map((c) => (
                      <th key={c.key} style={{ position: "relative", textAlign: "left", padding: "0 12px 10px 0", fontSize: 10.5, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--soft)", fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", borderBottom: "1.5px solid var(--line)" }}>
                        {c.label}
                        {c.key !== "actions" && (
                          <span
                            onMouseDown={(e) => startResize(e, c.key)}
                            title="Drag to resize"
                            style={{ position: "absolute", top: 0, right: 0, bottom: 0, width: 8, cursor: "col-resize", borderRight: "2px solid transparent" }}
                            onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.borderRightColor = "var(--line)"; }}
                            onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.borderRightColor = "transparent"; }}
                          />
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {addingWeek === weekKey && (
                    <AddGoalRow
                      boardId={boardId}
                      weekMonday={weekKey}
                      hidden={hidden}
                      onClose={() => setAddingWeek(null)}
                      onAdded={refresh}
                    />
                  )}
                  {weekTasks.length === 0 && addingWeek !== weekKey && (
                    <tr><td colSpan={visibleCols.length} className="faint" style={{ padding: "14px 0", fontSize: 13.5 }}>No goals this week yet - use + to add one.</td></tr>
                  )}
                  {weekTasks.map((t, i) => (
                    <WGRow key={t.id} task={t} canEdit={canEdit} last={i === weekTasks.length - 1} hidden={hidden}
                      wgDragId={dragId} wgOverId={overId} wgOverBelow={overBelow}
                      onDragStart={() => setDragId(t.id)}
                      onDragOver={(below) => { setOverId(t.id); setOverBelow(below); }}
                      onDrop={() => handleDrop(weekKey, t.id)}
                      onDragEnd={() => { setDragId(null); setOverId(null); }}
                      onOpenDetail={() => setDetail(t)}
                      onMove={onMove} onRemove={onRemove}
                      onProbability={onProbability} onDeadline={onDeadline}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}

      {detail && (
        <WGDetailModal task={detail} canEdit={canEdit} onClose={() => setDetail(null)} onSave={onDetailSave} />
      )}
    </div>
  );
}

// ── Notepad ──────────────────────────────────────────────────────────────────

function NotepadModal({ note, onClose }: { note: PersonNote; onClose: () => void }) {
  const router = useRouter();
  const [text, setText] = useState(note.content);
  const [saving, startSave] = useTransition();
  const [err, setErr] = useState("");
  const dirty = text !== note.content;
  const edited = note.updatedAt
    ? `Last edited ${new Date(note.updatedAt).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}${note.updatedBy ? ` by ${note.updatedBy}` : ""}`
    : "Nothing written yet.";

  function save() {
    setErr("");
    startSave(async () => {
      const res = await saveWeeklyGoalNoteAction(note.personId, text);
      if (!res.ok) { setErr(res.message || "Couldn't save the note."); return; }
      router.refresh();
      onClose();
    });
  }

  return (
    <>
      <div onClick={() => { if (!dirty || confirm("Discard your changes to the note?")) onClose(); }} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.32)", zIndex: 60, backdropFilter: "blur(2px)" }} />
      <div style={{ position: "fixed", top: "50%", left: "50%", transform: "translate(-50%,-50%)", zIndex: 61, width: "min(680px, 94vw)", background: "var(--sheet)", borderRadius: 18, padding: "26px 28px 22px", boxShadow: "0 28px 64px rgba(23,21,15,.22)" }}>
        <h2 style={{ margin: "0 0 4px", fontSize: 20, fontWeight: 700 }}>Notepad - {note.personName}</h2>
        <p className="faint" style={{ fontSize: 12.5, margin: "0 0 14px" }}>{edited}</p>
        <textarea
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") save(); }}
          placeholder={`Notes about ${note.personName}'s weekly goals…`}
          rows={14}
          style={{ width: "100%", boxSizing: "border-box", resize: "vertical", fontFamily: "var(--font-serif, Georgia, serif)", fontSize: 15, lineHeight: 1.6, padding: "12px 14px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--paper)", color: "var(--ink)", outline: "none" }}
        />
        {err && <div style={{ color: "var(--err)", fontSize: 12.5, marginTop: 8 }}>{err}</div>}
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 16 }}>
          <button onClick={onClose} style={{ fontFamily: "var(--font-sans)", fontSize: 13.5, padding: "9px 18px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--sheet)", cursor: "pointer", color: "var(--soft)" }}>Cancel</button>
          <button onClick={save} disabled={saving || !dirty} style={{ fontFamily: "var(--font-sans)", fontSize: 13.5, padding: "9px 18px", borderRadius: 10, border: "none", background: "var(--ink)", color: "var(--paper)", cursor: saving || !dirty ? "default" : "pointer", opacity: saving || !dirty ? 0.6 : 1 }}>{saving ? "Saving…" : "Save"}</button>
        </div>
      </div>
    </>
  );
}

// ── Inline add row ───────────────────────────────────────────────────────────

function AddGoalRow({
  boardId, weekMonday, hidden, onClose, onAdded,
}: {
  boardId: string;
  weekMonday: string;
  hidden: Set<ColKey>;
  onClose: () => void;
  onAdded: () => void;
}) {
  const weekEnd = addDays(weekMonday, 5);
  const [title, setTitle] = useState("");
  // Optional - a goal with no deadline still belongs to this week.
  const [deadline, setDeadline] = useState("");
  const [prob, setProb] = useState("0");
  const [err, setErr] = useState("");
  const [saving, startSave] = useTransition();
  const titleRef = useRef<HTMLInputElement>(null);

  function save() {
    const t = title.trim();
    if (!t) { setErr("Enter a task name."); titleRef.current?.focus(); return; }
    if (saving) return;
    setErr("");
    const probability = clampProb(parseFloat(prob));
    startSave(async () => {
      const res = await addWeeklyGoalAction(boardId, t, { deadline: deadline || undefined, weekOf: weekMonday, probability });
      if (!res.ok) { setErr(res.message || "Couldn't add that."); return; }
      // Stays open for the next one; Escape or ✕ closes it.
      setTitle(""); setProb("0"); setDeadline("");
      titleRef.current?.focus();
      onAdded();
    });
  }

  const cell: React.CSSProperties = { padding: "9px 12px 9px 0", verticalAlign: "middle", borderBottom: "1px solid var(--line)" };
  const field: React.CSSProperties = { width: "100%", boxSizing: "border-box", fontFamily: "var(--font-sans)", fontSize: 13.5, padding: "6px 8px", borderRadius: 7, border: "1px solid var(--line)", background: "var(--paper)", color: "var(--ink)", outline: "none" };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") { e.preventDefault(); save(); }
    if (e.key === "Escape") onClose();
  };

  return (
    <>
      <tr style={{ background: "var(--panel)" }}>
        <td style={{ ...cell, paddingLeft: 6 }}>
          <input ref={titleRef} autoFocus value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={onKey} placeholder="New goal…" disabled={saving} style={field} />
        </td>
        {!hidden.has("deadline") && (
          <td style={cell}>
            <input type="date" value={deadline} min={weekMonday} max={weekEnd} onChange={(e) => setDeadline(e.target.value)} onKeyDown={onKey} style={{ ...field, padding: "5px 6px" }} />
          </td>
        )}
        {!hidden.has("status") && <td style={cell}><span className="faint" style={{ fontSize: 13 }}>Not done</span></td>}
        {!hidden.has("prob") && (
          <td style={cell}>
            <input type="number" min={0} max={1} step={1} value={prob} onChange={(e) => setProb(e.target.value)} onKeyDown={onKey} style={{ ...field, width: 70 }} />
          </td>
        )}
        <td style={{ ...cell, whiteSpace: "nowrap" }}>
          <button type="button" onClick={save} disabled={saving} title="Add (Enter)" style={{ background: "none", border: "none", cursor: "pointer", color: "var(--ink)", fontSize: 15, padding: "0 4px" }}>✓</button>
          <button type="button" onClick={onClose} title="Cancel (Esc)" style={{ background: "none", border: "none", cursor: "pointer", color: "var(--faint)", fontSize: 13, padding: "0 2px" }}>✕</button>
        </td>
      </tr>
      {err && (
        <tr><td colSpan={COLUMNS.length - hidden.size} style={{ padding: "6px 0 10px", fontSize: 12.5, color: "var(--err)" }}>{err}</td></tr>
      )}
    </>
  );
}

// ── Title & description ──────────────────────────────────────────────────────

function WGDetailModal({
  task, canEdit, onClose, onSave,
}: {
  task: BoardTask;
  canEdit: boolean;
  onClose: () => void;
  onSave: (id: string, title: string, desc: string) => void;
}) {
  const [title, setTitle] = useState(task.title);
  const [desc, setDesc] = useState(task.description ?? "");
  const labelStyle: React.CSSProperties = { display: "block", fontSize: 11, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--soft)", fontWeight: 700, marginBottom: 5 };

  return (
    <>
      <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.32)", zIndex: 60, backdropFilter: "blur(2px)" }} />
      <div style={{ position: "fixed", top: "50%", left: "50%", transform: "translate(-50%,-50%)", zIndex: 61, width: "min(540px, 94vw)", background: "var(--sheet)", borderRadius: 18, padding: "28px 28px 24px", boxShadow: "0 28px 64px rgba(23,21,15,.22)" }}>
        <div style={{ marginBottom: 18 }}>
          {canEdit
            ? <input value={title} onChange={(e) => setTitle(e.target.value)} style={{ width: "100%", boxSizing: "border-box", fontSize: 20, fontWeight: 700, fontFamily: "var(--font-sans)", background: "none", border: "none", borderBottom: "1.5px solid var(--line)", padding: "2px 0 4px", color: "var(--ink)", outline: "none" }} />
            : <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>{task.title}</h2>}
        </div>
        <label style={labelStyle}>Description</label>
        <textarea value={desc} onChange={(e) => setDesc(e.target.value)} disabled={!canEdit}
          placeholder={canEdit ? "Add a description…" : "No description."} rows={6}
          style={{ width: "100%", resize: "vertical", fontFamily: "var(--font-serif, Georgia, serif)", fontSize: 14, lineHeight: 1.6, padding: "10px 12px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--paper)", color: "var(--ink)", outline: "none", boxSizing: "border-box" }} />
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 22 }}>
          <button onClick={onClose} style={{ fontFamily: "var(--font-sans)", fontSize: 13.5, padding: "9px 18px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--sheet)", cursor: "pointer", color: "var(--soft)" }}>Cancel</button>
          {canEdit && (
            <button onClick={() => { onSave(task.id, title.trim() || task.title, desc); onClose(); }} style={{ fontFamily: "var(--font-sans)", fontSize: 13.5, padding: "9px 18px", borderRadius: 10, border: "none", background: "var(--ink)", color: "var(--paper)", cursor: "pointer" }}>Save</button>
          )}
        </div>
      </div>
    </>
  );
}

// ── WG Row ────────────────────────────────────────────────────────────────────

function WGRow({
  task, canEdit, last, hidden,
  wgDragId, wgOverId, wgOverBelow,
  onDragStart, onDragOver, onDrop, onDragEnd,
  onOpenDetail, onMove, onRemove, onProbability, onDeadline,
}: {
  task: BoardTask; canEdit: boolean; last: boolean; hidden: Set<ColKey>;
  wgDragId: string | null; wgOverId: string | null; wgOverBelow: boolean;
  onDragStart: () => void; onDragOver: (below: boolean) => void; onDrop: () => void; onDragEnd: () => void;
  onOpenDetail: () => void;
  onMove: (id: string, status: TaskStatus) => void; onRemove: (id: string) => void;
  onProbability: (id: string, p: number) => void; onDeadline: (id: string, date: string) => void;
}) {
  const [editingProb, setEditingProb] = useState(false);
  const [probDraft, setProbDraft] = useState(String(task.probability));
  const [confirming, setConfirming] = useState(false);
  const [descPos, setDescPos] = useState<{ top: number; left: number } | null>(null);
  const descRef = useRef<HTMLSpanElement>(null);

  useEffect(() => { setProbDraft(String(task.probability)); }, [task.probability]);

  function commitProb() {
    const n = clampProb(parseFloat(probDraft));
    if (isNaN(n)) { setProbDraft(String(task.probability)); return; }
    setProbDraft(String(n));
    if (n !== task.probability) onProbability(task.id, n);
  }

  const faded = wgDragId === task.id;
  const isOver = wgOverId === task.id && wgDragId !== task.id;
  const dropLine = isOver ? (wgOverBelow ? { boxShadow: "0 2px 0 0 var(--accent)" } : { boxShadow: "0 -2px 0 0 var(--accent)" }) : {};

  const cellSt: React.CSSProperties = { padding: "9px 12px 9px 0", fontSize: 13.5, verticalAlign: "middle", borderBottom: last ? "none" : "1px solid var(--line)" };
  const plain: React.CSSProperties = { background: "none", border: 0, padding: "1px 0", cursor: "pointer", fontFamily: "var(--font-sans)", fontSize: 13.5, lineHeight: 1.5, color: "var(--ink)", display: "block" };


  return (
    <>
      <tr
        draggable={canEdit}
        style={{ opacity: faded ? 0.35 : 1, ...dropLine }}
        onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; onDragStart(); }}
        onDragOver={(e) => { if (!wgDragId) return; e.preventDefault(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); onDragOver(e.clientY > r.top + r.height / 2); }}
        onDrop={(e) => { e.preventDefault(); onDrop(); }}
        onDragEnd={onDragEnd}
      >
        <td style={{ ...cellSt, overflow: "hidden" }}>
          <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
            {canEdit && <span title="Drag to reorder" style={{ color: "var(--faint)", cursor: "grab", flexShrink: 0, fontSize: 13, userSelect: "none" }}>⠿</span>}
            {task.description && (
              <span
                ref={descRef}
                style={{ display: "inline-flex", alignItems: "center", flexShrink: 0, cursor: "default" }}
                onMouseEnter={() => {
                  const r = descRef.current?.getBoundingClientRect();
                  if (r) setDescPos({ top: r.top - 8, left: r.left });
                }}
                onMouseLeave={() => setDescPos(null)}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--soft)" strokeWidth="2.2" strokeLinecap="round">
                  <line x1="4" y1="7" x2="20" y2="7" /><line x1="4" y1="12" x2="16" y2="12" /><line x1="4" y1="17" x2="11" y2="17" />
                </svg>
                {descPos && createPortal(
                  <span style={{ position: "fixed", top: descPos.top, left: descPos.left, transform: "translateY(-100%)", zIndex: 9999, width: 240, maxWidth: "80vw", background: "var(--sheet)", color: "var(--ink)", border: "1px solid var(--line)", borderRadius: 10, padding: "10px 12px", fontFamily: "var(--font-serif, Georgia, serif)", fontSize: 13, lineHeight: 1.5, whiteSpace: "pre-wrap", wordBreak: "break-word", maxHeight: 180, overflow: "auto", boxShadow: "0 12px 28px rgba(23,21,15,.14)", pointerEvents: "none" }}>
                    {task.description}
                  </span>,
                  document.body
                )}
              </span>
            )}
            <button type="button" onClick={onOpenDetail} style={{ ...plain, flex: 1, minWidth: 0, textAlign: "left", whiteSpace: "normal", wordBreak: "break-word" }}>{task.title}</button>
          </span>
        </td>

        {!hidden.has("deadline") && (
        <td style={cellSt}>
          <DatePicker plain clearable value={task.deadlineISO ?? ""} disabled={!canEdit} onChange={(v) => onDeadline(task.id, v)} />
        </td>
        )}

        {!hidden.has("status") && (
        <td style={cellSt}>
          <PillSelect value={task.status} options={WG_STATUS_OPTIONS} disabled={!canEdit} onChange={(v) => onMove(task.id, v as TaskStatus)} />
        </td>
        )}

        {!hidden.has("prob") && (
        <td style={cellSt}>
          {editingProb && canEdit ? (
            <input type="number" autoFocus min={0} max={1} step={1} value={probDraft}
              onChange={(e) => setProbDraft(e.target.value)}
              onBlur={() => { setEditingProb(false); commitProb(); }}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                if (e.key === "Escape") { setProbDraft(String(task.probability)); setEditingProb(false); }
              }}
              style={{ width: 70, fontFamily: "var(--font-sans)", fontSize: 13.5, padding: "1px 0", border: "none", background: "transparent", color: "var(--ink)", outline: "none" }} />
          ) : (
            <button type="button" disabled={!canEdit} onClick={() => setEditingProb(true)}
              style={{ ...plain, cursor: canEdit ? "pointer" : "default" }}>
              {task.probability}
            </button>
          )}
        </td>
        )}

        <td style={cellSt}>
          {canEdit && <button type="button" onClick={() => setConfirming(true)} title="Delete goal" style={{ background: "none", border: 0, cursor: "pointer", color: "var(--faint)", fontSize: 13, padding: 0 }}>✕</button>}
        </td>
      </tr>

      {confirming && createPortal(
        <ConfirmDialog title="Delete this weekly goal?" body={<>&ldquo;{task.title}&rdquo; will be removed. This can&apos;t be undone.</>}
          confirmLabel="Delete" onCancel={() => setConfirming(false)}
          onConfirm={() => { setConfirming(false); onRemove(task.id); }} />,
        document.body
      )}
    </>
  );
}


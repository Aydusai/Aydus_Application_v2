"use client";

import React, { useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "./confirm";
import { DatePicker } from "./timeoff/timeoff-client";
import { Chevron } from "./chevron";

export type TaskStatus = "NOT_STARTED" | "IN_PROGRESS" | "COMPLETE";

/** The three fixed columns, in the order work moves through them. */
export const TASK_COLUMNS: {
  id: TaskStatus;
  label: string;
  dot: string;
  /** Filled pill for the finished group, outlined for the rest. */
  filled: boolean;
}[] = [
  { id: "NOT_STARTED", label: "Not started", dot: "var(--soft)", filled: false },
  { id: "IN_PROGRESS", label: "In Progress", dot: "var(--accent, #4b3fd6)", filled: false },
  { id: "COMPLETE", label: "Complete", dot: "var(--ok, #2f9e6b)", filled: true },
];

export type ListTask = {
  id: string;
  title: string;
  status: TaskStatus;
  /** "1 Nov 2025", or null — what the row reads. */
  deadline: string | null;
  /** The same date as "YYYY-MM-DD", for the picker. */
  deadlineISO?: string | null;
  assignedBy: string | null;
  /** Whose board it's on. Set when the point of the list is where it went. */
  assignedTo?: string | null;
  /** Whether the person looking at it has starred it. Stars are personal. */
  starred: boolean;
};

const HEADINGS = ["Task", "Assigned", "Deadline", "Status", ""];
const DEFAULT_WIDTHS = [330, 150, 155, 140, 24];
const MIN_WIDTH = 70;
const WIDTHS_KEY = "aydus.tasks.columns";

/**
 * Tasks as a table, grouped by status — the same shape as the goals table, so
 * what you learn on one screen holds on the other.
 *
 * Cells read as plain text and become controls when clicked. Every interactive
 * prop is optional: the Dashboard shows the same table read-only, since the
 * board is one click away and is where work is changed.
 */
export function TaskList({
  tasks,
  canEdit = false,
  onOpen,
  onMove,
  onRemove,
  onToggleStar,
  onDeadline,
  onStartAdd,
  renderComposer,
  emptyGroups = false,
}: {
  tasks: ListTask[];
  canEdit?: boolean;
  onOpen?: (id: string) => void;
  onMove?: (id: string, status: TaskStatus) => void;
  onRemove?: (id: string) => void;
  onToggleStar?: (id: string) => void;
  onDeadline?: (id: string, date: string) => void;
  onStartAdd?: (status: TaskStatus) => void;
  renderComposer?: (status: TaskStatus, row?: boolean) => React.ReactNode;
  /** Show a group even with nothing in it — right when you can add to it. */
  emptyGroups?: boolean;
}) {
  const [collapsed, setCollapsed] = useState<Set<TaskStatus>>(new Set());
  const [confirming, setConfirming] = useState<ListTask | null>(null);
  const { widths, template, startResize, total } = useColumnWidths();

  const toggle = (id: TaskStatus) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const showAdd = Boolean(canEdit && onStartAdd && renderComposer);

  // Empty groups are hidden, and a read-only board has no "+" to bring them
  // back — so with nothing to show the list would render as a blank page.
  if (tasks.length === 0 && !showAdd) {
    return (
      <div className="card" style={{ padding: "38px 26px", textAlign: "center" }}>
        <p className="serif muted" style={{ fontSize: 17, margin: 0 }}>Nothing on this board yet.</p>
      </div>
    );
  }

  return (
    // Narrow screens scroll this table, never the page itself.
    <div style={{ overflowX: "auto" }}>
      <div style={{ minWidth: total, ["--task-cols" as string]: template } as React.CSSProperties}>
        <TRow header>
          {HEADINGS.map((label, i) => (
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
        </TRow>

        {TASK_COLUMNS.map((col) => {
          const rows = tasks.filter((t) => t.status === col.id);
          if (rows.length === 0 && !(emptyGroups && showAdd)) return null;
          const open = !collapsed.has(col.id);
          const composer = showAdd ? renderComposer!(col.id, true) : null;

          return (
            <div key={col.id}>
              <div className="data-head" style={{ justifyContent: "space-between" }}>
                <button
                  type="button"
                  onClick={() => toggle(col.id)}
                  aria-expanded={open}
                  title={open ? `Collapse ${col.label}` : `Expand ${col.label}`}
                  style={{ display: "flex", alignItems: "center", gap: 9, background: "none", border: 0, cursor: "pointer", fontFamily: "var(--font-sans)", padding: 0 }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 12 }}>
                    <Chevron color="var(--ink)" rotate={open ? 0 : -90} />
                  </span>
                  <span style={{ width: 8, height: 8, borderRadius: "50%", background: col.dot }} />
                  <span style={{ fontSize: 11.5, letterSpacing: ".16em", textTransform: "uppercase", fontWeight: 800, color: "var(--ink)" }}>
                    {col.label}
                  </span>
                  <span style={{ fontSize: 11.5, fontWeight: 700, color: "var(--soft)", background: "var(--sheet)", borderRadius: 999, padding: "1px 8px" }}>
                    {rows.length}
                  </span>
                </button>

                {showAdd && (
                  <button
                    type="button"
                    onClick={() => onStartAdd!(col.id)}
                    title={`Add a task to ${col.label}`}
                    style={{ background: "none", border: 0, cursor: "pointer", color: "var(--soft)", fontSize: 17, lineHeight: 1, padding: "0 2px" }}
                  >
                    +
                  </button>
                )}
              </div>

              {open && (
                <>
                  {composer && (
                    <div style={{ padding: "10px 0", borderBottom: "1px solid var(--line)" }}>{composer}</div>
                  )}
                  {rows.map((t, i) => (
                    <TaskRow
                      key={t.id}
                      task={t}
                      col={col}
                      canEdit={canEdit}
                      last={i === rows.length - 1}
                      onOpen={onOpen}
                      onMove={onMove}
                      onToggleStar={onToggleStar}
                      onDeadline={onDeadline}
                      onDelete={onRemove ? () => setConfirming(t) : undefined}
                    />
                  ))}
                </>
              )}
            </div>
          );
        })}
      </div>

      {confirming && (
        <ConfirmDialog
          title="Delete this task?"
          body={<>“{confirming.title}” will be removed from the board. This can’t be undone.</>}
          confirmLabel="Delete task"
          onCancel={() => setConfirming(null)}
          onConfirm={() => { onRemove?.(confirming.id); setConfirming(null); }}
        />
      )}
    </div>
  );
}

function TaskRow({
  task,
  col,
  canEdit,
  last,
  onOpen,
  onMove,
  onToggleStar,
  onDeadline,
  onDelete,
}: {
  task: ListTask;
  col: (typeof TASK_COLUMNS)[number];
  canEdit: boolean;
  last: boolean;
  onOpen?: (id: string) => void;
  onMove?: (id: string, status: TaskStatus) => void;
  onToggleStar?: (id: string) => void;
  onDeadline?: (id: string, date: string) => void;
  onDelete?: () => void;
}) {
  const [editing, setEditing] = useState<null | "status" | "deadline">(null);
  const [menu, setMenu] = useState(false);
  const done = task.status === "COMPLETE";

  return (
    <TRow row last={last} tone={done ? "done" : undefined}>
      <span style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
        {canEdit && onToggleStar && (
          <button
            type="button"
            onClick={() => onToggleStar(task.id)}
            title={task.starred ? "Starred — click to remove" : "Add a star"}
            style={{ background: "none", border: 0, cursor: "pointer", padding: 0, flexShrink: 0, fontSize: 14, lineHeight: 1, color: task.starred ? "#c99a17" : "var(--faint)" }}
          >
            {task.starred ? "★" : "☆"}
          </button>
        )}
        {!canEdit && task.starred && <span style={{ color: "#c99a17", flexShrink: 0, fontSize: 14 }}>★</span>}

        <button
          type="button"
          onClick={() => onOpen?.(task.id)}
          title={onOpen ? "Open task" : undefined}
          style={{ ...plain, width: "100%", textAlign: "left", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", cursor: onOpen ? "pointer" : "default" }}
        >
          {task.title}
        </button>
      </span>

      {/* Who it came from, or where it went — whichever the list is about. */}
      <span className="faint" style={{ fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {task.assignedTo ?? task.assignedBy ?? "—"}
      </span>

      {editing === "deadline" && canEdit && onDeadline ? (
        <DatePicker
          compact
          value={task.deadlineISO ?? ""}
          onChange={(v) => { setEditing(null); onDeadline(task.id, v); }}
        />
      ) : (
        <button
          type="button"
          disabled={!canEdit || !onDeadline}
          onClick={() => setEditing("deadline")}
          title={canEdit ? "Click to set a deadline" : undefined}
          style={{ ...plain, width: "100%", textAlign: "left", color: task.deadline ? "var(--ink)" : "var(--faint)" }}
        >
          {task.deadline ?? "—"}
        </button>
      )}

      {editing === "status" && canEdit && onMove ? (
        <select
          autoFocus
          value={task.status}
          onChange={(e) => { setEditing(null); onMove(task.id, e.target.value as TaskStatus); }}
          onBlur={() => setEditing(null)}
          style={cell}
        >
          {TASK_COLUMNS.map((c) => (
            <option key={c.id} value={c.id}>{c.label}</option>
          ))}
        </select>
      ) : (
        <button
          type="button"
          disabled={!canEdit || !onMove}
          onClick={() => setEditing("status")}
          title={canEdit ? "Click to change" : undefined}
          style={{ ...plain, width: "100%", textAlign: "left", color: done ? "var(--ok, #2f9e6b)" : "var(--ink)", fontWeight: done ? 600 : 400 }}
        >
          {col.label}
        </button>
      )}

      {canEdit && onDelete ? (
        <span style={{ position: "relative" }}>
          <button
            type="button"
            onClick={() => setMenu((m) => !m)}
            title="Task options"
            style={{ background: "none", border: 0, cursor: "pointer", color: "var(--faint)", fontSize: 15, padding: 0, lineHeight: 1 }}
          >
            ⋯
          </button>
          {menu && (
            <>
              <span onClick={() => setMenu(false)} style={{ position: "fixed", inset: 0, zIndex: 39 }} />
              <span
                style={{
                  position: "absolute", top: "100%", right: 0, marginTop: 6, minWidth: 150, zIndex: 40,
                  background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 10,
                  boxShadow: "0 12px 30px rgba(23,21,15,.14)", overflow: "hidden", display: "block",
                }}
              >
                <button type="button" onClick={() => { setMenu(false); onOpen?.(task.id); }} style={menuItem("var(--ink)")}>
                  Open task
                </button>
                <button type="button" onClick={() => { setMenu(false); onDelete(); }} style={menuItem("var(--err)")}>
                  Delete task
                </button>
              </span>
            </>
          )}
        </span>
      ) : (
        <span />
      )}
    </TRow>
  );
}

/**
 * Drag-to-resize columns, remembered per person. Widths become fixed pixels
 * once chosen — a column that kept re-flowing after being set by hand wouldn't
 * really have been set.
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

function TRow({
  header = false,
  row = false,
  last = false,
  tone,
  children,
}: {
  header?: boolean;
  row?: boolean;
  /** The last row in a group: the next heading is divider enough. */
  last?: boolean;
  tone?: "done";
  children: React.ReactNode;
}) {
  return (
    <div
      className={row ? `data-row${tone ? ` data-row-${tone}` : ""}` : undefined}
      style={{
        display: "grid",
        gridTemplateColumns: "var(--task-cols)",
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

const plain: React.CSSProperties = {
  background: "none", border: 0, padding: "1px 0", cursor: "pointer",
  fontFamily: "var(--font-sans)", fontSize: 14, lineHeight: 1.5, color: "var(--ink)",
  minWidth: 0, display: "block",
};

const cell: React.CSSProperties = {
  width: "100%", fontFamily: "var(--font-sans)", fontSize: 13.5, color: "var(--ink)",
  background: "var(--paper)", border: "1px solid var(--soft)", borderRadius: 7,
  padding: "6px 8px", outline: "none", minWidth: 0,
};

function menuItem(color: string): React.CSSProperties {
  return {
    display: "block", width: "100%", textAlign: "left", background: "none", border: "none",
    cursor: "pointer", padding: "10px 14px", fontFamily: "var(--font-sans)", fontSize: 13.5, color,
  };
}

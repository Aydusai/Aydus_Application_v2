"use client";

import React, { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ConfirmDialog } from "./confirm";
import { DatePicker } from "./timeoff/timeoff-client";
import { Chevron } from "./chevron";
import { PillSelect, type PillOption } from "./pill";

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

// The Status column reads as a colored pill, same family as every other
// status column in the app — a cool neutral for not started, a warm
// in-between for in progress, green once it's actually done.
const STATUS_OPTIONS: PillOption[] = [
  { value: "NOT_STARTED", label: "Not started", tone: "blue" },
  { value: "IN_PROGRESS", label: "In Progress", tone: "amber" },
  { value: "COMPLETE", label: "Complete", tone: "green" },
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
// One width per column, in table order — the source of truth for the
// <colgroup>, same fixed-column pattern as the Creators table.
const COLUMN_WIDTHS = [360, 160, 150, 150, 40];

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
      <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed", minWidth: 700 }}>
        <colgroup>
          {COLUMN_WIDTHS.map((w, i) => <col key={i} style={{ width: w }} />)}
        </colgroup>
        <thead>
          <tr>
            {HEADINGS.map((label, i) => <Th key={label || i}>{label}</Th>)}
          </tr>
        </thead>
        <tbody>
          {TASK_COLUMNS.map((col) => {
            const rows = tasks.filter((t) => t.status === col.id);
            if (rows.length === 0 && !(emptyGroups && showAdd)) return null;
            const open = !collapsed.has(col.id);
            const composer = showAdd ? renderComposer!(col.id, true) : null;

            return (
              <React.Fragment key={col.id}>
                <tr>
                  <td colSpan={HEADINGS.length} style={{ padding: "14px 0 0" }}>
                    <div className="data-head" style={{ justifyContent: "space-between" }}>
                      <button
                        type="button"
                        onClick={() => toggle(col.id)}
                        aria-expanded={open}
                        title={open ? `Collapse ${col.label}` : `Expand ${col.label}`}
                        style={{ display: "flex", alignItems: "center", gap: 9, background: "none", border: 0, cursor: "pointer", fontFamily: "var(--font-sans)", padding: 0 }}
                      >
                        <Chevron color="var(--ink)" rotate={open ? 0 : -90} />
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
                  </td>
                </tr>

                {open && composer && (
                  <tr>
                    <td colSpan={HEADINGS.length} style={{ padding: "10px 0", borderBottom: "1px solid var(--line)" }}>
                      {composer}
                    </td>
                  </tr>
                )}

                {open && rows.map((t, i) => (
                  <TaskRow
                    key={t.id}
                    task={t}
                    canEdit={canEdit}
                    last={i === rows.length - 1}
                    onOpen={onOpen}
                    onMove={onMove}
                    onToggleStar={onToggleStar}
                    onDeadline={onDeadline}
                    onDelete={onRemove ? () => setConfirming(t) : undefined}
                  />
                ))}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>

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

function Th({ children }: { children: React.ReactNode }) {
  return (
    <th style={{ textAlign: "left", padding: "0 16px 12px 0", fontSize: 10.5, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--soft)", fontWeight: 700, whiteSpace: "nowrap" }}>
      {children}
    </th>
  );
}

const td: React.CSSProperties = { padding: "9px 16px 9px 0", fontSize: 14, verticalAlign: "middle" };

function TaskRow({
  task,
  canEdit,
  last,
  onOpen,
  onMove,
  onToggleStar,
  onDeadline,
  onDelete,
}: {
  task: ListTask;
  canEdit: boolean;
  last: boolean;
  onOpen?: (id: string) => void;
  onMove?: (id: string, status: TaskStatus) => void;
  onToggleStar?: (id: string) => void;
  onDeadline?: (id: string, date: string) => void;
  onDelete?: () => void;
}) {
  const [editingDeadline, setEditingDeadline] = useState(false);
  const [menu, setMenu] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const done = task.status === "COMPLETE";

  function openMenu() {
    const r = menuBtnRef.current?.getBoundingClientRect();
    if (r) setMenuPos({ top: r.bottom + 6, left: Math.max(8, r.right - 150) });
    setMenu(true);
  }

  return (
    <tr className={`data-row${done ? " data-row-done" : ""}`} style={{ borderBottom: last ? "none" : "1px solid var(--line)" }}>
      <td style={{ ...td, overflow: "hidden" }}>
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
            style={{ ...plain, minWidth: 0, flex: 1, textAlign: "left", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", cursor: onOpen ? "pointer" : "default" }}
          >
            {task.title}
          </button>
        </span>
      </td>

      {/* Who it came from, or where it went — whichever the list is about. */}
      <td style={{ ...td, overflow: "hidden" }}>
        <span className="faint" style={{ fontSize: 13, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {task.assignedTo ?? task.assignedBy ?? "—"}
        </span>
      </td>

      <td style={td}>
        {editingDeadline && canEdit && onDeadline ? (
          <DatePicker
            compact
            value={task.deadlineISO ?? ""}
            onChange={(v) => { setEditingDeadline(false); onDeadline(task.id, v); }}
          />
        ) : (
          <button
            type="button"
            disabled={!canEdit || !onDeadline}
            onClick={() => setEditingDeadline(true)}
            title={canEdit ? "Click to set a deadline" : undefined}
            style={{ ...plain, width: "100%", textAlign: "left", color: task.deadline ? "var(--ink)" : "var(--faint)" }}
          >
            {task.deadline ?? "—"}
          </button>
        )}
      </td>

      <td style={td}>
        <PillSelect
          value={task.status}
          options={STATUS_OPTIONS}
          disabled={!canEdit || !onMove}
          onChange={(v) => onMove?.(task.id, v as TaskStatus)}
        />
      </td>

      <td style={td}>
        {canEdit && onDelete && (
          <>
            <button
              ref={menuBtnRef}
              type="button"
              onClick={openMenu}
              title="Task options"
              style={{ background: "none", border: 0, cursor: "pointer", color: "var(--faint)", fontSize: 15, padding: 0, lineHeight: 1 }}
            >
              ⋯
            </button>
            {/* Portaled to <body> — inside the table's own scroll container,
                an absolutely-positioned popup this far right would get clipped
                by the table's horizontal scrollbar. */}
            {menu && menuPos && createPortal(
              <>
                <div onClick={() => setMenu(false)} style={{ position: "fixed", inset: 0, zIndex: 79 }} />
                <div
                  style={{
                    position: "fixed", top: menuPos.top, left: menuPos.left, zIndex: 80, minWidth: 150,
                    background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 10,
                    boxShadow: "0 12px 30px rgba(23,21,15,.14)", overflow: "hidden",
                  }}
                >
                  <button type="button" onClick={() => { setMenu(false); onOpen?.(task.id); }} style={menuItem("var(--ink)")}>
                    Open task
                  </button>
                  <button type="button" onClick={() => { setMenu(false); onDelete(); }} style={menuItem("var(--err)")}>
                    Delete task
                  </button>
                </div>
              </>,
              document.body
            )}
          </>
        )}
      </td>
    </tr>
  );
}

const plain: React.CSSProperties = {
  background: "none", border: 0, padding: "1px 0", cursor: "pointer",
  fontFamily: "var(--font-sans)", fontSize: 14, lineHeight: 1.5, color: "var(--ink)",
  minWidth: 0, display: "block",
};

function menuItem(color: string): React.CSSProperties {
  return {
    display: "block", width: "100%", textAlign: "left", background: "none", border: "none",
    cursor: "pointer", padding: "10px 14px", fontFamily: "var(--font-sans)", fontSize: 13.5, color,
  };
}

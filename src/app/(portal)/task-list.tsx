"use client";

import React, { useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "./confirm";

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
  deadline: string | null;
  assignedBy: string | null;
  /** Whose board it's on. Set when the point of the list is where it went. */
  assignedTo?: string | null;
  /** Whether the person looking at it has starred it. Stars are personal. */
  starred: boolean;
};

/**
 * Tasks as a dense table, grouped by status: a foldable heading per group, then
 * name / due date / status rows.
 *
 * Every interactive prop is optional — the Dashboard shows the same table
 * read-only, since the board is one click away and is where work is changed.
 * Status moves through a dropdown rather than dragging: HTML5 drag events never
 * fire on touch, and a list has no columns to drag between.
 */
export function TaskList({
  tasks,
  canEdit = false,
  onOpen,
  onMove,
  onRemove,
  onToggleStar,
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
  onStartAdd?: (status: TaskStatus) => void;
  renderComposer?: (status: TaskStatus, row?: boolean) => React.ReactNode;
  /** Show a group even with nothing in it — right when you can add to it. */
  emptyGroups?: boolean;
}) {
  const [collapsed, setCollapsed] = useState<Set<TaskStatus>>(new Set());
  const toggle = (id: TaskStatus) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const showAdd = Boolean(canEdit && onStartAdd && renderComposer);
  // Deleting a task can't be undone, so it goes through a dialog rather than
  // straight off a menu click.
  const [confirming, setConfirming] = useState<ListTask | null>(null);

  // Empty groups are hidden, and a read-only board has no "+" to bring them
  // back — so with nothing to show the list rendered as a blank page while the
  // board view still drew its three columns.
  if (tasks.length === 0 && !showAdd) {
    return (
      <div className="card" style={{ padding: "38px 26px", textAlign: "center" }}>
        <p className="serif muted" style={{ fontSize: 17, margin: 0 }}>Nothing on this board yet.</p>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 26 }}>
      {TASK_COLUMNS.map((col) => {
        const rows = tasks.filter((t) => t.status === col.id);
        if (rows.length === 0 && !(emptyGroups && showAdd)) return null;
        const open = !collapsed.has(col.id);

        return (
          <div key={col.id}>
            <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 8 }}>
              <button
                type="button"
                onClick={() => toggle(col.id)}
                aria-expanded={open}
                title={open ? `Collapse ${col.label}` : `Expand ${col.label}`}
                style={{ background: "none", border: "none", cursor: "pointer", color: "var(--soft)", fontSize: 11, lineHeight: 1, padding: "2px 3px", width: 16, textAlign: "left" }}
              >
                {open ? "▾" : "▸"}
              </button>
              <StatusPill col={col} />
              <span className="faint" style={{ fontSize: 12.5, fontWeight: 600 }}>{rows.length}</span>
              {showAdd && (
                <button
                  type="button"
                  onClick={() => onStartAdd!(col.id)}
                  title={`Add a task to ${col.label}`}
                  aria-label={`Add a task to ${col.label}`}
                  style={{ background: "none", border: "none", cursor: "pointer", color: "var(--soft)", fontSize: 17, lineHeight: 1, padding: "0 4px" }}
                >
                  +
                </button>
              )}
            </div>

            {open && (
              // Narrow screens scroll this table, never the page itself.
              <div style={{ overflowX: "auto" }}>
                <div style={{ minWidth: 460 }}>
                  <Row header>
                    <span>Name</span>
                    <span>Due date</span>
                    <span>Status</span>
                    <span />
                  </Row>

                  {showAdd && renderComposer!(col.id, true) && (
                    <div style={{ padding: "10px 0", borderBottom: "1px solid var(--line)" }}>
                      {renderComposer!(col.id, true)}
                    </div>
                  )}

                  {rows.map((t) => (
                    <Row key={t.id}>
                      <button
                        type="button"
                        onClick={() => onOpen?.(t.id)}
                        title={onOpen ? "Open task" : undefined}
                        style={{
                          display: "flex", alignItems: "flex-start", gap: 9, minWidth: 0, textAlign: "left",
                          background: "none", border: "none", padding: 0, fontFamily: "var(--font-sans)",
                          cursor: onOpen ? "pointer" : "default",
                        }}
                      >
                        <span style={{ minWidth: 0 }}>
                          <span style={{ fontSize: 14, color: "var(--ink)", lineHeight: 1.4, wordBreak: "break-word" }}>
                            {t.starred && <span title="Starred" style={{ color: "#c99a17", marginRight: 5 }}>★</span>}
                            {t.title}
                          </span>
                          {t.assignedTo ? (
                            <span className="faint" style={{ display: "block", fontSize: 11.5, marginTop: 2 }}>
                              Assigned to {t.assignedTo}
                            </span>
                          ) : t.assignedBy ? (
                            <span className="faint" style={{ display: "block", fontSize: 11.5, marginTop: 2 }}>
                              Task assigned by {t.assignedBy}
                            </span>
                          ) : null}
                        </span>
                      </button>

                      <span className="faint" style={{ fontSize: 13 }}>{t.deadline ?? "–"}</span>

                      {canEdit && onMove ? (
                        <select
                          value={t.status}
                          onChange={(e) => onMove(t.id, e.target.value as TaskStatus)}
                          title="Change status"
                          style={{
                            fontFamily: "var(--font-sans)", fontSize: 12.5, color: "var(--ink)", background: "var(--paper)",
                            border: "1px solid var(--line)", borderRadius: 7, padding: "5px 7px", outline: "none", maxWidth: "100%",
                          }}
                        >
                          {TASK_COLUMNS.map((c) => (
                            <option key={c.id} value={c.id}>{c.label}</option>
                          ))}
                        </select>
                      ) : (
                        <span className="faint" style={{ fontSize: 13 }}>{col.label}</span>
                      )}

                      {canEdit && onRemove ? (
                        <RowMenu
                          starred={t.starred}
                          onToggleStar={onToggleStar ? () => onToggleStar(t.id) : undefined}
                          onDelete={() => setConfirming(t)}
                        />
                      ) : (
                        <span />
                      )}
                    </Row>
                  ))}

                </div>
              </div>
            )}
          </div>
        );
      })}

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

/** The row's own "⋯": star it, or delete it. */
function RowMenu({
  starred,
  onToggleStar,
  onDelete,
}: {
  starred: boolean;
  onToggleStar?: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title="Task options"
        aria-label="Task options"
        style={{ background: "none", border: "none", cursor: "pointer", color: "var(--faint)", fontSize: 16, padding: 0, lineHeight: 1 }}
      >
        ⋯
      </button>
      {open && (
        <div
          style={{
            position: "absolute", top: "100%", right: 0, marginTop: 6, minWidth: 150, zIndex: 30,
            background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 10,
            boxShadow: "0 12px 30px rgba(23,21,15,.14)", overflow: "hidden",
          }}
        >
          {onToggleStar && (
            <>
              <button
                type="button"
                onClick={() => { setOpen(false); onToggleStar(); }}
                style={{
                  display: "block", width: "100%", textAlign: "left", background: "none", border: "none",
                  cursor: "pointer", padding: "10px 14px", fontFamily: "var(--font-sans)", fontSize: 13.5, color: "var(--ink)",
                }}
              >
                {starred ? "Remove star" : "Add star"}
              </button>
              <div style={{ height: 1, background: "var(--line)" }} />
            </>
          )}
          <button
            type="button"
            onClick={() => { setOpen(false); onDelete(); }}
            style={{
              display: "block", width: "100%", textAlign: "left", background: "none", border: "none",
              cursor: "pointer", padding: "10px 14px", fontFamily: "var(--font-sans)", fontSize: 13.5, color: "var(--err)",
            }}
          >
            Delete task
          </button>
        </div>
      )}
    </div>
  );
}

/** One grid line. The header repeats per group, as in a spreadsheet. */
function Row({ header = false, children }: { header?: boolean; children: React.ReactNode }) {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "minmax(0,1fr) 110px 132px 22px",
        gap: 12,
        alignItems: header ? "center" : "start",
        padding: header ? "0 0 7px" : "10px 0",
        borderBottom: "1px solid var(--line)",
        ...(header
          ? { fontSize: 11, letterSpacing: ".1em", textTransform: "uppercase" as const, color: "var(--faint)", fontWeight: 600 }
          : {}),
      }}
    >
      {children}
    </div>
  );
}

function StatusPill({ col }: { col: (typeof TASK_COLUMNS)[number] }) {
  return (
    <span
      style={{
        display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 10px", borderRadius: 7,
        fontSize: 10.5, letterSpacing: ".12em", textTransform: "uppercase", fontWeight: 700,
        background: col.filled ? col.dot : "var(--panel)",
        color: col.filled ? "#fff" : "var(--soft)",
        border: col.filled ? "none" : "1px solid var(--line)",
      }}
    >
      {!col.filled && <span style={{ width: 7, height: 7, borderRadius: "50%", background: col.dot }} />}
      {col.filled && <span style={{ fontSize: 11, lineHeight: 1 }}>✓</span>}
      {col.label}
    </span>
  );
}

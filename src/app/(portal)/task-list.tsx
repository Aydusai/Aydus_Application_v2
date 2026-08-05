"use client";

import React, { useState } from "react";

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
  onStartAdd,
  renderComposer,
  emptyGroups = false,
}: {
  tasks: ListTask[];
  canEdit?: boolean;
  onOpen?: (id: string) => void;
  onMove?: (id: string, status: TaskStatus) => void;
  onRemove?: (id: string) => void;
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
                        <StatusMark col={col} />
                        <span style={{ minWidth: 0 }}>
                          <span style={{ fontSize: 14, color: "var(--ink)", lineHeight: 1.4, wordBreak: "break-word" }}>{t.title}</span>
                          {t.assignedBy && (
                            <span className="faint" style={{ display: "block", fontSize: 11.5, marginTop: 2 }}>
                              Task assigned by {t.assignedBy}
                            </span>
                          )}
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
                        <button
                          type="button"
                          onClick={() => onRemove(t.id)}
                          title="Delete task"
                          style={{ background: "none", border: "none", cursor: "pointer", color: "var(--faint)", fontSize: 14, padding: 0, lineHeight: 1 }}
                        >
                          ✕
                        </button>
                      ) : (
                        <span />
                      )}
                    </Row>
                  ))}

                  {showAdd && (
                    <div style={{ padding: "9px 0 2px" }}>
                      {renderComposer!(col.id, true) ?? (
                        <button
                          type="button"
                          onClick={() => onStartAdd!(col.id)}
                          style={{
                            background: "none", border: "none", cursor: "pointer", color: "var(--faint)",
                            fontFamily: "var(--font-sans)", fontSize: 13, padding: "4px 0", display: "flex", alignItems: "center", gap: 8,
                          }}
                        >
                          <span style={{ fontSize: 15, lineHeight: 1 }}>+</span> Add Task
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })}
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

/** The circle at the head of a row — hollow while open, ticked when done. */
function StatusMark({ col }: { col: (typeof TASK_COLUMNS)[number] }) {
  if (col.filled) {
    return (
      <span
        style={{
          width: 15, height: 15, borderRadius: "50%", background: col.dot, color: "#fff", flexShrink: 0,
          display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 9.5, marginTop: 2,
        }}
      >
        ✓
      </span>
    );
  }
  return (
    <span
      style={{
        width: 15, height: 15, borderRadius: "50%", border: `1.5px dashed ${col.dot}`, flexShrink: 0, marginTop: 2,
      }}
    />
  );
}

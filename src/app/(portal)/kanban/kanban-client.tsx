"use client";

import { useState, useEffect, useTransition, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  addTaskAction, deleteTaskAction, moveTaskAction, setTaskDescriptionAction,
  setTaskDeadlineAction, renameTaskAction, toggleTaskStarAction,
  reorderTasksAction, setTaskProbabilityAction,
} from "@/app/actions";

import { TaskList, TASK_COLUMNS, type TaskStatus } from "../task-list";
import { ConfirmDialog } from "../confirm";
import { DatePicker } from "../timeoff/timeoff-client";
import { PillSelect } from "../pill";

export type { TaskStatus };

export interface BoardTask {
  id: string;
  title: string;
  status: TaskStatus;
  description: string | null;
  deadline: string | null;
  deadlineISO: string | null;
  assignedBy: string | null;
  starred: boolean;
  isAssigned: boolean;
  probability: number;
}

const COLUMNS = TASK_COLUMNS;
const VIEW_KEY = "aydus.kanban.view";

// ── Week helpers (Mon–Sat work week) ─────────────────────────────────────────

function weekMonday(isoDate: string): string {
  const d = new Date(isoDate + "T00:00:00Z");
  const dow = d.getUTCDay(); // 0=Sun
  const offset = dow === 0 ? -6 : 1 - dow;
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

function weekLabel(mondayISO: string): string {
  const mon = new Date(mondayISO + "T00:00:00Z");
  const sat = new Date(mon);
  sat.setUTCDate(sat.getUTCDate() + 5); // Mon + 5 = Sat
  const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const d1 = mon.getUTCDate(), m1 = MONTHS[mon.getUTCMonth()], y1 = mon.getUTCFullYear();
  const d2 = sat.getUTCDate(), m2 = MONTHS[sat.getUTCMonth()], y2 = sat.getUTCFullYear();
  if (y1 !== y2) return `${d1} ${m1} ${y1} – ${d2} ${m2} ${y2}`;
  if (m1 !== m2) return `${d1} ${m1} – ${d2} ${m2} ${y1}`;
  return `${d1} – ${d2} ${m1} ${y1}`;
}

function isoToday(): string {
  return new Date().toISOString().slice(0, 10);
}

// ─────────────────────────────────────────────────────────────────────────────

export function BoardView({
  boardId,
  boardName,
  isPersonal,
  canEdit,
  tasks: incoming,
}: {
  boardId: string;
  boardName: string;
  isPersonal: boolean;
  isMyOwnBoard: boolean;
  canEdit: boolean;
  tasks: BoardTask[];
}) {
  const router = useRouter();
  const [, startT] = useTransition();
  const [tasks, setTasks] = useState<BoardTask[]>(incoming);
  const [drafts, setDrafts] = useState<Record<TaskStatus, string>>({ NOT_STARTED: "", IN_PROGRESS: "", COMPLETE: "" });
  const [dueDrafts, setDueDrafts] = useState<Record<TaskStatus, string>>({ NOT_STARTED: "", IN_PROGRESS: "", COMPLETE: "" });
  const [addingCol, setAddingCol] = useState<TaskStatus | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overCol, setOverCol] = useState<TaskStatus | null>(null);
  const [detail, setDetail] = useState<BoardTask | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [menuTaskId, setMenuTaskId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<BoardTask | null>(null);
  const [view, setView] = useState<"BOARD" | "LIST">("LIST");

  // Weekly Goals state
  const [weeklyMode, setWeeklyMode] = useState(false);
  const [weekDropOpen, setWeekDropOpen] = useState(false);
  const [selectedWeek, setSelectedWeek] = useState<string | null>(null); // null = all weeks
  const weekDropRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const v = localStorage.getItem(VIEW_KEY);
      if (v === "BOARD" || v === "LIST") setView(v as "BOARD" | "LIST");
    } catch { /* private browsing */ }
  }, []);

  function chooseView(v: "BOARD" | "LIST") {
    setView(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* private browsing */ }
  }

  const sig = incoming.map((t) => `${t.id}:${t.status}:${t.title}:${t.description ?? ""}:${t.probability}`).join("|");
  useEffect(() => { setTasks(incoming); }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!menuTaskId) return;
    const close = () => setMenuTaskId(null);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [menuTaskId]);

  // Close week dropdown on outside click
  useEffect(() => {
    if (!weekDropOpen) return;
    const close = (e: MouseEvent) => {
      if (weekDropRef.current && !weekDropRef.current.contains(e.target as Node)) setWeekDropOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [weekDropOpen]);

  function commitAdd(status: TaskStatus, keepOpen: boolean) {
    const title = (drafts[status] || "").trim();
    const due = dueDrafts[status] || "";
    if (!keepOpen) setAddingCol(null);
    if (!title) return;
    setDrafts((d) => ({ ...d, [status]: "" }));
    setDueDrafts((d) => ({ ...d, [status]: "" }));
    startT(async () => {
      const res = await addTaskAction(boardId, title, status, due);
      if (!res.ok) {
        setDrafts((d) => ({ ...d, [status]: title }));
        setDueDrafts((d) => ({ ...d, [status]: due }));
        alert(res.message || "Couldn't add that task.");
      } else router.refresh();
    });
  }

  function renderComposer(status: TaskStatus, row = false) {
    if (!canEdit || addingCol !== status) return null;
    const cancel = () => { setDrafts((d) => ({ ...d, [status]: "" })); setDueDrafts((d) => ({ ...d, [status]: "" })); setAddingCol(null); };
    return (
      <form
        onSubmit={(e) => { e.preventDefault(); commitAdd(status, true); }}
        onKeyDown={(e) => { if (e.key === "Escape") cancel(); }}
        style={{ display: "flex", gap: 8, flexWrap: row ? "nowrap" : "wrap", padding: row ? "0 0 0 8px" : "0 14px 8px" }}
      >
        <input
          autoFocus
          value={drafts[status]}
          onChange={(e) => setDrafts((d) => ({ ...d, [status]: e.target.value }))}
          placeholder="Task name"
          style={{ ...inlineInput, flex: 1 }}
        />
        <input
          type="date"
          value={dueDrafts[status]}
          onChange={(e) => setDueDrafts((d) => ({ ...d, [status]: e.target.value }))}
          style={{ ...inlineInput, fontSize: 12.5, width: row ? 150 : undefined, flexShrink: 0, color: dueDrafts[status] ? "var(--ink)" : "var(--faint)" }}
        />
        <button type="submit" style={{ ...inlineInput, width: "auto", background: "var(--ink)", color: "var(--paper)", cursor: "pointer" }}>Add</button>
        <button type="button" onClick={cancel} style={{ ...inlineInput, width: "auto", cursor: "pointer" }}>✕</button>
      </form>
    );
  }

  function startRename(t: BoardTask) { setEditingId(t.id); setEditTitle(t.title); }
  function commitRename() {
    const id = editingId;
    if (!id) return;
    const title = editTitle.trim();
    setEditingId(null);
    const orig = tasks.find((x) => x.id === id);
    if (!title || (orig && orig.title === title)) return;
    setTasks((prev) => prev.map((x) => (x.id === id ? { ...x, title } : x)));
    startT(async () => {
      const res = await renameTaskAction(id, title);
      if (!res.ok) { setTasks(incoming); alert(res.message || "Couldn't rename that task."); }
      else router.refresh();
    });
  }

  function toggleStar(id: string) {
    startT(async () => {
      const res = await toggleTaskStarAction(id);
      if (!res.ok) alert(res.message || "Couldn't change the star.");
      else router.refresh();
    });
  }

  function removeTask(id: string) {
    setTasks((prev) => prev.filter((t) => t.id !== id));
    startT(async () => {
      const res = await deleteTaskAction(id);
      if (!res.ok) { setTasks(incoming); alert(res.message || "Couldn't remove that task."); }
      else router.refresh();
    });
  }

  function moveTask(id: string, status: TaskStatus) {
    const t = tasks.find((x) => x.id === id);
    if (!t || t.status === status) return;
    setTasks((prev) => [...prev.filter((x) => x.id !== id), { ...t, status }]);
    startT(async () => {
      const res = await moveTaskAction(id, status);
      if (!res.ok) { setTasks(incoming); alert(res.message || "Couldn't move that task."); }
      else router.refresh();
    });
  }

  function handleReorder(status: TaskStatus, orderedIds: string[]) {
    // Optimistically reorder the local copy.
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const reordered = orderedIds.map((id) => byId.get(id)).filter(Boolean) as BoardTask[];
    const others = tasks.filter((t) => t.status !== status);
    setTasks([...others, ...reordered]);
    startT(async () => {
      const res = await reorderTasksAction(boardId, orderedIds);
      if (!res.ok) { setTasks(incoming); alert(res.message || "Couldn't reorder."); }
      else router.refresh();
    });
  }

  // ── Stat counts ────────────────────────────────────────────────────────────
  const nsCount = tasks.filter((t) => t.status === "NOT_STARTED").length;
  const ipCount = tasks.filter((t) => t.status === "IN_PROGRESS").length;
  const doneCount = tasks.filter((t) => t.status === "COMPLETE").length;

  // ── Weekly Goals ───────────────────────────────────────────────────────────
  // Gather all Mon keys for weeks where at least one task has a deadline.
  const weekKeys = [...new Set(
    tasks.filter((t) => t.deadlineISO).map((t) => weekMonday(t.deadlineISO!))
  )].sort();

  // Tasks shown in weekly goals view — filtered to a specific week if selected.
  const todayMonday = weekMonday(isoToday());
  const weeklyTasks = weeklyMode
    ? tasks.filter((t) => {
        if (!t.deadlineISO) return false;
        if (!selectedWeek) return true; // "all weeks"
        return weekMonday(t.deadlineISO) === selectedWeek;
      })
    : [];

  return (
    <div className="full-bleed">
      {/* ── Row 1: board name + Weekly Goals + view toggle ── */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, flexWrap: "wrap", marginBottom: 14 }}>
        <h1 style={{ fontSize: "clamp(28px,4.5vw,40px)", margin: 0 }}>{boardName}</h1>

        {/* Weekly Goals button — center */}
        <div ref={weekDropRef} style={{ position: "relative" }}>
          <button
            type="button"
            onClick={() => {
              if (!weeklyMode) {
                setWeeklyMode(true);
                // Default to current week if it has tasks, otherwise null (all)
                setSelectedWeek(weekKeys.includes(todayMonday) ? todayMonday : (weekKeys[0] ?? null));
              } else {
                setWeekDropOpen((v) => !v);
              }
            }}
            style={{
              display: "inline-flex", alignItems: "center", gap: 7,
              fontFamily: "var(--font-sans)", fontSize: 13, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase",
              padding: "9px 16px", borderRadius: 999, cursor: "pointer",
              background: weeklyMode ? "var(--ink)" : "var(--sheet)",
              color: weeklyMode ? "var(--paper)" : "var(--ink)",
              border: weeklyMode ? "1.5px solid var(--ink)" : "1.5px solid var(--line)",
            }}
          >
            Weekly Goals
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>

          {weeklyMode && weekDropOpen && (
            <div style={{ position: "absolute", top: "calc(100% + 8px)", left: "50%", transform: "translateX(-50%)", zIndex: 50, minWidth: 220, background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 12, boxShadow: "0 14px 34px rgba(23,21,15,.13)", overflow: "hidden" }}>
              <button
                type="button"
                onClick={() => { setWeeklyMode(false); setWeekDropOpen(false); setSelectedWeek(null); }}
                style={{ ...dropItem, color: "var(--soft)", borderBottom: "1px solid var(--line)" }}
              >
                ✕ Exit Weekly Goals
              </button>
              <button
                type="button"
                onClick={() => { setSelectedWeek(null); setWeekDropOpen(false); }}
                style={{ ...dropItem, fontWeight: selectedWeek === null ? 700 : 400 }}
              >
                All weeks
              </button>
              {weekKeys.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => { setSelectedWeek(key); setWeekDropOpen(false); }}
                  style={{ ...dropItem, fontWeight: selectedWeek === key ? 700 : 400, background: selectedWeek === key ? "var(--panel)" : "transparent" }}
                >
                  {weekLabel(key)}
                </button>
              ))}
              {weekKeys.length === 0 && (
                <div style={{ ...dropItem, color: "var(--faint)", cursor: "default" }}>No tasks with deadlines yet</div>
              )}
            </div>
          )}

          {weeklyMode && !weekDropOpen && (
            <button
              type="button"
              onClick={() => setWeekDropOpen(true)}
              style={{ position: "absolute", top: "calc(100% + 4px)", left: "50%", transform: "translateX(-50%)", fontSize: 11.5, color: "var(--soft)", background: "none", border: "none", cursor: "pointer", whiteSpace: "nowrap" }}
            >
              {selectedWeek ? weekLabel(selectedWeek) : "All weeks"} ▾
            </button>
          )}
        </div>

        {/* View toggle */}
        <div style={{ display: "inline-flex", border: "1px solid var(--line)", borderRadius: 9, overflow: "hidden" }}>
          <ViewTab label="Board" active={view === "BOARD"} onClick={() => chooseView("BOARD")} />
          <ViewTab label="List" active={view === "LIST"} onClick={() => chooseView("LIST")} />
        </div>
      </div>

      {/* ── Row 2: stat counts ── */}
      <div style={{ display: "flex", gap: 0, marginBottom: 24, borderRadius: 12, overflow: "hidden", border: "1px solid var(--line)" }}>
        {[
          { label: "Not started", count: nsCount, dot: "var(--soft)" },
          { label: "In Progress",  count: ipCount, dot: "var(--accent, #4b3fd6)" },
          { label: "Complete",     count: doneCount, dot: "var(--ok, #2f9e6b)" },
        ].map((s, i) => (
          <div key={s.label} style={{ flex: 1, padding: "14px 20px", textAlign: "center", borderLeft: i > 0 ? "1px solid var(--line)" : "none" }}>
            <div style={{ fontSize: 26, fontWeight: 700, lineHeight: 1.1 }}>{s.count}</div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, marginTop: 4 }}>
              <span style={{ width: 7, height: 7, borderRadius: "50%", background: s.dot, flexShrink: 0 }} />
              <span style={{ fontSize: 11.5, color: "var(--soft)", fontWeight: 600, letterSpacing: ".05em" }}>{s.label}</span>
            </div>
          </div>
        ))}
      </div>

      {/* ── Weekly Goals view ── */}
      {weeklyMode ? (
        <WeeklyGoalsTable
          tasks={weeklyTasks}
          canEdit={canEdit}
          onOpen={(id) => { const t = tasks.find((x) => x.id === id); if (t) setDetail(t); }}
          onMove={moveTask}
          onProbability={(id, p) => {
            setTasks((prev) => prev.map((t) => t.id === id ? { ...t, probability: p } : t));
            startT(async () => { await setTaskProbabilityAction(id, p); router.refresh(); });
          }}
          onDeadline={(id, date) => {
            startT(async () => { await setTaskDeadlineAction(id, date); router.refresh(); });
          }}
        />
      ) : view === "LIST" ? (
        <TaskList
          tasks={tasks.map((t) => ({
            id: t.id, title: t.title, status: t.status,
            deadline: t.deadline, deadlineISO: t.deadlineISO,
            assignedBy: t.assignedBy, starred: t.starred,
          }))}
          canEdit={canEdit}
          onOpen={(id) => { const t = tasks.find((x) => x.id === id); if (t) setDetail(t); }}
          onMove={moveTask}
          onRemove={removeTask}
          onToggleStar={toggleStar}
          onReorder={handleReorder}
          onDeadline={(id, date) => {
            startT(async () => {
              const res = await setTaskDeadlineAction(id, date);
              if (!res.ok) alert(res.message || "Couldn't set the deadline.");
              else router.refresh();
            });
          }}
          onStartAdd={(status) => { setAddingCol(status); setDrafts((d) => ({ ...d, [status]: "" })); setDueDrafts((d) => ({ ...d, [status]: "" })); }}
          renderComposer={renderComposer}
        />
      ) : (
        /* ── Board view ── */
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 18, alignItems: "start" }}>
          {COLUMNS.map((col) => {
            const colTasks = tasks.filter((t) => t.status === col.id);
            const isOver = Boolean(canEdit && dragId && overCol === col.id);
            return (
              <div
                key={col.id}
                className="card"
                onDragOver={(e) => { if (!canEdit || !dragId) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (overCol !== col.id) setOverCol(col.id); }}
                onDrop={(e) => { if (!canEdit) return; e.preventDefault(); const id = dragId; setOverCol(null); setDragId(null); if (id) moveTask(id, col.id); }}
                style={{ background: isOver ? "var(--panel)" : "var(--sheet)", padding: "16px 14px", minHeight: 320, display: "flex", flexDirection: "column", boxShadow: isOver ? "inset 0 0 0 1.5px var(--soft)" : undefined, transition: "background .15s ease" }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingBottom: 12, marginBottom: 14, borderBottom: "1px solid var(--line)" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ width: 8, height: 8, borderRadius: "50%", background: col.dot }} />
                    <h3 style={{ fontSize: 15, fontWeight: 600 }}>{col.label}</h3>
                    <span className="faint" style={{ fontSize: 13, fontWeight: 600 }}>{colTasks.length}</span>
                  </div>
                  {canEdit && (
                    <button
                      onClick={() => { setAddingCol((c) => (c === col.id ? null : col.id)); setDrafts((d) => ({ ...d, [col.id]: "" })); setDueDrafts((d) => ({ ...d, [col.id]: "" })); }}
                      title="Add a task"
                      style={{ background: "none", border: "none", cursor: "pointer", color: addingCol === col.id ? "var(--ink)" : "var(--soft)", fontSize: 20, lineHeight: 1, padding: "0 4px" }}
                    >
                      +
                    </button>
                  )}
                </div>

                <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 10 }}>
                  {renderComposer(col.id)}

                  {colTasks.length === 0 && addingCol !== col.id && (
                    <div style={{ padding: "22px 12px", textAlign: "center", color: "var(--faint)", fontSize: 13, border: "1px dashed var(--line)", borderRadius: "var(--radius)" }}>
                      Nothing here yet
                    </div>
                  )}

                  {colTasks.map((t) => {
                    const editing = editingId === t.id;
                    return (
                      <div
                        key={t.id}
                        draggable={canEdit && !editing}
                        onDragStart={(e) => { if (!canEdit || editing) return; setDragId(t.id); e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", t.id); } catch { /* noop */ } }}
                        onDragEnd={() => { setDragId(null); setOverCol(null); }}
                        onClick={() => { if (canEdit && !editing) setDetail(t); }}
                        style={{ background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 12, padding: "12px 12px", display: "flex", flexDirection: "column", gap: 8, cursor: canEdit && !editing ? "grab" : "default", opacity: dragId === t.id ? 0.4 : 1, transition: "opacity .12s ease" }}
                      >
                        <div>
                          {editing ? (
                            <input autoFocus value={editTitle} size={Math.max(editTitle.length + 1, 3)} onChange={(e) => setEditTitle(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commitRename(); } if (e.key === "Escape") setEditingId(null); }} onBlur={commitRename} onClick={(e) => e.stopPropagation()} style={renameInput} />
                          ) : (
                            <span onClick={(e) => { if (canEdit) { e.stopPropagation(); startRename(t); } }} title={canEdit ? "Click to rename" : undefined} style={{ fontSize: 14, color: "var(--ink)", lineHeight: 1.4, whiteSpace: "pre-wrap", wordBreak: "break-word", cursor: canEdit ? "text" : "default" }}>
                              {t.title}
                            </span>
                          )}
                        </div>

                        {t.deadline && (
                          <div className="faint" style={{ fontSize: 11.5, display: "flex", alignItems: "center", gap: 5 }}>
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
                            {t.deadline}
                          </div>
                        )}

                        {t.assignedBy && <div className="faint" style={{ fontSize: 11.5 }}>Assigned by {t.assignedBy}</div>}

                        {(canEdit || t.description) && (
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, minHeight: 20 }}>
                            {t.description ? <DescIndicator text={t.description} onOpen={() => setDetail(t)} /> : <span />}
                            {canEdit && (
                              <div style={{ position: "relative" }}>
                                <button onClick={(e) => { e.stopPropagation(); setMenuTaskId(menuTaskId === t.id ? null : t.id); }} title="Task options" style={{ background: "none", border: "none", cursor: "pointer", color: "var(--faint)", fontSize: 16, lineHeight: 1, padding: "0 2px" }}>⋯</button>
                                {menuTaskId === t.id && (
                                  <div onClick={(e) => e.stopPropagation()} style={{ position: "absolute", top: "100%", right: 0, marginTop: 6, background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 10, boxShadow: "0 12px 30px rgba(23,21,15,.14)", zIndex: 30, minWidth: 178, overflow: "hidden" }}>
                                    <button onClick={() => { setMenuTaskId(null); toggleStar(t.id); }} style={menuItemStyle}>{t.starred ? "Remove star" : "Add star"}</button>
                                    <div style={{ height: 1, background: "var(--line)" }} />
                                    {COLUMNS.filter((c) => c.id !== t.status).map((c) => (
                                      <button key={c.id} onClick={() => { setMenuTaskId(null); moveTask(t.id, c.id); }} style={menuItemStyle}>Move to {c.label}</button>
                                    ))}
                                    <div style={{ height: 1, background: "var(--line)" }} />
                                    <button onClick={() => { setMenuTaskId(null); setConfirming(t); }} style={{ ...menuItemStyle, color: "var(--err)" }}>Delete task</button>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {detail && <TaskDetailModal task={detail} canEdit={canEdit} onClose={() => setDetail(null)} />}
      {confirming && (
        <ConfirmDialog
          title="Delete this task?"
          body={<>"{confirming.title}" will be removed from the board. This can't be undone.</>}
          confirmLabel="Delete task"
          onCancel={() => setConfirming(null)}
          onConfirm={() => { removeTask(confirming.id); setConfirming(null); }}
        />
      )}
    </div>
  );
}

// ── Weekly Goals Table ────────────────────────────────────────────────────────

const WG_HEADINGS = ["Task", "Description", "Assigned", "Deadline", "Status", "Probability (0–10)", ""];
const WG_WIDTHS = [200, 200, 130, 120, 130, 150, 40];

function WeeklyGoalsTable({
  tasks, canEdit, onOpen, onMove, onProbability, onDeadline,
}: {
  tasks: BoardTask[];
  canEdit: boolean;
  onOpen: (id: string) => void;
  onMove: (id: string, status: TaskStatus) => void;
  onProbability: (id: string, p: number) => void;
  onDeadline: (id: string, date: string) => void;
}) {
  const STATUS_OPTIONS = [
    { value: "NOT_STARTED", label: "Not started", tone: "blue" as const },
    { value: "IN_PROGRESS", label: "In Progress", tone: "amber" as const },
    { value: "COMPLETE", label: "Complete", tone: "green" as const },
  ];
  const sorted = [...tasks].sort((a, b) => {
    const order = { NOT_STARTED: 0, IN_PROGRESS: 1, COMPLETE: 2 };
    return order[a.status] - order[b.status];
  });

  if (sorted.length === 0) {
    return (
      <div className="card" style={{ padding: "38px 26px", textAlign: "center" }}>
        <p className="serif muted" style={{ fontSize: 17, margin: 0 }}>No tasks with deadlines in this week.</p>
      </div>
    );
  }

  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed", minWidth: WG_WIDTHS.reduce((a, b) => a + b, 0) }}>
        <colgroup>{WG_WIDTHS.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
        <thead>
          <tr>
            {WG_HEADINGS.map((h, i) => (
              <th key={i} style={{ textAlign: "left", padding: "0 12px 12px 0", fontSize: 10.5, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--soft)", fontWeight: 700, whiteSpace: "nowrap" }}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((t, i) => (
            <WeeklyGoalRow
              key={t.id}
              task={t}
              canEdit={canEdit}
              last={i === sorted.length - 1}
              statusOptions={STATUS_OPTIONS}
              onOpen={onOpen}
              onMove={onMove}
              onProbability={onProbability}
              onDeadline={onDeadline}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function WeeklyGoalRow({
  task, canEdit, last, statusOptions, onOpen, onMove, onProbability, onDeadline,
}: {
  task: BoardTask;
  canEdit: boolean;
  last: boolean;
  statusOptions: { value: string; label: string; tone: "blue" | "amber" | "green" }[];
  onOpen: (id: string) => void;
  onMove: (id: string, status: TaskStatus) => void;
  onProbability: (id: string, p: number) => void;
  onDeadline: (id: string, date: string) => void;
}) {
  const [editingDeadline, setEditingDeadline] = useState(false);
  const [probDraft, setProbDraft] = useState(String(task.probability));
  const done = task.status === "COMPLETE";

  useEffect(() => { setProbDraft(String(task.probability)); }, [task.probability]);

  function commitProb() {
    const n = Math.min(10, Math.max(0, Math.round(parseFloat(probDraft))));
    if (Number.isNaN(n)) { setProbDraft(String(task.probability)); return; }
    setProbDraft(String(n));
    if (n !== task.probability) onProbability(task.id, n);
  }

  const wgTd: React.CSSProperties = { padding: "9px 12px 9px 0", fontSize: 13.5, verticalAlign: "middle", borderBottom: last ? "none" : "1px solid var(--line)" };
  const plain: React.CSSProperties = { background: "none", border: 0, padding: "1px 0", cursor: "pointer", fontFamily: "var(--font-sans)", fontSize: 13.5, lineHeight: 1.5, color: "var(--ink)", minWidth: 0, display: "block" };
  return (
    <tr className={done ? "data-row-done" : ""} style={{ borderBottom: last ? "none" : "1px solid var(--line)" }}>
      <td style={{ ...wgTd, overflow: "hidden" }}>
        <button type="button" onClick={() => onOpen(task.id)} style={{ ...plain, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", width: "100%", textAlign: "left" }}>
          {task.title}
        </button>
      </td>
      <td style={{ ...wgTd, overflow: "hidden" }}>
        <span className="faint" style={{ fontSize: 12.5, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
          {task.description || "—"}
        </span>
      </td>
      <td style={{ ...wgTd, overflow: "hidden" }}>
        <span className="faint" style={{ fontSize: 12.5, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {task.assignedBy ?? "—"}
        </span>
      </td>
      <td style={wgTd}>
        {editingDeadline && canEdit ? (
          <DatePicker compact value={task.deadlineISO ?? ""} onChange={(v) => { setEditingDeadline(false); onDeadline(task.id, v); }} />
        ) : (
          <button type="button" disabled={!canEdit} onClick={() => setEditingDeadline(true)} style={{ ...plain, color: task.deadline ? "var(--ink)" : "var(--faint)" }}>
            {task.deadline ?? "—"}
          </button>
        )}
      </td>
      <td style={wgTd}>
        <PillSelect value={task.status} options={statusOptions} disabled={!canEdit} onChange={(v: string) => onMove(task.id, v as TaskStatus)} />
      </td>
      <td style={wgTd}>
        <input
          type="number"
          min={0}
          max={10}
          step={1}
          value={probDraft}
          onChange={(e) => setProbDraft(e.target.value)}
          onBlur={commitProb}
          placeholder="0"
          disabled={!canEdit}
          style={{ width: 70, fontFamily: "var(--font-sans)", fontSize: 13.5, padding: "6px 8px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--sheet)", color: "var(--ink)", outline: "none" }}
        />
      </td>
      <td style={wgTd} />
    </tr>
  );
}

// ── Shared UI ─────────────────────────────────────────────────────────────────

function ViewTab({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      style={{ border: "none", cursor: "pointer", fontFamily: "var(--font-sans)", fontSize: 12.5, fontWeight: 600, padding: "8px 16px", background: active ? "var(--ink)" : "var(--sheet)", color: active ? "var(--paper)" : "var(--soft)" }}
    >
      {label}
    </button>
  );
}

function DescIndicator({ text, onOpen }: { text: string; onOpen: () => void }) {
  const [show, setShow] = useState(false);
  const hasText = text.trim().length > 0;
  return (
    <span style={{ position: "relative", display: "inline-flex", alignItems: "center" }} onMouseEnter={() => setShow(true)} onMouseLeave={() => setShow(false)}>
      <button onClick={(e) => { e.stopPropagation(); onOpen(); }} title={hasText ? "Description" : "Add a description"}
        style={{ background: "none", border: "none", cursor: "pointer", padding: 0, display: "inline-flex", color: hasText ? "var(--soft)" : "var(--faint)" }}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="4" y1="7" x2="20" y2="7" /><line x1="4" y1="12" x2="16" y2="12" /><line x1="4" y1="17" x2="11" y2="17" /></svg>
      </button>
      {hasText && show && (
        <span style={{ position: "absolute", bottom: "calc(100% + 8px)", left: 0, zIndex: 40, width: 250, maxWidth: "72vw", background: "var(--sheet)", color: "var(--ink)", border: "1px solid var(--line)", borderRadius: 12, padding: "11px 13px", fontFamily: "var(--font-serif, Georgia, serif)", fontSize: 14, lineHeight: 1.5, whiteSpace: "pre-wrap", wordBreak: "break-word", maxHeight: 220, overflow: "auto", boxShadow: "0 14px 34px rgba(23,21,15,.14)", pointerEvents: "none" }}>
          {text}
        </span>
      )}
    </span>
  );
}

const inlineInput: React.CSSProperties = {
  width: "100%", fontFamily: "var(--font-sans)", fontSize: 14, color: "var(--ink)",
  padding: "8px 10px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--paper)", outline: "none",
};

const menuItemStyle: React.CSSProperties = {
  display: "block", width: "100%", textAlign: "left", background: "none", border: "none",
  cursor: "pointer", padding: "10px 14px", fontFamily: "var(--font-sans)", fontSize: 13.5, color: "var(--ink)",
};

const renameInput: React.CSSProperties = {
  maxWidth: "100%", fontFamily: "var(--font-sans)", fontSize: 14, color: "var(--ink)",
  padding: "4px 8px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--paper)", outline: "none",
};

const dropItem: React.CSSProperties = {
  display: "block", width: "100%", textAlign: "left", background: "transparent", border: "none",
  cursor: "pointer", padding: "11px 16px", fontFamily: "var(--font-sans)", fontSize: 13.5, color: "var(--ink)",
};

// ── Task Detail Modal ─────────────────────────────────────────────────────────

function TaskDetailModal({ task, canEdit, onClose }: { task: BoardTask; canEdit: boolean; onClose: () => void }) {
  const router = useRouter();
  const [pending, startT] = useTransition();
  const [desc, setDesc] = useState(task.description ?? "");
  const [due, setDue] = useState(task.deadlineISO ?? "");

  function save() {
    startT(async () => {
      await Promise.all([
        setTaskDescriptionAction(task.id, desc),
        setTaskDeadlineAction(task.id, due),
      ]);
      router.refresh();
      onClose();
    });
  }

  return (
    <>
      <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.32)", zIndex: 60, backdropFilter: "blur(2px)" }} />
      <div style={{ position: "fixed", top: "50%", left: "50%", transform: "translate(-50%,-50%)", zIndex: 61, width: "min(540px, 94vw)", background: "var(--sheet)", borderRadius: 18, padding: "28px 28px 24px", boxShadow: "0 28px 64px rgba(23,21,15,.22)" }}>
        <h2 style={{ margin: "0 0 18px", fontSize: 20, fontWeight: 700 }}>{task.title}</h2>
        <label style={{ display: "block", fontSize: 11.5, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--soft)", fontWeight: 700, marginBottom: 6 }}>Description</label>
        <textarea
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
          disabled={!canEdit || pending}
          placeholder={canEdit ? "Add a description…" : "No description."}
          rows={5}
          style={{ width: "100%", resize: "vertical", fontFamily: "var(--font-serif, Georgia, serif)", fontSize: 14, lineHeight: 1.6, padding: "10px 12px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--paper)", color: "var(--ink)", outline: "none", boxSizing: "border-box" }}
        />
        <div style={{ marginTop: 14 }}>
          <label style={{ display: "block", fontSize: 11.5, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--soft)", fontWeight: 700, marginBottom: 6 }}>Deadline</label>
          <DatePicker value={due} onChange={(v) => setDue(v)} disabled={!canEdit || pending} />
        </div>
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 22 }}>
          <button onClick={onClose} style={{ fontFamily: "var(--font-sans)", fontSize: 13.5, padding: "9px 18px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--sheet)", cursor: "pointer", color: "var(--soft)" }}>Cancel</button>
          {canEdit && (
            <button onClick={save} disabled={pending} style={{ fontFamily: "var(--font-sans)", fontSize: 13.5, padding: "9px 18px", borderRadius: 10, border: "none", background: "var(--ink)", color: "var(--paper)", cursor: "pointer", opacity: pending ? 0.6 : 1 }}>Save</button>
          )}
        </div>
      </div>
    </>
  );
}

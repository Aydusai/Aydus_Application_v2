"use client";

import { useState, useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  addTaskAction, addWeeklyGoalAction, deleteTaskAction, moveTaskAction,
  setTaskDescriptionAction, setTaskDeadlineAction, renameTaskAction,
  toggleTaskStarAction, reorderTasksAction, setTaskProbabilityAction,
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
  isWeeklyGoal: boolean;
  weekOf: string | null; // ISO "YYYY-MM-DD" of Monday
}

const COLUMNS = TASK_COLUMNS;
const VIEW_KEY = "aydus.kanban.view";

// ── Week helpers (Mon–Sat) ────────────────────────────────────────────────────

function toWeekMonday(isoDate: string): string {
  const d = new Date(isoDate + "T00:00:00Z");
  const dow = d.getUTCDay();
  const offset = dow === 0 ? -6 : 1 - dow;
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

function weekLabel(mondayISO: string): string {
  const mon = new Date(mondayISO + "T00:00:00Z");
  const sat = new Date(mon);
  sat.setUTCDate(sat.getUTCDate() + 5);
  const M = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const d1 = mon.getUTCDate(), m1 = M[mon.getUTCMonth()], y1 = mon.getUTCFullYear();
  const d2 = sat.getUTCDate(), m2 = M[sat.getUTCMonth()], y2 = sat.getUTCFullYear();
  if (y1 !== y2) return `${d1} ${m1} ${y1} – ${d2} ${m2} ${y2}`;
  if (m1 !== m2) return `${d1} ${m1} – ${d2} ${m2} ${y1}`;
  return `${d1} – ${d2} ${m1} ${y1}`;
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

  // Weekly Goals toggle
  const [weeklyMode, setWeeklyMode] = useState(false);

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

  const sig = incoming.map((t) => `${t.id}:${t.status}:${t.title}:${t.probability}:${t.weekOf}`).join("|");
  useEffect(() => { setTasks(incoming); }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!menuTaskId) return;
    const close = () => setMenuTaskId(null);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [menuTaskId]);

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
      <form onSubmit={(e) => { e.preventDefault(); commitAdd(status, true); }} onKeyDown={(e) => { if (e.key === "Escape") cancel(); }}
        style={{ display: "flex", gap: 8, flexWrap: row ? "nowrap" : "wrap", padding: row ? "0 0 0 8px" : "0 14px 8px" }}>
        <input autoFocus value={drafts[status]} onChange={(e) => setDrafts((d) => ({ ...d, [status]: e.target.value }))} placeholder="Task name" style={{ ...inlineInput, flex: 1 }} />
        <input type="date" value={dueDrafts[status]} onChange={(e) => setDueDrafts((d) => ({ ...d, [status]: e.target.value }))} style={{ ...inlineInput, fontSize: 12.5, width: row ? 150 : undefined, flexShrink: 0 }} />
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
      if (!res.ok) { setTasks(incoming); alert(res.message || "Couldn't rename."); }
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
      if (!res.ok) { setTasks(incoming); alert(res.message || "Couldn't move."); }
      else router.refresh();
    });
  }

  function handleReorder(status: TaskStatus, orderedIds: string[]) {
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const reordered = orderedIds.map((id) => byId.get(id)).filter(Boolean) as BoardTask[];
    setTasks([...tasks.filter((t) => t.status !== status), ...reordered]);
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

  return (
    <div className="full-bleed">
      {/* ── Header row ── */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, flexWrap: "wrap", marginBottom: 14 }}>
        <h1 style={{ fontSize: "clamp(28px,4.5vw,40px)", margin: 0 }}>{boardName}</h1>

        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          {/* Weekly Goals toggle */}
          <button
            type="button"
            onClick={() => setWeeklyMode((v) => !v)}
            style={{
              display: "inline-flex", alignItems: "center", gap: 7,
              fontFamily: "var(--font-sans)", fontSize: 12.5, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase",
              padding: "9px 16px", borderRadius: 999, cursor: "pointer",
              background: weeklyMode ? "var(--ink)" : "var(--sheet)",
              color: weeklyMode ? "var(--paper)" : "var(--ink)",
              border: weeklyMode ? "1.5px solid var(--ink)" : "1.5px solid var(--line)",
              transition: "background .15s, color .15s",
            }}
          >
            Weekly Goals
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              {weeklyMode ? <path d="M18 15l-6-6-6 6" /> : <path d="M6 9l6 6 6-6" />}
            </svg>
          </button>

          {/* Board / List toggle (hidden in weekly goals mode) */}
          {!weeklyMode && (
            <div style={{ display: "inline-flex", border: "1px solid var(--line)", borderRadius: 9, overflow: "hidden" }}>
              <ViewTab label="Board" active={view === "BOARD"} onClick={() => chooseView("BOARD")} />
              <ViewTab label="List" active={view === "LIST"} onClick={() => chooseView("LIST")} />
            </div>
          )}
        </div>
      </div>

      {/* ── Stat bar ── */}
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
        <WeeklyGoalsView
          boardId={boardId}
          tasks={tasks}
          canEdit={canEdit}
          onOpen={(id) => { const t = tasks.find((x) => x.id === id); if (t) setDetail(t); }}
          onMove={moveTask}
          onRemove={removeTask}
          onProbability={(id, p) => {
            setTasks((prev) => prev.map((t) => t.id === id ? { ...t, probability: p } : t));
            startT(async () => { await setTaskProbabilityAction(id, p); router.refresh(); });
          }}
          onDeadline={(id, date) => { startT(async () => { await setTaskDeadlineAction(id, date); router.refresh(); }); }}
          onAdded={() => router.refresh()}
        />
      ) : view === "LIST" ? (
        /* ── List view ── */
        <TaskList
          tasks={tasks.map((t) => ({
            id: t.id, title: t.title, status: t.status,
            deadline: t.deadline, deadlineISO: t.deadlineISO,
            assignedBy: t.assignedBy, starred: t.starred,
            isWeeklyGoal: t.isWeeklyGoal,
          }))}
          canEdit={canEdit}
          onOpen={(id) => { const t = tasks.find((x) => x.id === id); if (t) setDetail(t); }}
          onMove={moveTask}
          onRemove={removeTask}
          onToggleStar={toggleStar}
          onReorder={handleReorder}
          onDeadline={(id, date) => { startT(async () => { const r = await setTaskDeadlineAction(id, date); if (!r.ok) alert(r.message || "Couldn't set deadline."); else router.refresh(); }); }}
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
              <div key={col.id} className="card"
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
                    <button onClick={() => { setAddingCol((c) => (c === col.id ? null : col.id)); setDrafts((d) => ({ ...d, [col.id]: "" })); setDueDrafts((d) => ({ ...d, [col.id]: "" })); }}
                      title="Add a task" style={{ background: "none", border: "none", cursor: "pointer", color: addingCol === col.id ? "var(--ink)" : "var(--soft)", fontSize: 20, lineHeight: 1, padding: "0 4px" }}>+</button>
                  )}
                </div>

                <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 10 }}>
                  {renderComposer(col.id)}
                  {colTasks.length === 0 && addingCol !== col.id && (
                    <div style={{ padding: "22px 12px", textAlign: "center", color: "var(--faint)", fontSize: 13, border: "1px dashed var(--line)", borderRadius: "var(--radius)" }}>Nothing here yet</div>
                  )}
                  {colTasks.map((t) => {
                    const editing = editingId === t.id;
                    return (
                      <div key={t.id}
                        draggable={canEdit && !editing}
                        onDragStart={(e) => { if (!canEdit || editing) return; setDragId(t.id); e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", t.id); } catch { /**/ } }}
                        onDragEnd={() => { setDragId(null); setOverCol(null); }}
                        onClick={() => { if (canEdit && !editing) setDetail(t); }}
                        style={{ background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 12, padding: "12px 12px", display: "flex", flexDirection: "column", gap: 8, cursor: canEdit && !editing ? "grab" : "default", opacity: dragId === t.id ? 0.4 : 1, transition: "opacity .12s ease" }}
                      >
                        <div>
                          {editing ? (
                            <input autoFocus value={editTitle} size={Math.max(editTitle.length + 1, 3)}
                              onChange={(e) => setEditTitle(e.target.value)}
                              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commitRename(); } if (e.key === "Escape") setEditingId(null); }}
                              onBlur={commitRename} onClick={(e) => e.stopPropagation()} style={renameInput} />
                          ) : (
                            <div style={{ display: "flex", alignItems: "flex-start", gap: 6 }}>
                              <span onClick={(e) => { if (canEdit) { e.stopPropagation(); startRename(t); } }}
                                style={{ fontSize: 14, color: "var(--ink)", lineHeight: 1.4, flex: 1, wordBreak: "break-word", cursor: canEdit ? "text" : "default" }}>
                                {t.title}
                              </span>
                              {t.isWeeklyGoal && (
                                <span style={{ flexShrink: 0, fontSize: 9.5, fontWeight: 700, letterSpacing: ".05em", padding: "2px 6px", borderRadius: 999, background: "var(--accent, #4b3fd6)", color: "#fff", whiteSpace: "nowrap", marginTop: 2 }}>
                                  WG
                                </span>
                              )}
                            </div>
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
                                <button onClick={(e) => { e.stopPropagation(); setMenuTaskId(menuTaskId === t.id ? null : t.id); }}
                                  title="Task options" style={{ background: "none", border: "none", cursor: "pointer", color: "var(--faint)", fontSize: 16, lineHeight: 1, padding: "0 2px" }}>⋯</button>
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
        <ConfirmDialog title="Delete this task?" body={<>"{confirming.title}" will be removed. This can't be undone.</>}
          confirmLabel="Delete task" onCancel={() => setConfirming(null)}
          onConfirm={() => { removeTask(confirming.id); setConfirming(null); }} />
      )}
    </div>
  );
}

// ── Weekly Goals View ─────────────────────────────────────────────────────────

function WeeklyGoalsView({
  boardId, tasks, canEdit, onOpen, onMove, onRemove, onProbability, onDeadline, onAdded,
}: {
  boardId: string;
  tasks: BoardTask[];
  canEdit: boolean;
  onOpen: (id: string) => void;
  onMove: (id: string, status: TaskStatus) => void;
  onRemove: (id: string) => void;
  onProbability: (id: string, p: number) => void;
  onDeadline: (id: string, date: string) => void;
  onAdded: () => void;
}) {
  const [, startT] = useTransition();
  const [adding, setAdding] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newWeek, setNewWeek] = useState(""); // any date in the week — we snap to Monday
  const [addErr, setAddErr] = useState("");

  const weeklyTasks = tasks.filter((t) => t.isWeeklyGoal);

  // Group by weekOf, sorted chronologically.
  const grouped = new Map<string, BoardTask[]>();
  for (const t of weeklyTasks) {
    const key = t.weekOf ?? "undated";
    const list = grouped.get(key) ?? [];
    list.push(t);
    grouped.set(key, list);
  }
  const weeks = [...grouped.keys()].sort();

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) { setAddErr("Enter a task name."); return; }
    if (!newWeek) { setAddErr("Pick a week."); return; }
    setAddErr("");
    const monday = toWeekMonday(newWeek);
    startT(async () => {
      const res = await addWeeklyGoalAction(boardId, title, monday);
      if (!res.ok) { setAddErr(res.message || "Couldn't add."); return; }
      setNewTitle("");
      setNewWeek("");
      setAdding(false);
      onAdded();
    });
  }

  const STATUS_OPTIONS = [
    { value: "NOT_STARTED", label: "Not started", tone: "blue" as const },
    { value: "IN_PROGRESS", label: "In Progress", tone: "amber" as const },
    { value: "COMPLETE", label: "Complete", tone: "green" as const },
  ];

  return (
    <div>
      {/* Add button / form */}
      {canEdit && (
        <div style={{ marginBottom: 24 }}>
          {!adding ? (
            <button type="button" onClick={() => setAdding(true)}
              style={{ display: "inline-flex", alignItems: "center", gap: 7, fontFamily: "var(--font-sans)", fontSize: 13.5, fontWeight: 600, padding: "10px 18px", borderRadius: 10, border: "1.5px dashed var(--line)", background: "transparent", color: "var(--soft)", cursor: "pointer" }}>
              + Add Weekly Goal
            </button>
          ) : (
            <form onSubmit={handleAdd} style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end", padding: "16px 18px", background: "var(--sheet)", borderRadius: 12, border: "1px solid var(--line)" }}>
              <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                <label style={labelStyle}>Task name</label>
                <input autoFocus value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="e.g. Complete Q3 report" style={formInput} />
              </div>
              <div style={{ flex: "0 0 180px" }}>
                <label style={labelStyle}>Week (pick any date in the week)</label>
                <input type="date" value={newWeek} onChange={(e) => setNewWeek(e.target.value)} style={formInput} />
                {newWeek && <div style={{ fontSize: 11.5, color: "var(--soft)", marginTop: 4 }}>Week: {weekLabel(toWeekMonday(newWeek))}</div>}
              </div>
              {addErr && <div style={{ width: "100%", fontSize: 12.5, color: "var(--err)" }}>{addErr}</div>}
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <button type="submit" style={{ fontFamily: "var(--font-sans)", fontSize: 13.5, fontWeight: 600, padding: "9px 18px", borderRadius: 9, border: "none", background: "var(--ink)", color: "var(--paper)", cursor: "pointer" }}>Add</button>
                <button type="button" onClick={() => { setAdding(false); setAddErr(""); setNewTitle(""); setNewWeek(""); }}
                  style={{ fontFamily: "var(--font-sans)", fontSize: 13.5, padding: "9px 14px", borderRadius: 9, border: "1px solid var(--line)", background: "var(--sheet)", color: "var(--soft)", cursor: "pointer" }}>Cancel</button>
              </div>
            </form>
          )}
        </div>
      )}

      {weeklyTasks.length === 0 && (
        <div className="card" style={{ padding: "48px 26px", textAlign: "center" }}>
          <p style={{ fontSize: 17, margin: "0 0 8px", fontWeight: 600 }}>No weekly goals yet.</p>
          <p className="faint" style={{ fontSize: 14, margin: 0 }}>
            {canEdit ? 'Use "+ Add Weekly Goal" above to assign goals to a week.' : "Weekly goals haven't been assigned yet."}
          </p>
        </div>
      )}

      {weeks.map((weekKey) => {
        const weekTasks = grouped.get(weekKey) ?? [];
        const label = weekKey === "undated" ? "No week assigned" : weekLabel(weekKey);
        return (
          <div key={weekKey} style={{ marginBottom: 36 }}>
            <div style={{ fontSize: 13, fontWeight: 800, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--soft)", marginBottom: 12, display: "flex", alignItems: "center", gap: 10 }}>
              <span>Week: {label}</span>
              <span style={{ fontWeight: 600, color: "var(--faint)", fontSize: 12 }}>{weekTasks.length} goal{weekTasks.length !== 1 ? "s" : ""}</span>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed", minWidth: 820 }}>
                <colgroup>
                  {[220, 200, 130, 120, 130, 160, 40].map((w, i) => <col key={i} style={{ width: w }} />)}
                </colgroup>
                <thead>
                  <tr>
                    {["Task", "Description", "Assigned by", "Deadline", "Status", "Probability (0–10)", ""].map((h, i) => (
                      <th key={i} style={{ textAlign: "left", padding: "0 12px 10px 0", fontSize: 10.5, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--soft)", fontWeight: 700, whiteSpace: "nowrap" }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {weekTasks.map((t, i) => (
                    <WGRow key={t.id} task={t} canEdit={canEdit} last={i === weekTasks.length - 1}
                      statusOptions={STATUS_OPTIONS} onOpen={onOpen} onMove={onMove} onRemove={onRemove}
                      onProbability={onProbability} onDeadline={onDeadline} />
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function WGRow({
  task, canEdit, last, statusOptions, onOpen, onMove, onRemove, onProbability, onDeadline,
}: {
  task: BoardTask;
  canEdit: boolean;
  last: boolean;
  statusOptions: { value: string; label: string; tone: "blue" | "amber" | "green" }[];
  onOpen: (id: string) => void;
  onMove: (id: string, status: TaskStatus) => void;
  onRemove: (id: string) => void;
  onProbability: (id: string, p: number) => void;
  onDeadline: (id: string, date: string) => void;
}) {
  const [editingDeadline, setEditingDeadline] = useState(false);
  const [probDraft, setProbDraft] = useState(String(task.probability));
  const [confirming, setConfirming] = useState(false);
  useEffect(() => { setProbDraft(String(task.probability)); }, [task.probability]);

  function commitProb() {
    const n = Math.min(10, Math.max(0, Math.round(parseFloat(probDraft))));
    if (Number.isNaN(n)) { setProbDraft(String(task.probability)); return; }
    setProbDraft(String(n));
    if (n !== task.probability) onProbability(task.id, n);
  }

  const cellSt: React.CSSProperties = { padding: "9px 12px 9px 0", fontSize: 13.5, verticalAlign: "middle", borderBottom: last ? "none" : "1px solid var(--line)" };
  const plain: React.CSSProperties = { background: "none", border: 0, padding: "1px 0", cursor: "pointer", fontFamily: "var(--font-sans)", fontSize: 13.5, lineHeight: 1.5, color: "var(--ink)", display: "block" };

  return (
    <>
      <tr className={task.status === "COMPLETE" ? "data-row-done" : ""}>
        <td style={{ ...cellSt, overflow: "hidden" }}>
          <button type="button" onClick={() => onOpen(task.id)} style={{ ...plain, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", width: "100%", textAlign: "left" }}>{task.title}</button>
        </td>
        <td style={{ ...cellSt, overflow: "hidden" }}>
          <span className="faint" style={{ fontSize: 12.5, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{task.description || "—"}</span>
        </td>
        <td style={{ ...cellSt, overflow: "hidden" }}>
          <span className="faint" style={{ fontSize: 12.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", display: "block" }}>{task.assignedBy ?? "—"}</span>
        </td>
        <td style={cellSt}>
          {editingDeadline && canEdit ? (
            <DatePicker compact value={task.deadlineISO ?? ""} onChange={(v) => { setEditingDeadline(false); onDeadline(task.id, v); }} />
          ) : (
            <button type="button" disabled={!canEdit} onClick={() => setEditingDeadline(true)} style={{ ...plain, color: task.deadline ? "var(--ink)" : "var(--faint)" }}>{task.deadline ?? "—"}</button>
          )}
        </td>
        <td style={cellSt}>
          <PillSelect value={task.status} options={statusOptions} disabled={!canEdit} onChange={(v) => onMove(task.id, v as TaskStatus)} />
        </td>
        <td style={cellSt}>
          <input type="number" min={0} max={10} step={1} value={probDraft}
            onChange={(e) => setProbDraft(e.target.value)} onBlur={commitProb}
            placeholder="0" disabled={!canEdit}
            style={{ width: 68, fontFamily: "var(--font-sans)", fontSize: 13.5, padding: "6px 8px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--sheet)", color: "var(--ink)", outline: "none" }} />
        </td>
        <td style={cellSt}>
          {canEdit && (
            <button type="button" onClick={() => setConfirming(true)} title="Delete goal"
              style={{ background: "none", border: 0, cursor: "pointer", color: "var(--faint)", fontSize: 13, padding: 0 }}>✕</button>
          )}
        </td>
      </tr>
      {confirming && (
        <tr>
          <td colSpan={7} style={{ padding: "0 0 8px" }}>
            <ConfirmDialog title="Delete this weekly goal?" body={<>"{task.title}" will be removed. This can't be undone.</>}
              confirmLabel="Delete" onCancel={() => setConfirming(false)} onConfirm={() => { setConfirming(false); onRemove(task.id); }} />
          </td>
        </tr>
      )}
    </>
  );
}

// ── Shared UI ─────────────────────────────────────────────────────────────────

function ViewTab({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      style={{ border: "none", cursor: "pointer", fontFamily: "var(--font-sans)", fontSize: 12.5, fontWeight: 600, padding: "8px 16px", background: active ? "var(--ink)" : "var(--sheet)", color: active ? "var(--paper)" : "var(--soft)" }}>
      {label}
    </button>
  );
}

function DescIndicator({ text, onOpen }: { text: string; onOpen: () => void }) {
  const [show, setShow] = useState(false);
  return (
    <span style={{ position: "relative", display: "inline-flex", alignItems: "center" }} onMouseEnter={() => setShow(true)} onMouseLeave={() => setShow(false)}>
      <button onClick={(e) => { e.stopPropagation(); onOpen(); }} title="Description"
        style={{ background: "none", border: "none", cursor: "pointer", padding: 0, display: "inline-flex", color: "var(--soft)" }}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="4" y1="7" x2="20" y2="7" /><line x1="4" y1="12" x2="16" y2="12" /><line x1="4" y1="17" x2="11" y2="17" /></svg>
      </button>
      {show && text.trim() && (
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

const labelStyle: React.CSSProperties = {
  display: "block", fontSize: 11, letterSpacing: ".12em", textTransform: "uppercase",
  color: "var(--soft)", fontWeight: 700, marginBottom: 5,
};

const formInput: React.CSSProperties = {
  width: "100%", fontFamily: "var(--font-sans)", fontSize: 14, color: "var(--ink)",
  padding: "9px 11px", borderRadius: 9, border: "1px solid var(--line)", background: "var(--paper)", outline: "none", boxSizing: "border-box",
};

// ── Task Detail Modal ─────────────────────────────────────────────────────────

function TaskDetailModal({ task, canEdit, onClose }: { task: BoardTask; canEdit: boolean; onClose: () => void }) {
  const router = useRouter();
  const [pending, startT] = useTransition();
  const [desc, setDesc] = useState(task.description ?? "");
  const [due, setDue] = useState(task.deadlineISO ?? "");

  function save() {
    startT(async () => {
      await Promise.all([setTaskDescriptionAction(task.id, desc), setTaskDeadlineAction(task.id, due)]);
      router.refresh();
      onClose();
    });
  }

  return (
    <>
      <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.32)", zIndex: 60, backdropFilter: "blur(2px)" }} />
      <div style={{ position: "fixed", top: "50%", left: "50%", transform: "translate(-50%,-50%)", zIndex: 61, width: "min(540px, 94vw)", background: "var(--sheet)", borderRadius: 18, padding: "28px 28px 24px", boxShadow: "0 28px 64px rgba(23,21,15,.22)" }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 10, marginBottom: 18 }}>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700, flex: 1 }}>{task.title}</h2>
          {task.isWeeklyGoal && <span style={{ flexShrink: 0, fontSize: 10, fontWeight: 700, padding: "3px 8px", borderRadius: 999, background: "var(--accent, #4b3fd6)", color: "#fff" }}>Weekly Goal</span>}
        </div>
        <label style={labelStyle}>Description</label>
        <textarea value={desc} onChange={(e) => setDesc(e.target.value)} disabled={!canEdit || pending}
          placeholder={canEdit ? "Add a description…" : "No description."} rows={5}
          style={{ width: "100%", resize: "vertical", fontFamily: "var(--font-serif, Georgia, serif)", fontSize: 14, lineHeight: 1.6, padding: "10px 12px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--paper)", color: "var(--ink)", outline: "none", boxSizing: "border-box" }} />
        <div style={{ marginTop: 14 }}>
          <label style={labelStyle}>Deadline</label>
          <DatePicker value={due} onChange={(v) => setDue(v)} disabled={!canEdit || pending} />
        </div>
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 22 }}>
          <button onClick={onClose} style={{ fontFamily: "var(--font-sans)", fontSize: 13.5, padding: "9px 18px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--sheet)", cursor: "pointer", color: "var(--soft)" }}>Cancel</button>
          {canEdit && <button onClick={save} disabled={pending} style={{ fontFamily: "var(--font-sans)", fontSize: 13.5, padding: "9px 18px", borderRadius: 10, border: "none", background: "var(--ink)", color: "var(--paper)", cursor: "pointer", opacity: pending ? 0.6 : 1 }}>Save</button>}
        </div>
      </div>
    </>
  );
}

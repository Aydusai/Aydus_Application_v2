"use client";

import { useState, useEffect, useRef, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  addTaskAction, addWeeklyGoalAction, deleteTaskAction, moveTaskAction,
  setTaskDescriptionAction, setTaskDeadlineAction, renameTaskAction,
  toggleTaskStarAction, reorderTasksAction, setTaskProbabilityAction,
  setWeeklyGoalCampaignAction,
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
  isSelfAssigned: boolean;
  probability: number;
  isWeeklyGoal: boolean;
  weekOf: string | null;
  campaignId: string | null;
}

export type Space = { id: string; label: string; kind: string };

const COLUMNS = TASK_COLUMNS;
const VIEW_KEY = "aydus.kanban.view";

// ── Week helpers ──────────────────────────────────────────────────────────────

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

function fmtDeadlineLabel(isoDate: string): string {
  const d = new Date(isoDate + "T00:00:00Z");
  const M = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  return `${d.getUTCDate()} ${M[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

// ─────────────────────────────────────────────────────────────────────────────

export function BoardView({
  boardId,
  boardName,
  isPersonal,
  canEdit,
  tasks: incoming,
  spaces,
}: {
  boardId: string;
  boardName: string;
  isPersonal: boolean;
  isMyOwnBoard: boolean;
  canEdit: boolean;
  tasks: BoardTask[];
  spaces: Space[];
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
  const [weeklyMode, setWeeklyMode] = useState(false);
  const [showStarred, setShowStarred] = useState(false);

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

  const sig = incoming.map((t) => `${t.id}:${t.status}:${t.title}:${t.probability}:${t.weekOf}:${t.campaignId}:${t.starred}:${t.description}:${t.deadlineISO}`).join("|");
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

  // Optimistic star toggle
  function toggleStar(id: string) {
    setTasks((prev) => prev.map((t) => t.id === id ? { ...t, starred: !t.starred } : t));
    startT(async () => {
      const res = await toggleTaskStarAction(id);
      if (!res.ok) {
        setTasks((prev) => prev.map((t) => t.id === id ? { ...t, starred: !t.starred } : t));
        alert(res.message || "Couldn't change the star.");
      } else router.refresh();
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
    setTasks((prev) => prev.map((x) => (x.id === id ? { ...x, status } : x)));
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

  function handleWGReorder(orderedIds: string[]) {
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const reordered = orderedIds.map((id) => byId.get(id)).filter(Boolean) as BoardTask[];
    const otherTasks = tasks.filter((t) => !orderedIds.includes(t.id));
    setTasks([...otherTasks, ...reordered]);
    startT(async () => {
      const res = await reorderTasksAction(boardId, orderedIds);
      if (!res.ok) { setTasks(incoming); alert(res.message || "Couldn't reorder."); }
      else router.refresh();
    });
  }

  // Optimistic update for task detail modal saves — cards update immediately
  function handleTaskUpdate(id: string, updates: Partial<BoardTask>) {
    setTasks((prev) => prev.map((t) => t.id === id ? { ...t, ...updates } : t));
    if (detail?.id === id) setDetail((d) => d ? { ...d, ...updates } : null);
  }

  const visibleTasks = showStarred ? tasks.filter((t) => t.starred) : tasks;
  const regularTasks = visibleTasks.filter((t) => !t.isWeeklyGoal);
  const boardListTasks = weeklyMode ? regularTasks : visibleTasks;

  const nsCount = tasks.filter((t) => t.status === "NOT_STARTED").length;
  const ipCount = tasks.filter((t) => t.status === "IN_PROGRESS").length;
  const doneCount = tasks.filter((t) => t.status === "COMPLETE").length;

  return (
    <div className="full-bleed">
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, flexWrap: "wrap", marginBottom: 14 }}>
        <h1 style={{ fontSize: "clamp(28px,4.5vw,40px)", margin: 0 }}>{boardName}</h1>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          {/* Weekly Goals toggle */}
          <button type="button" onClick={() => setWeeklyMode((v) => !v)}
            style={{ display: "inline-flex", alignItems: "center", gap: 7, fontFamily: "var(--font-sans)", fontSize: 12.5, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", padding: "9px 16px", borderRadius: 999, cursor: "pointer", background: weeklyMode ? "var(--ink)" : "var(--sheet)", color: weeklyMode ? "var(--paper)" : "var(--ink)", border: weeklyMode ? "1.5px solid var(--ink)" : "1.5px solid var(--line)", transition: "background .15s, color .15s" }}>
            Weekly Goals
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              {weeklyMode ? <path d="M18 15l-6-6-6 6" /> : <path d="M6 9l6 6 6-6" />}
            </svg>
          </button>

          {/* Starred filter */}
          <button type="button" onClick={() => setShowStarred((v) => !v)}
            style={{ display: "inline-flex", alignItems: "center", gap: 6, fontFamily: "var(--font-sans)", fontSize: 12.5, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", padding: "9px 16px", borderRadius: 999, cursor: "pointer", background: showStarred ? "#c99a17" : "var(--sheet)", color: showStarred ? "#fff" : "var(--ink)", border: showStarred ? "1.5px solid #c99a17" : "1.5px solid var(--line)", transition: "background .15s, color .15s" }}>
            ★ Starred
          </button>

          {/* Board / List — always visible */}
          <div style={{ display: "inline-flex", border: "1px solid var(--line)", borderRadius: 9, overflow: "hidden" }}>
            <ViewTab label="Board" active={view === "BOARD"} onClick={() => chooseView("BOARD")} />
            <ViewTab label="List" active={view === "LIST"} onClick={() => chooseView("LIST")} />
          </div>
        </div>
      </div>

      {/* Stat bar */}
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

      {/* Weekly Goals section — always shown above board/list when weeklyMode is ON */}
      {weeklyMode && (
        <WeeklyGoalsView
          view={view}
          boardId={boardId}
          tasks={showStarred ? tasks.filter((t) => t.isWeeklyGoal && t.starred) : tasks}
          canEdit={canEdit}
          spaces={spaces}
          onOpen={(id) => { const t = tasks.find((x) => x.id === id); if (t) setDetail(t); }}
          onMove={moveTask}
          onRemove={removeTask}
          onProbability={(id, p) => {
            setTasks((prev) => prev.map((t) => t.id === id ? { ...t, probability: p } : t));
            startT(async () => { await setTaskProbabilityAction(id, p); router.refresh(); });
          }}
          onDeadline={(id, date) => {
            const label = date ? fmtDeadlineLabel(date) : null;
            handleTaskUpdate(id, { deadlineISO: date || null, deadline: label, ...(date ? { weekOf: toWeekMonday(date) } : {}) });
            startT(async () => { await setTaskDeadlineAction(id, date); router.refresh(); });
          }}
          onCampaignChange={(id, campaignId) => {
            setTasks((prev) => prev.map((t) => t.id === id ? { ...t, campaignId } : t));
            startT(async () => { await setWeeklyGoalCampaignAction(id, campaignId); router.refresh(); });
          }}
          onRename={(id, title) => {
            setTasks((prev) => prev.map((t) => t.id === id ? { ...t, title } : t));
            startT(async () => { await renameTaskAction(id, title); router.refresh(); });
          }}
          onDescriptionSave={(id, desc) => {
            setTasks((prev) => prev.map((t) => t.id === id ? { ...t, description: desc } : t));
            startT(async () => { await setTaskDescriptionAction(id, desc); router.refresh(); });
          }}
          onReorder={handleWGReorder}
          onAdded={() => router.refresh()}
        />
      )}

      {!weeklyMode && renderMainView(boardListTasks)}

      {detail && (
        <TaskDetailModal
          task={detail}
          canEdit={canEdit}
          onClose={() => setDetail(null)}
          onUpdate={handleTaskUpdate}
        />
      )}
      {confirming && (
        <ConfirmDialog title="Delete this task?" body={<>&ldquo;{confirming.title}&rdquo; will be removed. This can&apos;t be undone.</>}
          confirmLabel="Delete task" onCancel={() => setConfirming(null)}
          onConfirm={() => { removeTask(confirming.id); setConfirming(null); }} />
      )}
    </div>
  );

  function renderMainView(filteredTasks: BoardTask[]) {
    if (view === "LIST") {
      return (
        <TaskList
          tasks={filteredTasks.map((t) => ({
            id: t.id, title: t.title, status: t.status,
            deadline: t.deadline, deadlineISO: t.deadlineISO,
            assignedBy: t.assignedBy, starred: t.starred,
            isWeeklyGoal: t.isWeeklyGoal,
            description: t.description,
          }))}
          canEdit={canEdit}
          onOpen={(id) => { const t = tasks.find((x) => x.id === id); if (t) setDetail(t); }}
          onMove={moveTask}
          onRemove={removeTask}
          onToggleStar={toggleStar}
          onReorder={handleReorder}
          onDeadline={(id, date) => { startT(async () => { await setTaskDeadlineAction(id, date); router.refresh(); }); }}
          onStartAdd={(status) => { setAddingCol(status); setDrafts((d) => ({ ...d, [status]: "" })); setDueDrafts((d) => ({ ...d, [status]: "" })); }}
          renderComposer={renderComposer}
        />
      );
    }

    // Board view
    return (
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 18, alignItems: "start" }}>
        {COLUMNS.map((col) => {
          const colTasks = filteredTasks.filter((t) => t.status === col.id);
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
                      <div style={{ display: "flex", alignItems: "flex-start", gap: 6 }}>
                        {canEdit && (
                          <button type="button" onClick={(e) => { e.stopPropagation(); toggleStar(t.id); }} title={t.starred ? "Remove star" : "Add star"}
                            style={{ background: "none", border: 0, cursor: "pointer", padding: 0, flexShrink: 0, fontSize: 14, lineHeight: 1, color: t.starred ? "#c99a17" : "var(--faint)", marginTop: 1 }}>
                            {t.starred ? "★" : "☆"}
                          </button>
                        )}
                        {!canEdit && t.starred && <span style={{ color: "#c99a17", flexShrink: 0, fontSize: 14 }}>★</span>}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          {editing ? (
                            <input autoFocus value={editTitle} size={Math.max(editTitle.length + 1, 3)}
                              onChange={(e) => setEditTitle(e.target.value)}
                              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commitRename(); } if (e.key === "Escape") setEditingId(null); }}
                              onBlur={commitRename} onClick={(e) => e.stopPropagation()} style={renameInput} />
                          ) : (
                            <div style={{ display: "flex", alignItems: "flex-start", gap: 5 }}>
                              <span onClick={(e) => { if (canEdit) { e.stopPropagation(); startRename(t); } }}
                                style={{ fontSize: 14, color: "var(--ink)", lineHeight: 1.4, flex: 1, wordBreak: "break-word", cursor: canEdit ? "text" : "default" }}>
                                {t.title}
                              </span>
                              {t.isWeeklyGoal && (
                                <span style={{ flexShrink: 0, fontSize: 9.5, fontWeight: 700, letterSpacing: ".05em", padding: "2px 6px", borderRadius: 999, background: "var(--accent, #4b3fd6)", color: "#fff", whiteSpace: "nowrap", marginTop: 2 }}>WG</span>
                              )}
                            </div>
                          )}
                        </div>
                        {canEdit && (
                          <div style={{ position: "relative", flexShrink: 0 }}>
                            <button onClick={(e) => { e.stopPropagation(); setMenuTaskId(menuTaskId === t.id ? null : t.id); }}
                              title="Task options" style={{ background: "none", border: "none", cursor: "pointer", color: "var(--faint)", fontSize: 16, lineHeight: 1, padding: "0 2px" }}>⋯</button>
                            {menuTaskId === t.id && (
                              <div onClick={(e) => e.stopPropagation()} style={{ position: "absolute", top: "100%", right: 0, marginTop: 6, background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 10, boxShadow: "0 12px 30px rgba(23,21,15,.14)", zIndex: 30, minWidth: 140, overflow: "hidden" }}>
                                <button onClick={() => { setMenuTaskId(null); setConfirming(t); }} style={{ ...menuItemStyle, color: "var(--err)" }}>Delete task</button>
                              </div>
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
                      {t.description && <DescIndicator text={t.description} onOpen={() => setDetail(t)} />}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    );
  }
}

// ── Weekly Goals View ─────────────────────────────────────────────────────────

const WG_STATUS_OPTIONS = [
  { value: "NOT_STARTED", label: "Not started", tone: "blue" as const },
  { value: "IN_PROGRESS", label: "In Progress", tone: "amber" as const },
  { value: "COMPLETE", label: "Complete", tone: "green" as const },
];

function WeeklyGoalsView({
  boardId, tasks, canEdit, spaces,
  onOpen, onMove, onRemove, onProbability, onDeadline, onCampaignChange, onRename, onDescriptionSave, onReorder, onAdded,
  view,
}: {
  view: "BOARD" | "LIST";
  boardId: string;
  tasks: BoardTask[];
  canEdit: boolean;
  spaces: Space[];
  onOpen: (id: string) => void;
  onMove: (id: string, status: TaskStatus) => void;
  onRemove: (id: string) => void;
  onProbability: (id: string, p: number) => void;
  onDeadline: (id: string, date: string) => void;
  onCampaignChange: (id: string, campaignId: string | null) => void;
  onRename: (id: string, title: string) => void;
  onDescriptionSave: (id: string, desc: string) => void;
  onReorder: (orderedIds: string[]) => void;
  onAdded: () => void;
}) {
  const [adding, startAdd] = useTransition();
  const [addingGoal, setAddingGoal] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDeadline, setNewDeadline] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newProb, setNewProb] = useState("0");
  const [addErr, setAddErr] = useState("");
  const [selectedWeeks, setSelectedWeeks] = useState<Set<string> | null>(null);
  const [weekDropOpen, setWeekDropOpen] = useState(false);

  const weeklyTasks = tasks.filter((t) => t.isWeeklyGoal);

  const grouped = new Map<string, BoardTask[]>();
  for (const t of weeklyTasks) {
    const key = t.weekOf ?? "undated";
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(t);
  }
  const allWeeks = [...grouped.keys()].sort();
  const activeWeeks = selectedWeeks ?? new Set(allWeeks);
  const allSelected = activeWeeks.size === allWeeks.length;

  function toggleWeekFilter(week: string) {
    setSelectedWeeks((prev) => {
      const current = prev ?? new Set(allWeeks);
      const next = new Set(current);
      if (next.has(week)) { next.delete(week); } else { next.add(week); }
      if (next.size === allWeeks.length) return null;
      return next;
    });
  }

  function toggleSelectAll() {
    setSelectedWeeks(allSelected ? new Set() : null);
  }

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) { setAddErr("Enter a task name."); return; }
    if (!newDeadline) { setAddErr("Select a deadline."); return; }
    setAddErr("");
    if (adding) return;
    const prob = Math.min(10, Math.max(0, Math.round((parseFloat(newProb) || 0) * 2) / 2));
    startAdd(async () => {
      const res = await addWeeklyGoalAction(boardId, title, {
        deadline: newDeadline || undefined,
        description: newDesc.trim() || undefined,
        probability: prob,
      });
      if (!res.ok) { setAddErr(res.message || "Couldn't add."); return; }
      setNewTitle(""); setNewDeadline(""); setNewDesc(""); setNewProb("0");
      setAddingGoal(false);
      onAdded();
    });
  }

  const [wgDragId, setWgDragId] = useState<string | null>(null);
  const [wgOverId, setWgOverId] = useState<string | null>(null);
  const [wgOverBelow, setWgOverBelow] = useState(false);

  function handleWGDrop(weekKey: string, overTaskId: string) {
    const weekTasks = grouped.get(weekKey) ?? [];
    const dragged = weekTasks.find((t) => t.id === wgDragId);
    const over = weekTasks.find((t) => t.id === overTaskId);
    if (!dragged || !over || dragged.id === over.id) return;
    const ids = weekTasks.map((t) => t.id);
    const fromIdx = ids.indexOf(dragged.id);
    const toIdx = ids.indexOf(over.id);
    ids.splice(fromIdx, 1);
    ids.splice(wgOverBelow ? toIdx + 1 : toIdx, 0, dragged.id);
    onReorder(ids);
    setWgDragId(null); setWgOverId(null);
  }

  const [wgDetail, setWgDetail] = useState<BoardTask | null>(null);

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 20 }}>
        {/* Week filter dropdown */}
        <div style={{ position: "relative" }}>
          <button
            type="button"
            onClick={() => setWeekDropOpen((v) => !v)}
            style={{ display: "inline-flex", alignItems: "center", gap: 8, fontFamily: "var(--font-sans)", fontSize: 13, fontWeight: 700, padding: "9px 16px", borderRadius: 999, cursor: "pointer", background: "var(--ink)", color: "var(--paper)", border: "1.5px solid var(--ink)" }}
          >
            {allSelected
              ? "All weeks"
              : activeWeeks.size === 0
              ? "No weeks"
              : activeWeeks.size === 1
              ? (() => { const w = [...activeWeeks][0]; return w === "undated" ? "No week" : weekLabel(w); })()
              : `${activeWeeks.size} weeks`}
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              {weekDropOpen ? <path d="M18 15l-6-6-6 6" /> : <path d="M6 9l6 6 6-6" />}
            </svg>
          </button>
          {weekDropOpen && (
            <>
              <div onClick={() => setWeekDropOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 49 }} />
              <div style={{ position: "absolute", top: "calc(100% + 6px)", left: 0, zIndex: 50, minWidth: 220, background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 12, boxShadow: "0 14px 34px rgba(23,21,15,.14)", overflow: "hidden", padding: "6px 0" }}>
                {/* Select All */}
                <button type="button" onClick={toggleSelectAll}
                  style={{ display: "flex", alignItems: "center", gap: 9, width: "100%", background: "none", border: "none", cursor: "pointer", padding: "9px 14px", fontFamily: "var(--font-sans)", fontSize: 13, fontWeight: 700, color: "var(--ink)", borderBottom: "1px solid var(--line)" }}>
                  <span style={{ width: 16, height: 16, borderRadius: 4, border: "1.5px solid var(--line)", background: allSelected ? "var(--ink)" : "transparent", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                    {allSelected && <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="var(--paper)" strokeWidth="2" strokeLinecap="round"><path d="M2 6l3 3 5-5" /></svg>}
                  </span>
                  Select All
                </button>
                {allWeeks.map((week) => {
                  const checked = activeWeeks.has(week);
                  const lbl = week === "undated" ? "No week assigned" : weekLabel(week);
                  return (
                    <button key={week} type="button" onClick={() => toggleWeekFilter(week)}
                      style={{ display: "flex", alignItems: "center", gap: 9, width: "100%", background: "none", border: "none", cursor: "pointer", padding: "9px 14px", fontFamily: "var(--font-sans)", fontSize: 13, color: "var(--ink)" }}>
                      <span style={{ width: 16, height: 16, borderRadius: 4, border: "1.5px solid var(--line)", background: checked ? "var(--ink)" : "transparent", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                        {checked && <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="var(--paper)" strokeWidth="2" strokeLinecap="round"><path d="M2 6l3 3 5-5" /></svg>}
                      </span>
                      {lbl}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {canEdit && (
          <button type="button" onClick={() => setAddingGoal(true)}
            style={{ display: "inline-flex", alignItems: "center", gap: 7, fontFamily: "var(--font-sans)", fontSize: 13.5, fontWeight: 600, padding: "10px 18px", borderRadius: 10, border: "1.5px solid var(--line)", background: "var(--sheet)", color: "var(--ink)", cursor: "pointer", flexShrink: 0 }}>
            + Add Weekly Goal
          </button>
        )}
      </div>

      {addingGoal && (
        <>
          <div onClick={() => { setAddingGoal(false); setAddErr(""); }} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.32)", zIndex: 60, backdropFilter: "blur(2px)" }} />
          <div style={{ position: "fixed", top: "50%", left: "50%", transform: "translate(-50%,-50%)", zIndex: 61, width: "min(500px, 94vw)", background: "var(--sheet)", borderRadius: 18, padding: "28px 28px 24px", boxShadow: "0 28px 64px rgba(23,21,15,.22)" }}>
            <h2 style={{ margin: "0 0 20px", fontSize: 19, fontWeight: 700 }}>Add Weekly Goal</h2>
            <form onSubmit={handleAdd} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div>
                <label style={labelStyle}>Task name *</label>
                <input autoFocus value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="e.g. Complete Q3 report" style={formInput} />
              </div>
              <div>
                <label style={labelStyle}>Deadline *</label>
                <input type="date" required value={newDeadline} onChange={(e) => setNewDeadline(e.target.value)} style={formInput} />
                {newDeadline && <div style={{ fontSize: 11.5, color: "var(--soft)", marginTop: 4 }}>Week: {weekLabel(toWeekMonday(newDeadline))}</div>}
              </div>
              <div>
                <label style={labelStyle}>Description</label>
                <textarea value={newDesc} onChange={(e) => setNewDesc(e.target.value)} placeholder="Optional description" rows={6}
                  style={{ ...formInput, resize: "vertical", fontFamily: "var(--font-serif, Georgia, serif)" }} />
              </div>
              <div>
                <label style={labelStyle}>Probability (0–10)</label>
                <input type="number" min={0} max={10} step={0.5} value={newProb} onChange={(e) => setNewProb(e.target.value)} style={{ ...formInput, width: 110 }} />
              </div>
              {addErr && <div style={{ fontSize: 12.5, color: "var(--err)" }}>{addErr}</div>}
              <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 6 }}>
                <button type="button" onClick={() => { setAddingGoal(false); setAddErr(""); setNewTitle(""); setNewDeadline(""); setNewDesc(""); setNewProb("0"); }}
                  style={{ fontFamily: "var(--font-sans)", fontSize: 13.5, padding: "9px 18px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--sheet)", cursor: "pointer", color: "var(--soft)" }}>Cancel</button>
                <button type="submit" disabled={adding} style={{ fontFamily: "var(--font-sans)", fontSize: 13.5, padding: "9px 18px", borderRadius: 10, border: "none", background: "var(--ink)", color: "var(--paper)", cursor: adding ? "default" : "pointer", opacity: adding ? 0.6 : 1 }}>{adding ? "Adding…" : "Add Goal"}</button>
              </div>
            </form>
          </div>
        </>
      )}

      {weeklyTasks.length === 0 && (
        <div className="card" style={{ padding: "48px 26px", textAlign: "center" }}>
          <p style={{ fontSize: 17, margin: "0 0 8px", fontWeight: 600 }}>No weekly goals yet.</p>
          <p className="faint" style={{ fontSize: 14, margin: 0 }}>
            {canEdit ? 'Use "+ Add Weekly Goal" above to assign goals to a week.' : "Weekly goals haven't been assigned yet."}
          </p>
        </div>
      )}

      {view === "BOARD" && weeklyTasks.length > 0 && (
        <WGBoard
          tasks={weeklyTasks.filter((t) => activeWeeks.has(t.weekOf ?? "undated"))}
          canEdit={canEdit}
          spaces={spaces}
          onOpen={(t) => setWgDetail(t)}
          onMove={onMove}
        />
      )}

      {view === "LIST" && allWeeks.filter((w) => activeWeeks.has(w)).map((weekKey) => {
        const weekTasks = grouped.get(weekKey) ?? [];
        const lbl = weekKey === "undated" ? "No week assigned" : weekLabel(weekKey);
        return (
          <div key={weekKey} style={{ marginBottom: 36 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
              <span style={{ fontSize: 13, fontWeight: 800, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--soft)" }}>Week: {lbl}</span>
              <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 22, height: 22, borderRadius: "50%", background: "var(--line)", color: "var(--ink)", fontSize: 11, fontWeight: 700, flexShrink: 0 }}>{weekTasks.length}</span>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed", minWidth: 860 }}>
                <colgroup>
                  {[200, 120, 140, 120, 140, 150, 40].map((w, i) => <col key={i} style={{ width: w }} />)}
                </colgroup>
                <thead>
                  <tr>
                    {["Task", "Spaces", "Assigned by", "Deadline", "Status", "Probability (0–10)", ""].map((h, i) => (
                      <th key={i} style={{ textAlign: "left", padding: "0 12px 10px 0", fontSize: 10.5, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--soft)", fontWeight: 700, whiteSpace: "nowrap" }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {weekTasks.map((t, i) => (
                    <WGRow key={t.id} task={t} canEdit={canEdit} last={i === weekTasks.length - 1}
                      spaces={spaces}
                      wgDragId={wgDragId} wgOverId={wgOverId} wgOverBelow={wgOverBelow}
                      onDragStart={() => setWgDragId(t.id)}
                      onDragOver={(below) => { setWgOverId(t.id); setWgOverBelow(below); }}
                      onDrop={() => handleWGDrop(weekKey, t.id)}
                      onDragEnd={() => { setWgDragId(null); setWgOverId(null); }}
                      onOpenDetail={() => setWgDetail(t)}
                      onMove={onMove} onRemove={onRemove}
                      onProbability={onProbability} onDeadline={onDeadline}
                      onCampaignChange={onCampaignChange}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}

      {wgDetail && (
        <WGDetailModal
          task={wgDetail}
          canEdit={canEdit}
          onClose={() => setWgDetail(null)}
          onRename={onRename}
          onDescriptionSave={onDescriptionSave}
        />
      )}
    </div>
  );
}

// ── WG Board ──────────────────────────────────────────────────────────────────

function WGBoard({
  tasks, canEdit, spaces, onOpen, onMove,
}: {
  tasks: BoardTask[];
  canEdit: boolean;
  spaces: Space[];
  onOpen: (t: BoardTask) => void;
  onMove: (id: string, status: TaskStatus) => void;
}) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [overCol, setOverCol] = useState<TaskStatus | null>(null);
  const spaceName = (id: string | null) => spaces.find((s) => s.id === id)?.label ?? null;

  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 18, alignItems: "start" }}>
      {COLUMNS.map((col) => {
        const colTasks = tasks.filter((t) => t.status === col.id);
        const isOver = Boolean(canEdit && dragId && overCol === col.id);
        return (
          <div key={col.id} className="card"
            onDragOver={(e) => { if (!canEdit || !dragId) return; e.preventDefault(); if (overCol !== col.id) setOverCol(col.id); }}
            onDrop={(e) => { e.preventDefault(); const id = dragId; setDragId(null); setOverCol(null); if (id) onMove(id, col.id); }}
            style={{ background: isOver ? "var(--panel)" : "var(--sheet)", padding: "16px 14px", minHeight: 280, display: "flex", flexDirection: "column", boxShadow: isOver ? "inset 0 0 0 1.5px var(--soft)" : undefined }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8, paddingBottom: 12, marginBottom: 14, borderBottom: "1px solid var(--line)" }}>
              <span style={{ width: 8, height: 8, borderRadius: "50%", background: col.dot }} />
              <h3 style={{ fontSize: 15, fontWeight: 600 }}>{col.label}</h3>
              <span className="faint" style={{ fontSize: 13, fontWeight: 600 }}>{colTasks.length}</span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {colTasks.length === 0 && (
                <div style={{ padding: "22px 12px", textAlign: "center", color: "var(--faint)", fontSize: 13, border: "1px dashed var(--line)", borderRadius: "var(--radius)" }}>Nothing here yet</div>
              )}
              {colTasks.map((t) => {
                const space = spaceName(t.campaignId);
                return (
                  <div key={t.id}
                    draggable={canEdit}
                    onDragStart={(e) => { setDragId(t.id); e.dataTransfer.effectAllowed = "move"; }}
                    onDragEnd={() => { setDragId(null); setOverCol(null); }}
                    onClick={() => onOpen(t)}
                    style={{ background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 12, padding: 12, display: "flex", flexDirection: "column", gap: 6, cursor: canEdit ? "grab" : "pointer", opacity: dragId === t.id ? 0.4 : 1 }}
                  >
                    <div style={{ fontSize: 14, lineHeight: 1.4, wordBreak: "break-word" }}>{t.title}</div>
                    <div className="faint" style={{ fontSize: 11.5, display: "flex", flexWrap: "wrap", gap: "4px 10px" }}>
                      {t.weekOf && <span>Week: {weekLabel(t.weekOf)}</span>}
                      {t.deadline && <span>Due {t.deadline}</span>}
                    </div>
                    <div className="faint" style={{ fontSize: 11.5, display: "flex", flexWrap: "wrap", gap: "4px 10px" }}>
                      {space && <span>{space}</span>}
                      <span>Probability {t.probability}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ── WG Row ────────────────────────────────────────────────────────────────────

function WGRow({
  task, canEdit, last, spaces,
  wgDragId, wgOverId, wgOverBelow,
  onDragStart, onDragOver, onDrop, onDragEnd,
  onOpenDetail, onMove, onRemove, onProbability, onDeadline, onCampaignChange,
}: {
  task: BoardTask; canEdit: boolean; last: boolean; spaces: Space[];
  wgDragId: string | null; wgOverId: string | null; wgOverBelow: boolean;
  onDragStart: () => void; onDragOver: (below: boolean) => void; onDrop: () => void; onDragEnd: () => void;
  onOpenDetail: () => void;
  onMove: (id: string, status: TaskStatus) => void; onRemove: (id: string) => void;
  onProbability: (id: string, p: number) => void; onDeadline: (id: string, date: string) => void;
  onCampaignChange: (id: string, campaignId: string | null) => void;
}) {
  const [editingDeadline, setEditingDeadline] = useState(false);
  const [editingSpace, setEditingSpace] = useState(false);
  const [editingProb, setEditingProb] = useState(false);
  const [probDraft, setProbDraft] = useState(String(task.probability));
  const [confirming, setConfirming] = useState(false);
  const [descPos, setDescPos] = useState<{ top: number; left: number } | null>(null);
  const descRef = useRef<HTMLSpanElement>(null);

  useEffect(() => { setProbDraft(String(task.probability)); }, [task.probability]);

  function commitProb() {
    const n = Math.min(10, Math.max(0, Math.round((parseFloat(probDraft) || 0) * 2) / 2));
    if (isNaN(n)) { setProbDraft(String(task.probability)); return; }
    setProbDraft(String(n));
    if (n !== task.probability) onProbability(task.id, n);
  }

  const faded = wgDragId === task.id;
  const isOver = wgOverId === task.id && wgDragId !== task.id;
  const dropLine = isOver ? (wgOverBelow ? { boxShadow: "0 2px 0 0 var(--accent)" } : { boxShadow: "0 -2px 0 0 var(--accent)" }) : {};

  const cellSt: React.CSSProperties = { padding: "9px 12px 9px 0", fontSize: 13.5, verticalAlign: "middle", borderBottom: last ? "none" : "1px solid var(--line)" };
  const plain: React.CSSProperties = { background: "none", border: 0, padding: "1px 0", cursor: "pointer", fontFamily: "var(--font-sans)", fontSize: 13.5, lineHeight: 1.5, color: "var(--ink)", display: "block" };

  const campaignSpaces = spaces.filter((s) => s.kind === "CAMPAIGN");
  const divisionSpaces = spaces.filter((s) => s.kind === "DIVISION");
  const spaceLabel = spaces.find((s) => s.id === task.campaignId)?.label ?? null;

  return (
    <>
      <tr
        draggable={canEdit}
        className={task.status === "COMPLETE" ? "data-row-done" : ""}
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
            <button type="button" onClick={onOpenDetail} style={{ ...plain, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1, textAlign: "left" }}>{task.title}</button>
          </span>
        </td>

        <td style={{ ...cellSt, overflow: "hidden" }}>
          {editingSpace && canEdit ? (
            <select autoFocus value={task.campaignId ?? ""}
              onChange={(e) => { setEditingSpace(false); onCampaignChange(task.id, e.target.value || null); }}
              onBlur={() => setEditingSpace(false)}
              style={{ fontFamily: "var(--font-sans)", fontSize: 13.5, padding: "1px 0", border: "none", outline: "none", background: "transparent", color: "var(--ink)", width: "100%", cursor: "pointer" }}>
              <option value="">—</option>
              {campaignSpaces.length > 0 && <optgroup label="Campaigns">{campaignSpaces.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</optgroup>}
              {divisionSpaces.length > 0 && <optgroup label="Divisions">{divisionSpaces.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</optgroup>}
            </select>
          ) : (
            <button type="button" disabled={!canEdit} onClick={() => setEditingSpace(true)}
              style={{ ...plain, width: "100%", textAlign: "left", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: spaceLabel ? "var(--ink)" : "var(--faint)", cursor: canEdit ? "pointer" : "default" }}>
              {spaceLabel ?? "—"}
            </button>
          )}
        </td>

        <td style={{ ...cellSt, overflow: "hidden" }}>
          <span className="faint" style={{ fontSize: 12.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", display: "block" }}>
            {task.assignedBy ?? (task.isSelfAssigned ? "Self Assigned" : "—")}
          </span>
        </td>

        <td style={cellSt}>
          {editingDeadline && canEdit ? (
            <DatePicker compact value={task.deadlineISO ?? ""} onChange={(v) => { setEditingDeadline(false); onDeadline(task.id, v); }} />
          ) : (
            <button type="button" disabled={!canEdit} onClick={() => setEditingDeadline(true)}
              style={{ ...plain, color: task.deadline ? "var(--ink)" : "var(--faint)" }}>{task.deadline ?? "—"}</button>
          )}
        </td>

        <td style={cellSt}>
          <PillSelect value={task.status} options={WG_STATUS_OPTIONS} disabled={!canEdit} onChange={(v) => onMove(task.id, v as TaskStatus)} />
        </td>

        <td style={cellSt}>
          {editingProb && canEdit ? (
            <input type="number" autoFocus min={0} max={10} step={0.5} value={probDraft}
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

// ── WG Detail Modal ───────────────────────────────────────────────────────────

function WGDetailModal({
  task, canEdit, onClose, onRename, onDescriptionSave,
}: {
  task: BoardTask; canEdit: boolean; onClose: () => void;
  onRename: (id: string, title: string) => void;
  onDescriptionSave: (id: string, desc: string) => void;
}) {
  const router = useRouter();
  const [pending, startT] = useTransition();
  const [title, setTitle] = useState(task.title);
  const [desc, setDesc] = useState(task.description ?? "");

  function save() {
    const trimmed = title.trim() || task.title;
    if (trimmed !== task.title) onRename(task.id, trimmed);
    onDescriptionSave(task.id, desc);
    onClose();
    startT(async () => {
      const saves: Promise<unknown>[] = [setTaskDescriptionAction(task.id, desc)];
      if (trimmed !== task.title) saves.push(renameTaskAction(task.id, trimmed));
      await Promise.all(saves);
      router.refresh();
    });
  }

  return (
    <>
      <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.32)", zIndex: 60, backdropFilter: "blur(2px)" }} />
      <div style={{ position: "fixed", top: "50%", left: "50%", transform: "translate(-50%,-50%)", zIndex: 61, width: "min(540px, 94vw)", background: "var(--sheet)", borderRadius: 18, padding: "28px 28px 24px", boxShadow: "0 28px 64px rgba(23,21,15,.22)" }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 10, marginBottom: 18 }}>
          {canEdit
            ? <input value={title} onChange={(e) => setTitle(e.target.value)} style={{ flex: 1, fontSize: 20, fontWeight: 700, fontFamily: "var(--font-sans)", background: "none", border: "none", borderBottom: "1.5px solid var(--line)", padding: "2px 0 4px", color: "var(--ink)", outline: "none" }} />
            : <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700, flex: 1 }}>{task.title}</h2>}
          <span style={{ flexShrink: 0, fontSize: 10, fontWeight: 700, padding: "3px 8px", borderRadius: 999, background: "var(--accent, #4b3fd6)", color: "#fff" }}>Weekly Goal</span>
        </div>
        <label style={labelStyle}>Description</label>
        <textarea value={desc} onChange={(e) => setDesc(e.target.value)} disabled={!canEdit || pending}
          placeholder={canEdit ? "Add a description…" : "No description."} rows={5}
          style={{ width: "100%", resize: "vertical", fontFamily: "var(--font-serif, Georgia, serif)", fontSize: 14, lineHeight: 1.6, padding: "10px 12px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--paper)", color: "var(--ink)", outline: "none", boxSizing: "border-box" }} />
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 22 }}>
          <button onClick={onClose} style={{ fontFamily: "var(--font-sans)", fontSize: 13.5, padding: "9px 18px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--sheet)", cursor: "pointer", color: "var(--soft)" }}>Cancel</button>
          {canEdit && <button onClick={save} disabled={pending} style={{ fontFamily: "var(--font-sans)", fontSize: 13.5, padding: "9px 18px", borderRadius: 10, border: "none", background: "var(--ink)", color: "var(--paper)", cursor: "pointer", opacity: pending ? 0.6 : 1 }}>Save</button>}
        </div>
      </div>
    </>
  );
}

// ── Task Detail Modal ─────────────────────────────────────────────────────────

function TaskDetailModal({
  task, canEdit, onClose, onUpdate,
}: {
  task: BoardTask; canEdit: boolean; onClose: () => void;
  onUpdate: (id: string, updates: Partial<BoardTask>) => void;
}) {
  const router = useRouter();
  const [pending, startT] = useTransition();
  const [title, setTitle] = useState(task.title);
  const [desc, setDesc] = useState(task.description ?? "");
  const [due, setDue] = useState(task.deadlineISO ?? "");

  function save() {
    const trimmed = title.trim() || task.title;
    const deadlineLabel = due ? fmtDeadlineLabel(due) : null;
    // Optimistic update — closes immediately, cards update live
    onUpdate(task.id, {
      title: trimmed, description: desc || null, deadlineISO: due || null, deadline: deadlineLabel,
      ...(task.isWeeklyGoal && due ? { weekOf: toWeekMonday(due) } : {}),
    });
    onClose();
    startT(async () => {
      const saves: Promise<unknown>[] = [
        setTaskDescriptionAction(task.id, desc),
        setTaskDeadlineAction(task.id, due),
      ];
      if (trimmed !== task.title) saves.push(renameTaskAction(task.id, trimmed));
      await Promise.all(saves);
      router.refresh();
    });
  }

  return (
    <>
      <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.32)", zIndex: 60, backdropFilter: "blur(2px)" }} />
      <div style={{ position: "fixed", top: "50%", left: "50%", transform: "translate(-50%,-50%)", zIndex: 61, width: "min(540px, 94vw)", background: "var(--sheet)", borderRadius: 18, padding: "28px 28px 24px", boxShadow: "0 28px 64px rgba(23,21,15,.22)" }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 10, marginBottom: 18 }}>
          {canEdit
            ? <input value={title} onChange={(e) => setTitle(e.target.value)} style={{ flex: 1, fontSize: 20, fontWeight: 700, fontFamily: "var(--font-sans)", background: "none", border: "none", borderBottom: "1.5px solid var(--line)", padding: "2px 0 4px", color: "var(--ink)", outline: "none" }} />
            : <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700, flex: 1 }}>{task.title}</h2>}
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

const inlineInput: React.CSSProperties = { width: "100%", fontFamily: "var(--font-sans)", fontSize: 14, color: "var(--ink)", padding: "8px 10px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--paper)", outline: "none" };
const menuItemStyle: React.CSSProperties = { display: "block", width: "100%", textAlign: "left", background: "none", border: "none", cursor: "pointer", padding: "10px 14px", fontFamily: "var(--font-sans)", fontSize: 13.5, color: "var(--ink)" };
const renameInput: React.CSSProperties = { maxWidth: "100%", fontFamily: "var(--font-sans)", fontSize: 14, color: "var(--ink)", padding: "4px 8px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--paper)", outline: "none" };
const labelStyle: React.CSSProperties = { display: "block", fontSize: 11, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--soft)", fontWeight: 700, marginBottom: 5 };
const formInput: React.CSSProperties = { width: "100%", fontFamily: "var(--font-sans)", fontSize: 14, color: "var(--ink)", padding: "9px 11px", borderRadius: 9, border: "1px solid var(--line)", background: "var(--paper)", outline: "none", boxSizing: "border-box" };

"use client";

import { useState, useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  addTaskAction, deleteTaskAction, moveTaskAction,
  setTaskDescriptionAction, setTaskDeadlineAction, renameTaskAction,
  toggleTaskStarAction, reorderTasksAction,
} from "@/app/actions";

import { TaskList, TaskTag, TASK_COLUMNS, type TaskStatus } from "../task-list";
import { ConfirmDialog } from "../confirm";
import { DatePicker } from "../timeoff/timeoff-client";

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
  /** This viewer may change this task (their board, or a task they put here). */
  editable?: boolean;
  /** Stands for a ticket assigned to the board's owner. */
  isTicket?: boolean;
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
  switcher = null,
}: {
  boardId: string;
  boardName: string;
  isPersonal: boolean;
  isMyOwnBoard: boolean;
  canEdit: boolean;
  tasks: BoardTask[];
  /** Boards to jump to from the title — only for people with team access. */
  switcher?: { id: string; label: string; href: string }[] | null;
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
  const [filters, setFilters] = useState<{ starred: boolean; weekly: boolean; tickets: boolean; personal: boolean }>({ starred: false, weekly: false, tickets: false, personal: false });
  const [filterOpen, setFilterOpen] = useState(false);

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

  // Optimistic update for task detail modal saves — cards update immediately
  function handleTaskUpdate(id: string, updates: Partial<BoardTask>) {
    setTasks((prev) => prev.map((t) => t.id === id ? { ...t, ...updates } : t));
    if (detail?.id === id) setDetail((d) => d ? { ...d, ...updates } : null);
  }

  // Nothing ticked shows everything; ticking shows tasks that match any ticked option.
  const filtering = filters.starred || filters.weekly || filters.tickets || filters.personal;
  // Personal = tasks the board's owner put there themselves: no weekly goals,
  // no tickets, nothing assigned by someone else.
  const isPersonalTask = (t: BoardTask) => !t.isWeeklyGoal && !t.isTicket && !t.isAssigned;
  const boardListTasks = filtering
    ? tasks.filter((t) =>
        (filters.starred && t.starred) || (filters.weekly && t.isWeeklyGoal) ||
        (filters.tickets && !!t.isTicket) || (filters.personal && isPersonalTask(t)))
    : tasks;

  const nsCount = tasks.filter((t) => t.status === "NOT_STARTED").length;
  const ipCount = tasks.filter((t) => t.status === "IN_PROGRESS").length;
  const doneCount = tasks.filter((t) => t.status === "COMPLETE").length;

  return (
    <div className="full-bleed">
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, flexWrap: "wrap", marginBottom: 14 }}>
        {switcher && switcher.length > 1 ? (
          <BoardSwitcher title={boardName} boards={switcher} currentId={boardId} />
        ) : (
          <h1 style={{ fontSize: "clamp(28px,4.5vw,40px)", margin: 0 }}>{boardName}</h1>
        )}
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          {/* Filter: Starred / Weekly Goals */}
          <div style={{ position: "relative" }}>
            <button type="button" onClick={() => setFilterOpen((v) => !v)}
              style={{ display: "inline-flex", alignItems: "center", gap: 7, fontFamily: "var(--font-sans)", fontSize: 13, fontWeight: 600, padding: "8px 16px", borderRadius: 999, cursor: "pointer", background: filtering ? "var(--ink)" : "var(--sheet)", color: filtering ? "var(--paper)" : "var(--ink)", border: filtering ? "1.5px solid var(--ink)" : "1.5px solid var(--line)" }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><line x1="4" y1="7" x2="20" y2="7" /><line x1="7" y1="12" x2="17" y2="12" /><line x1="10" y1="17" x2="14" y2="17" /></svg>
              Filter{filtering ? ` (${Object.values(filters).filter(Boolean).length})` : ""}
            </button>
            {filterOpen && (
              <>
                <div onClick={() => setFilterOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 49 }} />
                <div style={{ position: "absolute", top: "calc(100% + 6px)", right: 0, zIndex: 50, minWidth: 190, background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 12, boxShadow: "0 14px 34px rgba(23,21,15,.14)", padding: "6px 0" }}>
                  {([["starred", "★ Starred"], ["personal", "Personal Tasks"], ["weekly", "Weekly Goals"], ["tickets", "Tickets"]] as const).map(([key, label]) => (
                    <button key={key} type="button" onClick={() => setFilters((f) => ({ ...f, [key]: !f[key] }))}
                      style={{ display: "flex", alignItems: "center", gap: 9, width: "100%", background: "none", border: "none", cursor: "pointer", padding: "9px 14px", fontFamily: "var(--font-sans)", fontSize: 13, color: "var(--ink)", textAlign: "left" }}>
                      <span style={{ width: 16, height: 16, borderRadius: 4, border: "1.5px solid var(--line)", background: filters[key] ? "var(--ink)" : "transparent", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                        {filters[key] && <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="var(--paper)" strokeWidth="2" strokeLinecap="round"><path d="M2 6l3 3 5-5" /></svg>}
                      </span>
                      {label}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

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

      {renderMainView(boardListTasks)}

      {detail && (
        <TaskDetailModal
          task={detail}
          canEdit={(canEdit || !!detail.editable) && !detail.isTicket}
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
            isTicket: t.isTicket,
            editable: t.editable,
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
          const isOver = Boolean(dragId && overCol === col.id);
          return (
            <div key={col.id} className="card"
              onDragOver={(e) => { if (!dragId) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (overCol !== col.id) setOverCol(col.id); }}
              onDrop={(e) => { if (!dragId) return; e.preventDefault(); const id = dragId; setOverCol(null); setDragId(null); if (id) moveTask(id, col.id); }}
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
                  const canTouch = canEdit || !!t.editable;
                  // Ticket cards follow their ticket; they can still be starred.
                  const ed = canTouch && !t.isTicket;
                  return (
                    <div key={t.id}
                      draggable={ed && !editing}
                      onDragStart={(e) => { if (!ed || editing) return; setDragId(t.id); e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", t.id); } catch { /**/ } }}
                      onDragEnd={() => { setDragId(null); setOverCol(null); }}
                      onClick={() => { if (!editing) setDetail(t); }}
                      style={{ background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 12, padding: "12px 12px", display: "flex", flexDirection: "column", gap: 8, cursor: ed && !editing ? "grab" : "default", opacity: dragId === t.id ? 0.4 : 1, transition: "opacity .12s ease" }}
                    >
                      <div style={{ display: "flex", alignItems: "flex-start", gap: 6 }}>
                        {canTouch && (
                          <button type="button" onClick={(e) => { e.stopPropagation(); toggleStar(t.id); }} title={t.starred ? "Remove star" : "Add star"}
                            style={{ background: "none", border: 0, cursor: "pointer", padding: 0, flexShrink: 0, fontSize: 14, lineHeight: 1, color: t.starred ? "#c99a17" : "var(--faint)", marginTop: 1 }}>
                            {t.starred ? "★" : "☆"}
                          </button>
                        )}
                        {!canTouch && t.starred && <span style={{ color: "#c99a17", flexShrink: 0, fontSize: 14 }}>★</span>}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          {editing ? (
                            <input autoFocus value={editTitle} size={Math.max(editTitle.length + 1, 3)}
                              onChange={(e) => setEditTitle(e.target.value)}
                              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commitRename(); } if (e.key === "Escape") setEditingId(null); }}
                              onBlur={commitRename} onClick={(e) => e.stopPropagation()} style={renameInput} />
                          ) : (
                            <div style={{ display: "flex", alignItems: "flex-start", gap: 5 }}>
                              <span onClick={(e) => { if (ed) { e.stopPropagation(); startRename(t); } }}
                                style={{ fontSize: 14, color: "var(--ink)", lineHeight: 1.4, flex: 1, wordBreak: "break-word", cursor: ed ? "text" : "default" }}>
                                {t.title}
                              </span>
                              {t.isWeeklyGoal && <span style={{ marginTop: 1 }}><TaskTag kind="WG" /></span>}
                              {t.isTicket && <span style={{ marginTop: 1 }}><TaskTag kind="T" /></span>}
                            </div>
                          )}
                        </div>
                        {ed && (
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

// ── Board switcher (title dropdown) ───────────────────────────────────────────

function BoardSwitcher({ title, boards, currentId }: { title: string; boards: { id: string; label: string; href: string }[]; currentId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = q ? boards.filter((b) => b.label.toLowerCase().includes(q)) : boards;
  const go = (href: string) => { setOpen(false); setQuery(""); router.push(href); };

  return (
    <div style={{ position: "relative" }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="Switch board"
        style={{ display: "inline-flex", alignItems: "center", gap: 12, background: "none", border: "none", padding: 0, cursor: "pointer", color: "var(--ink)" }}
      >
        <h1 style={{ fontSize: "clamp(28px,4.5vw,40px)", margin: 0 }}>{title}</h1>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" style={{ marginTop: 6 }}>
          {open ? <path d="M18 15l-6-6-6 6" /> : <path d="M6 9l6 6 6-6" />}
        </svg>
      </button>
      {open && (
        <>
          <div onClick={() => setOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 49 }} />
          <div style={{ position: "absolute", top: "calc(100% + 8px)", left: 0, zIndex: 50, width: 300, background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 12, boxShadow: "0 14px 34px rgba(23,21,15,.14)", padding: 6 }}>
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && shown[0]) go(shown[0].href);
                if (e.key === "Escape") setOpen(false);
              }}
              placeholder="Search boards…"
              style={{ width: "100%", boxSizing: "border-box", fontFamily: "var(--font-sans)", fontSize: 13.5, padding: "8px 10px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--paper)", outline: "none", marginBottom: 4 }}
            />
            <div style={{ maxHeight: 320, overflowY: "auto" }}>
              {shown.length === 0 && <div className="faint" style={{ fontSize: 13, padding: "10px" }}>No board matches.</div>}
              {shown.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => go(b.href)}
                  className="sidebar-search-hit"
                  style={{ display: "block", width: "100%", textAlign: "left", border: "none", cursor: "pointer", padding: "8px 10px", borderRadius: 7, fontFamily: "var(--font-sans)", fontSize: 13.5, color: "var(--ink)", background: b.id === currentId ? "var(--panel)" : "none", fontWeight: b.id === currentId ? 600 : 400 }}
                >
                  {b.label}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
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

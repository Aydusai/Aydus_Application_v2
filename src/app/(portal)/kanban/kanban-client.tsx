"use client";

import { useState, useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addTaskAction, deleteTaskAction, moveTaskAction, setTaskDescriptionAction, setTaskDeadlineAction, renameTaskAction, toggleTaskStarAction } from "@/app/actions";

import { TaskList, TASK_COLUMNS, type TaskStatus } from "../task-list";
import { ConfirmDialog } from "../confirm";

export type { TaskStatus };

export interface BoardTask {
  id: string;
  title: string;
  status: TaskStatus;
  description: string | null;
  /** "1 Nov 2025", or null — what the card shows. */
  deadline: string | null;
  /** The same date as "YYYY-MM-DD", for the editors. */
  deadlineISO: string | null;
  /** Who put it here, when that was somebody other than the board's owner. */
  assignedBy: string | null;
  /** Whether the person looking at it has starred it. Stars are personal. */
  starred: boolean;
  /** Somebody other than the board's owner put it here. */
  isAssigned: boolean;
}

const COLUMNS = TASK_COLUMNS;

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
  // Optimistic local copy so moves/drags feel instant; re-synced to the server
  // whenever the real task list actually changes (after a refresh).
  const [tasks, setTasks] = useState<BoardTask[]>(incoming);
  const [drafts, setDrafts] = useState<Record<TaskStatus, string>>({ NOT_STARTED: "", IN_PROGRESS: "", COMPLETE: "" });
  // Deadlines are optional, so this stays "" for most tasks.
  const [dueDrafts, setDueDrafts] = useState<Record<TaskStatus, string>>({ NOT_STARTED: "", IN_PROGRESS: "", COMPLETE: "" });
  const [addingCol, setAddingCol] = useState<TaskStatus | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overCol, setOverCol] = useState<TaskStatus | null>(null);
  const [detail, setDetail] = useState<BoardTask | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [menuTaskId, setMenuTaskId] = useState<string | null>(null);
  // Deleting a task can't be undone, so the menu opens a dialog rather than
  // doing it on the click.
  const [confirming, setConfirming] = useState<BoardTask | null>(null);
  // Board or list, remembered per person and offered on every board.
  const [view, setView] = useState<"BOARD" | "LIST">("BOARD");
  // Narrow the board to work somebody else put here. Applies to both views, so
  // it filters what's rendered rather than the task list itself — moving and
  // deleting still work on everything.
  const [assignedOnly, setAssignedOnly] = useState(false);
  useEffect(() => {
    try {
      if (localStorage.getItem(VIEW_KEY) === "LIST") setView("LIST");
    } catch { /* private browsing */ }
  }, []);
  function chooseView(v: "BOARD" | "LIST") {
    setView(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* private browsing */ }
  }

  const sig = incoming.map((t) => `${t.id}:${t.status}:${t.title}:${t.description ?? ""}`).join("|");
  useEffect(() => { setTasks(incoming); }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!menuTaskId) return;
    const close = () => setMenuTaskId(null);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [menuTaskId]);

  // Add a task. keepOpen=true after Enter (add several); false on click-away.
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
        alert(res.message || "Couldn’t add that task.");
      } else router.refresh();
    });
  }

  /**
   * The add-a-task form. Shared by the board and the list so a task raised in
   * either takes a name and an optional deadline the same way.
   */
  function renderComposer(status: TaskStatus, row = false) {
    if (!canEdit || addingCol !== status) return null;
    const cancel = () => {
      setDrafts((d) => ({ ...d, [status]: "" }));
      setDueDrafts((d) => ({ ...d, [status]: "" }));
      setAddingCol(null);
    };
    return (
      <form
        onSubmit={(e) => { e.preventDefault(); commitAdd(status, true); }}
        /* Commit only when focus leaves the whole composer — moving from the
           name to the date field must not submit it. */
        onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) commitAdd(status, false); }}
        style={{ display: "flex", flexDirection: row ? "row" : "column", gap: row ? 8 : 6, alignItems: row ? "center" : undefined }}
      >
        <input
          autoFocus
          value={drafts[status]}
          onChange={(e) => setDrafts((d) => ({ ...d, [status]: e.target.value }))}
          onKeyDown={(e) => { if (e.key === "Escape") cancel(); }}
          placeholder="Task name — Enter to add"
          style={row ? { ...inlineInput, flex: 1 } : inlineInput}
        />
        <input
          type="date"
          value={dueDrafts[status]}
          onChange={(e) => setDueDrafts((d) => ({ ...d, [status]: e.target.value }))}
          onKeyDown={(e) => { if (e.key === "Escape") cancel(); }}
          title="Deadline (optional)"
          style={{ ...inlineInput, fontSize: 12.5, width: row ? 150 : undefined, flexShrink: 0, color: dueDrafts[status] ? "var(--ink)" : "var(--faint)" }}
        />
      </form>
    );
  }

  function startRename(t: BoardTask) {
    setEditingId(t.id);
    setEditTitle(t.title);
  }
  function commitRename() {
    const id = editingId;
    if (!id) return;
    const title = editTitle.trim();
    setEditingId(null);
    const orig = tasks.find((x) => x.id === id);
    if (!title || (orig && orig.title === title)) return; // empty or unchanged → cancel
    setTasks((prev) => prev.map((x) => (x.id === id ? { ...x, title } : x)));
    startT(async () => {
      const res = await renameTaskAction(id, title);
      if (!res.ok) { setTasks(incoming); alert(res.message || "Couldn’t rename that task."); }
      else router.refresh();
    });
  }

  function toggleStar(id: string) {
    startT(async () => {
      const res = await toggleTaskStarAction(id);
      if (!res.ok) alert(res.message || "Couldn’t change the star.");
      else router.refresh();
    });
  }

  function removeTask(id: string) {
    setTasks((prev) => prev.filter((t) => t.id !== id));
    startT(async () => {
      const res = await deleteTaskAction(id);
      if (!res.ok) { setTasks(incoming); alert(res.message || "Couldn’t remove that task."); }
      else router.refresh();
    });
  }

  function moveTask(id: string, status: TaskStatus) {
    const t = tasks.find((x) => x.id === id);
    if (!t || t.status === status) return;
    setTasks((prev) => [...prev.filter((x) => x.id !== id), { ...t, status }]);
    startT(async () => {
      const res = await moveTaskAction(id, status);
      if (!res.ok) { setTasks(incoming); alert(res.message || "Couldn’t move that task."); }
      else router.refresh();
    });
  }

  const assignedCount = tasks.filter((t) => t.isAssigned).length;
  const shown = assignedOnly ? tasks.filter((t) => t.isAssigned) : tasks;

  return (
    // A board is columns, not prose — it should use the screen it's given rather
    // than stopping at the width that suits a page of text.
    <div className="full-bleed">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, flexWrap: "wrap", margin: "0 0 24px" }}>
        <h1 style={{ fontSize: "clamp(28px,4.5vw,40px)", margin: 0 }}>{boardName}</h1>

        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          {/* Only a personal board has an "assigned to me" to speak of — on a
              shared board everyone's tasks sit together by design. */}
          {isPersonal && (
            <button
              type="button"
              onClick={() => setAssignedOnly((v) => !v)}
              aria-pressed={assignedOnly}
              title="Show only tasks someone else put on this board"
              style={{
                display: "inline-flex", alignItems: "center", gap: 7, whiteSpace: "nowrap",
                fontFamily: "var(--font-sans)", fontSize: 12.5, fontWeight: 600,
                padding: "8px 14px", borderRadius: 999, cursor: "pointer",
                background: assignedOnly ? "var(--ink)" : "var(--sheet)",
                color: assignedOnly ? "var(--paper)" : "var(--soft)",
                border: `1px solid ${assignedOnly ? "var(--ink)" : "var(--line)"}`,
                transition: "background .15s, color .15s, border-color .15s",
              }}
            >
              Assigned tasks
              <span
                style={{
                  fontSize: 11, fontWeight: 700, minWidth: 17, padding: "1px 5px", borderRadius: 999,
                  background: assignedOnly ? "rgba(255,255,255,.18)" : "var(--panel)",
                  color: assignedOnly ? "var(--paper)" : "var(--faint)",
                }}
              >
                {assignedCount}
              </span>
            </button>
          )}

          <div style={{ display: "inline-flex", border: "1px solid var(--line)", borderRadius: 9, overflow: "hidden" }}>
            <ViewTab label="Board" active={view === "BOARD"} onClick={() => chooseView("BOARD")} />
            <ViewTab label="List" active={view === "LIST"} onClick={() => chooseView("LIST")} />
          </div>
        </div>
      </div>

      {view === "LIST" ? (
        <TaskList
          tasks={shown.map((t) => ({
            id: t.id, title: t.title, status: t.status,
            deadline: t.deadline, deadlineISO: t.deadlineISO,
            assignedBy: t.assignedBy, starred: t.starred,
          }))}
          canEdit={canEdit}
          emptyGroups
          onOpen={(id) => { const t = tasks.find((x) => x.id === id); if (t) setDetail(t); }}
          onMove={moveTask}
          onRemove={removeTask}
          onToggleStar={toggleStar}
          onDeadline={(id, date) => {
            startT(async () => {
              const res = await setTaskDeadlineAction(id, date);
              if (!res.ok) alert(res.message || "Couldn’t set the deadline.");
              else router.refresh();
            });
          }}
          onStartAdd={assignedOnly ? undefined : (status) => { setAddingCol(status); setDrafts((d) => ({ ...d, [status]: "" })); setDueDrafts((d) => ({ ...d, [status]: "" })); }}
          renderComposer={assignedOnly ? undefined : renderComposer}
        />
      ) : (
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
          gap: 18,
          alignItems: "start",
        }}
      >
        {COLUMNS.map((col) => {
          const colTasks = shown.filter((t) => t.status === col.id);
          const isOver = Boolean(canEdit && dragId && overCol === col.id);
          return (
            <div
              key={col.id}
              className="card"
              onDragOver={(e) => {
                if (!canEdit || !dragId) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                if (overCol !== col.id) setOverCol(col.id);
              }}
              onDrop={(e) => {
                if (!canEdit) return;
                e.preventDefault();
                const id = dragId;
                setOverCol(null);
                setDragId(null);
                if (id) moveTask(id, col.id);
              }}
              style={{
                background: isOver ? "var(--panel)" : "var(--sheet)",
                padding: "16px 14px", minHeight: 320, display: "flex", flexDirection: "column",
                boxShadow: isOver ? "inset 0 0 0 1.5px var(--soft)" : undefined,
                transition: "background .15s ease",
              }}
            >
              {/* Header: dot + label + count on the left, "+" on the right */}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingBottom: 12, marginBottom: 14, borderBottom: "1px solid var(--line)" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ width: 8, height: 8, borderRadius: "50%", background: col.dot }} />
                  <h3 style={{ fontSize: 15, fontWeight: 600 }}>{col.label}</h3>
                  <span className="faint" style={{ fontSize: 13, fontWeight: 600 }}>{colTasks.length}</span>
                </div>
                {canEdit && !assignedOnly && (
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
                      onDragStart={(e) => {
                        if (!canEdit || editing) return;
                        setDragId(t.id);
                        e.dataTransfer.effectAllowed = "move";
                        try { e.dataTransfer.setData("text/plain", t.id); } catch { /* some browsers */ }
                      }}
                      onDragEnd={() => { setDragId(null); setOverCol(null); }}
                      onClick={() => { if (canEdit && !editing) setDetail(t); }}
                      style={{
                        background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 12,
                        padding: "12px 12px", display: "flex", flexDirection: "column", gap: 8,
                        cursor: canEdit && !editing ? "grab" : "default",
                        opacity: dragId === t.id ? 0.4 : 1,
                        transition: "opacity .12s ease, box-shadow .12s ease",
                      }}
                    >
                      {/* Click the NAME to rename; click the empty space to open the description. */}
                      <div>
                        {editing ? (
                          <input
                            autoFocus
                            value={editTitle}
                            size={Math.max(editTitle.length + 1, 3)}
                            onChange={(e) => setEditTitle(e.target.value)}
                            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commitRename(); } if (e.key === "Escape") setEditingId(null); }}
                            onBlur={commitRename}
                            onClick={(e) => e.stopPropagation()}
                            style={renameInput}
                          />
                        ) : (
                          <span
                            onClick={(e) => { if (canEdit) { e.stopPropagation(); startRename(t); } }}
                            title={canEdit ? "Click to rename" : undefined}
                            style={{ fontSize: 14, color: "var(--ink)", lineHeight: 1.4, whiteSpace: "pre-wrap", wordBreak: "break-word", cursor: canEdit ? "text" : "default" }}
                          >
                            {t.title}
                          </span>
                        )}
                      </div>

                      {t.deadline && (
                        <div className="faint" style={{ fontSize: 11.5, display: "flex", alignItems: "center", gap: 5 }}>
                          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                            <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
                          </svg>
                          {t.deadline}
                        </div>
                      )}

                      {t.assignedBy && (
                        <div className="faint" style={{ fontSize: 11.5 }}>Task assigned by {t.assignedBy}</div>
                      )}

                      {(canEdit || t.description) && (
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, minHeight: 20 }}>
                          {t.description ? (
                            <DescIndicator text={t.description} onOpen={() => setDetail(t)} />
                          ) : <span />}
                          {canEdit && (
                            <div style={{ position: "relative" }}>
                              <button
                                onClick={(e) => { e.stopPropagation(); setMenuTaskId(menuTaskId === t.id ? null : t.id); }}
                                title="Task options"
                                style={{ background: "none", border: "none", cursor: "pointer", color: "var(--faint)", fontSize: 16, lineHeight: 1, padding: "0 2px" }}
                              >
                                ⋯
                              </button>
                              {menuTaskId === t.id && (
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  style={{ position: "absolute", top: "100%", right: 0, marginTop: 6, background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 10, boxShadow: "0 12px 30px rgba(23,21,15,.14)", zIndex: 30, minWidth: 178, overflow: "hidden" }}
                                >
                                  <button
                                    onClick={() => { setMenuTaskId(null); toggleStar(t.id); }}
                                    style={menuItemStyle}
                                  >
                                    {t.starred ? "Remove star" : "Add star"}
                                  </button>
                                  <div style={{ height: 1, background: "var(--line)" }} />
                                  {/* Dragging is mouse-only — HTML5 drag events
                                      never fire on touch — so moving a task has
                                      to be possible without it. Also the only
                                      route for keyboard users. */}
                                  {COLUMNS.filter((c) => c.id !== t.status).map((c) => (
                                    <button
                                      key={c.id}
                                      onClick={() => { setMenuTaskId(null); moveTask(t.id, c.id); }}
                                      style={menuItemStyle}
                                    >
                                      Move to {c.label}
                                    </button>
                                  ))}
                                  <div style={{ height: 1, background: "var(--line)" }} />
                                  <button
                                    onClick={() => { setMenuTaskId(null); setConfirming(t); }}
                                    style={{ ...menuItemStyle, color: "var(--err)" }}
                                  >
                                    Delete task
                                  </button>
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

      {detail && (
        <TaskDetailModal task={detail} canEdit={canEdit} onClose={() => setDetail(null)} />
      )}

      {confirming && (
        <ConfirmDialog
          title="Delete this task?"
          body={<>“{confirming.title}” will be removed from the board. This can’t be undone.</>}
          confirmLabel="Delete task"
          onCancel={() => setConfirming(null)}
          onConfirm={() => { removeTask(confirming.id); setConfirming(null); }}
        />
      )}
    </div>
  );
}

const VIEW_KEY = "aydus.kanban.view";

function ViewTab({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      style={{
        border: "none", cursor: "pointer", fontFamily: "var(--font-sans)", fontSize: 12.5, fontWeight: 600,
        padding: "8px 16px",
        background: active ? "var(--ink)" : "var(--sheet)",
        color: active ? "var(--paper)" : "var(--soft)",
      }}
    >
      {label}
    </button>
  );
}

function IconLines() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <line x1="4" y1="7" x2="20" y2="7" />
      <line x1="4" y1="12" x2="16" y2="12" />
      <line x1="4" y1="17" x2="11" y2="17" />
    </svg>
  );
}

// The description control: a lines icon that opens the editor on click. When a
// description exists it's darker and previews the text on hover; when empty it's
// faint (an affordance to add one).
function DescIndicator({ text, onOpen }: { text: string; onOpen: () => void }) {
  const [show, setShow] = useState(false);
  const hasText = text.trim().length > 0;
  return (
    <span
      style={{ position: "relative", display: "inline-flex", alignItems: "center" }}
      onMouseEnter={() => setShow(true)}
      onMouseLeave={() => setShow(false)}
    >
      <button
        onClick={(e) => { e.stopPropagation(); onOpen(); }}
        title={hasText ? "Description" : "Add a description"}
        style={{ background: "none", border: "none", cursor: "pointer", padding: 0, display: "inline-flex", color: hasText ? "var(--soft)" : "var(--faint)" }}
      >
        <IconLines />
      </button>
      {hasText && show && (
        <span
          style={{
            position: "absolute", bottom: "calc(100% + 8px)", left: 0, zIndex: 40,
            width: 250, maxWidth: "72vw", background: "var(--sheet)", color: "var(--ink)",
            border: "1px solid var(--line)", borderRadius: 12, padding: "11px 13px",
            fontFamily: "var(--font-serif, Georgia, serif)", fontSize: 14, lineHeight: 1.5,
            whiteSpace: "pre-wrap", wordBreak: "break-word", maxHeight: 220, overflow: "auto",
            boxShadow: "0 14px 34px rgba(23,21,15,.14)", pointerEvents: "none",
          }}
        >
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

// Rename field: sized to its content (via the `size` attr), never full-width.
const menuItemStyle: React.CSSProperties = {
  display: "block", width: "100%", textAlign: "left", background: "none", border: "none",
  cursor: "pointer", padding: "10px 14px", fontFamily: "var(--font-sans)", fontSize: 13.5,
  color: "var(--ink)",
};

const renameInput: React.CSSProperties = {
  maxWidth: "100%", fontFamily: "var(--font-sans)", fontSize: 14, color: "var(--ink)",
  padding: "4px 8px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--paper)", outline: "none",
};

// Task detail — view/edit the description.
function TaskDetailModal({ task, canEdit, onClose }: { task: BoardTask; canEdit: boolean; onClose: () => void }) {
  const router = useRouter();
  const [pending, startT] = useTransition();
  const [desc, setDesc] = useState(task.description ?? "");
  const [due, setDue] = useState(task.deadlineISO ?? "");

  function save() {
    startT(async () => {
      const res = await setTaskDescriptionAction(task.id, desc);
      if (!res.ok) { alert(res.message || "Couldn’t save."); return; }
      // Only touch the deadline when it actually changed — clearing it is a
      // deliberate act, not a side effect of editing the description.
      if (due !== (task.deadlineISO ?? "")) {
        const d = await setTaskDeadlineAction(task.id, due);
        if (!d.ok) { alert(d.message || "Couldn’t save the deadline."); return; }
      }
      onClose();
      router.refresh();
    });
  }

  return (
    <div onClick={onClose} style={overlay}>
      <div onClick={(e) => e.stopPropagation()} style={modal}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 14 }}>
          <h3 style={{ fontSize: 19, margin: 0, lineHeight: 1.3, wordBreak: "break-word" }}>{task.title}</h3>
          <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", fontSize: 15, color: "var(--soft)", flexShrink: 0 }} aria-label="Close">✕</button>
        </div>
        <label style={{ display: "block", fontSize: 11, letterSpacing: ".12em", textTransform: "uppercase", fontWeight: 600, color: "var(--soft)", margin: "0 0 8px" }}>Deadline (optional)</label>
        {canEdit ? (
          <input
            type="date"
            value={due}
            onChange={(e) => setDue(e.target.value)}
            style={{ fontFamily: "var(--font-sans)", fontSize: 14, color: "var(--ink)", background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 8, padding: "9px 11px", outline: "none", marginBottom: 18 }}
          />
        ) : (
          <p className="serif" style={{ fontSize: 15, margin: "0 0 18px" }}>
            {task.deadline ?? <span className="faint">No deadline.</span>}
          </p>
        )}

        <label style={{ display: "block", fontSize: 11, letterSpacing: ".12em", textTransform: "uppercase", fontWeight: 600, color: "var(--soft)", margin: "0 0 8px" }}>Description</label>
        {canEdit ? (
          <>
            <textarea
              autoFocus
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              placeholder="Add notes, links, or details for this task…"
              style={{ width: "100%", minHeight: 160, resize: "vertical", fontFamily: "var(--font-serif, Georgia, serif)", fontSize: 15.5, lineHeight: 1.55, color: "var(--ink)", background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 10, padding: "12px 13px", outline: "none" }}
            />
            <div style={{ display: "flex", gap: 10, marginTop: 16, justifyContent: "flex-end" }}>
              <button className="btn btn-ghost" style={{ padding: "10px 16px", fontSize: 13 }} onClick={onClose}>Cancel</button>
              <button className="btn" style={{ padding: "10px 20px", fontSize: 13 }} disabled={pending} onClick={save}>
                {pending ? "Saving…" : "Save"}
              </button>
            </div>
          </>
        ) : (
          <p className="serif" style={{ fontSize: 15.5, lineHeight: 1.55, whiteSpace: "pre-wrap", wordBreak: "break-word", margin: 0 }}>
            {desc.trim() ? desc : <span className="faint">No description.</span>}
          </p>
        )}
      </div>
    </div>
  );
}

const overlay: React.CSSProperties = {
  position: "fixed", inset: 0, background: "rgba(23,21,15,.4)", zIndex: 60,
  display: "flex", alignItems: "center", justifyContent: "center", padding: 24,
};
const modal: React.CSSProperties = {
  background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 16,
  padding: "24px 24px", width: "100%", maxWidth: 520, maxHeight: "88vh", overflowY: "auto",
};


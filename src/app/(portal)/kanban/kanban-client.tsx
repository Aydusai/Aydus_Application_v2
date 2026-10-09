"use client";

import { useState, useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  addTaskAction, deleteTaskAction, moveTaskAction, setTaskIsGoalAction,
  setTaskDescriptionAction, setTaskDeadlineAction, renameTaskAction,
  toggleTaskStarAction, reorderTasksAction, setTaskStartDateAction, setGoalStatusAction, setTaskPriorityAction,
} from "@/app/actions";

import { TaskList, type TaskStatus, type NewTask } from "../task-list";
import { StatusProvider, type StatusItem } from "../status-list";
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
  /** Weekly goals only. */
  startDateISO?: string | null;
  /** The status picked from the shared list (goals and tasks each have one). */
  goalStatusId?: string;
  /** From the shared priority list. */
  priorityId?: string;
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
  hideHeader = false,
  starredOnly: starredOnlyProp,
  focusId = null,
  statuses = [],
  canEditStatuses = false,
  priorities = [],
}: {
  boardId: string;
  boardName: string;
  isPersonal: boolean;
  isMyOwnBoard: boolean;
  canEdit: boolean;
  tasks: BoardTask[];
  /** Boards to jump to from the title - only for people with team access. */
  switcher?: { id: string; label: string; href: string }[] | null;
  /** Inside the person Board page, which draws the shared header itself. */
  hideHeader?: boolean;
  /** Controlled by that shared header's ★ Starred button. */
  starredOnly?: boolean;
  /** A task to scroll to and flash (from Dashboard > Action items). */
  focusId?: string | null;
  /** The shared task status list, and whether this viewer may edit it. */
  statuses?: StatusItem[];
  canEditStatuses?: boolean;
  /** The shared priority list (edited by the same people). */
  priorities?: StatusItem[];
}) {
  const router = useRouter();
  const [, startT] = useTransition();
  const [tasks, setTasks] = useState<BoardTask[]>(incoming);
  const [detail, setDetail] = useState<BoardTask | null>(null);
  const [confirming, setConfirming] = useState<BoardTask | null>(null);
  const [starredOnlyOwn, setStarredOnly] = useState(false);
  const starredOnly = starredOnlyProp ?? starredOnlyOwn;


  const sig = incoming.map((t) => `${t.id}:${t.status}:${t.title}:${t.probability}:${t.weekOf}:${t.campaignId}:${t.starred}:${t.description}:${t.deadlineISO}:${t.startDateISO}:${t.goalStatusId}:${t.priorityId}`).join("|");
  useEffect(() => { setTasks(incoming); }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps

  const patch = (id: string, u: Partial<BoardTask>) => setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, ...u } : t)));
  // Change one thing at once on screen; put it back if the save fails.
  function save(fn: () => Promise<{ ok: boolean; message?: string }>) {
    startT(async () => {
      const res = await fn();
      if (!res.ok) { setTasks(incoming); alert(res.message || "Couldn't save that."); }
      router.refresh();
    });
  }

  async function addTask(n: NewTask) {
    const res = await addTaskAction(boardId, n.title, n.status, n.deadline, { startDate: n.startDate, statusId: n.statusId, priorityId: n.priorityId });
    if (res.ok) router.refresh();
    return res;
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

  // Over to the Weekly goals half of the same Board.
  function moveToGoals(id: string) {
    setTasks((prev) => prev.filter((t) => t.id !== id));
    startT(async () => {
      const res = await setTaskIsGoalAction(id, true);
      if (!res.ok) { setTasks(incoming); alert(res.message || "Couldn't move that task."); }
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

  // Optimistic update for task detail modal saves - cards update immediately
  function handleTaskUpdate(id: string, updates: Partial<BoardTask>) {
    setTasks((prev) => prev.map((t) => t.id === id ? { ...t, ...updates } : t));
    if (detail?.id === id) setDetail((d) => d ? { ...d, ...updates } : null);
  }

  // Nothing ticked shows everything; ticking shows tasks that match any ticked option.
  const boardListTasks = starredOnly ? tasks.filter((t) => t.starred) : tasks;

  const nsCount = tasks.filter((t) => t.status === "NOT_STARTED").length;
  const ipCount = tasks.filter((t) => t.status === "IN_PROGRESS").length;
  const doneCount = tasks.filter((t) => t.status === "COMPLETE").length;

  return (
    <div className="full-bleed">
      {/* Header (shared boards; the person Board page draws its own) */}
      {!hideHeader && (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, flexWrap: "wrap", marginBottom: 14 }}>
        {switcher && switcher.length > 1 ? (
          <BoardSwitcher title={boardName} boards={switcher} currentId={boardId} />
        ) : (
          <h1 style={{ fontSize: "clamp(28px,4.5vw,40px)", margin: 0 }}>{boardName}</h1>
        )}
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          {/* Starred only */}
          <button type="button" onClick={() => setStarredOnly((v) => !v)} aria-pressed={starredOnly}
            style={{ display: "inline-flex", alignItems: "center", gap: 7, fontFamily: "var(--font-sans)", fontSize: 13, fontWeight: 600, padding: "8px 16px", borderRadius: 999, cursor: "pointer", background: starredOnly ? "#c99a17" : "var(--sheet)", color: starredOnly ? "#fff" : "var(--ink)", border: starredOnly ? "1.5px solid #c99a17" : "1.5px solid var(--line)" }}>
            ★ Starred
          </button>
        </div>
      </div>
      )}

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

      <StatusProvider scope="TASK" statuses={statuses} canEdit={canEditStatuses}>
        <StatusProvider scope="PRIORITY" statuses={priorities} canEdit={canEditStatuses}>
          {renderMainView(boardListTasks)}
        </StatusProvider>
      </StatusProvider>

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
      return (
        <TaskList
          tasks={filteredTasks.map((t) => ({
            id: t.id, title: t.title, status: t.status,
            deadline: t.deadline, deadlineISO: t.deadlineISO, startDateISO: t.startDateISO,
            goalStatusId: t.goalStatusId, priorityId: t.priorityId,
            assignedBy: t.assignedBy, starred: t.starred,
            isWeeklyGoal: t.isWeeklyGoal,
            isTicket: t.isTicket,
            editable: t.editable,
            description: t.description,
          }))}
          canEdit={canEdit}
          focusId={focusId}
          onOpen={(id) => { const t = tasks.find((x) => x.id === id); if (t) setDetail(t); }}
          onMove={moveTask}
          onRemove={removeTask}
          onMoveToGoals={isPersonal ? moveToGoals : undefined}
          onToggleStar={toggleStar}
          onReorder={handleReorder}
          onDeadline={(id, date) => {
            // Show the new date at once; the server's label replaces it on refresh.
            setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, deadlineISO: date || null, deadline: date || null } : t)));
            startT(async () => {
              const res = await setTaskDeadlineAction(id, date);
              if (!res.ok) { setTasks(incoming); alert(res.message || "Couldn't change the deadline."); }
              router.refresh();
            });
          }}
          onStartDate={(id, date) => { patch(id, { startDateISO: date || null }); save(() => setTaskStartDateAction(id, date)); }}
          onStatus={(id, statusId) => {
            const st = statuses.find((x) => x.id === statusId);
            if (!st) return;
            patch(id, { status: st.category, goalStatusId: st.id });
            save(() => setGoalStatusAction(id, statusId));
          }}
          onRename={(id, title) => { patch(id, { title }); save(() => renameTaskAction(id, title)); }}
          onPriority={(id, priorityId) => { patch(id, { priorityId }); save(() => setTaskPriorityAction(id, priorityId)); }}
          onAddTask={canEdit ? addTask : undefined}
          columnsMenu
        />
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
    // Optimistic update - closes immediately, cards update live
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

export function BoardSwitcher({ title, boards, currentId }: { title: string; boards: { id: string; label: string; href: string }[]; currentId: string }) {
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



const labelStyle: React.CSSProperties = { display: "block", fontSize: 11, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--soft)", fontWeight: 700, marginBottom: 5 };

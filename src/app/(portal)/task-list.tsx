"use client";

import React, { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ConfirmDialog } from "./confirm";
import { DatePicker } from "./timeoff/timeoff-client";
import { PillSelect, type PillOption } from "./pill";
import { StatusPill, PriorityPill, useListEditors, useStatuses, usePriorities } from "./status-list";
import { useColumnLayout, ColumnHeads, ColumnsButton, type ColumnDef } from "./table-columns";
import { SelectionBar, RowCheckbox } from "./selection-bar";

export type TaskStatus = "NOT_STARTED" | "IN_PROGRESS" | "COMPLETE";

/** The three status values, in the order work moves through them. */
export const TASK_COLUMNS: {
  id: TaskStatus;
  label: string;
  dot: string;
  filled: boolean;
}[] = [
  { id: "NOT_STARTED", label: "Not started", dot: "var(--soft)", filled: false },
  { id: "IN_PROGRESS", label: "In Progress", dot: "var(--accent, #4b3fd6)", filled: false },
  { id: "COMPLETE", label: "Complete", dot: "var(--ok, #2f9e6b)", filled: true },
];

const STATUS_ORDER: Record<TaskStatus, number> = { NOT_STARTED: 0, IN_PROGRESS: 1, COMPLETE: 2 };

const STATUS_OPTIONS: PillOption[] = [
  { value: "NOT_STARTED", label: "Not started", tone: "blue" },
  { value: "IN_PROGRESS", label: "In Progress", tone: "amber" },
  { value: "COMPLETE", label: "Complete", tone: "green" },
];

export type ListTask = {
  id: string;
  title: string;
  status: TaskStatus;
  deadline: string | null;
  deadlineISO?: string | null;
  startDateISO?: string | null;
  /** The status picked from the shared task list, when the Board has one. */
  goalStatusId?: string;
  priorityId?: string;
  assignedBy: string | null;
  assignedTo?: string | null;
  starred: boolean;
  isWeeklyGoal?: boolean;
  isTicket?: boolean;
  /** Overrides the list's canEdit for this one row (e.g. a task the viewer added). */
  editable?: boolean;
  description?: string | null;
};

// Resizable, movable and hideable, like the Weekly goals table. The task column
// takes whatever the others leave.
type ColKey = "task" | "assigned" | "start" | "deadline" | "status" | "priority" | "actions";
const COLUMNS: ColumnDef<ColKey>[] = [
  { key: "task", label: "Task" },
  { key: "assigned", label: "Assigned", width: 130, hideable: true },
  { key: "start", label: "Start date", width: 115, hideable: true },
  { key: "deadline", label: "Deadline", width: 115, hideable: true },
  { key: "status", label: "Status", width: 125, hideable: true },
  { key: "priority", label: "Priority", width: 100, hideable: true },
  { key: "actions", label: "", width: 44, fixed: true },
];

export type NewTask = { title: string; status: TaskStatus; deadline: string; startDate: string; statusId?: string; priorityId?: string };

export function TaskList({
  tasks,
  canEdit = false,
  onOpen,
  onMove,
  onRemove,
  onMoveToGoals,
  onToggleStar,
  onRename,
  onDeadline,
  onStartDate,
  onStatus,
  onPriority,
  onAddTask,
  columnsMenu = false,
  header,
  focusId = null,
  onReorder,
}: {
  tasks: ListTask[];
  canEdit?: boolean;
  onOpen?: (id: string) => void;
  onMove?: (id: string, status: TaskStatus) => void;
  onRemove?: (id: string) => void;
  /** "Move to Goals" in a row's ⋯ menu. */
  onMoveToGoals?: (id: string) => void;
  onToggleStar?: (id: string) => void;
  /** Rename in place by clicking a title. */
  onRename?: (id: string, title: string) => void;
  onDeadline?: (id: string, date: string) => void;
  onStartDate?: (id: string, date: string) => void;
  /** A status picked from the shared task list (inside a StatusProvider). */
  onStatus?: (id: string, statusId: string) => void;
  /** A priority from the shared list (inside a PRIORITY StatusProvider). */
  onPriority?: (id: string, priorityId: string) => void;
  /** Show the Hide columns button above the table. */
  columnsMenu?: boolean;
  /** Shown above the toolbar; both stay put while the rows scroll (Board page). */
  header?: React.ReactNode;
  /** A task to scroll to and flash. */
  focusId?: string | null;
  /** Adds a task; the list draws its own new-task row. */
  onAddTask?: (task: NewTask) => Promise<{ ok: boolean; message?: string }>;
  onReorder?: (status: TaskStatus, orderedIds: string[]) => void;
}) {
  const layout = useColumnLayout("aydus.tasks", COLUMNS);
  const listEditors = useListEditors();
  // Rows ticked for the bottom bar; anything no longer listed drops out.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const toggleSelect = (id: string) => setSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const selectedIds = [...selected].filter((id) => tasks.some((t) => t.id === id));
  const clearSelection = () => setSelected(new Set());
  const { cols, fixedTotal } = layout;
  const [confirming, setConfirming] = useState<ListTask | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overRowId, setOverRowId] = useState<string | null>(null);
  const [overBelow, setOverBelow] = useState(false);
  // Completed tasks fold away under their own row, closed until opened.
  const [showDone, setShowDone] = useState(() => !!focusId && tasks.some((t) => t.id === focusId && t.status === "COMPLETE"));

  const sorted = [...tasks].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);
  const hasTags = tasks.some((t) => t.isWeeklyGoal || t.isTicket);

  const showAdd = Boolean(canEdit && onAddTask);
  const [adding, setAdding] = useState(false);

  if (sorted.length === 0 && !showAdd) {
    return (
      <div>
        {header}
        <div className="card" style={{ padding: "38px 26px", textAlign: "center" }}>
          <p className="serif muted" style={{ fontSize: 17, margin: 0 }}>Nothing on this board yet.</p>
        </div>
      </div>
    );
  }

  function handleDrop(overTaskId: string) {
    const dragged = tasks.find((t) => t.id === dragId);
    const over = tasks.find((t) => t.id === overTaskId);
    if (!dragged || !over || dragged.id === over.id || dragged.status !== over.status) return;

    // Reorder within the same status group.
    const group = sorted.filter((t) => t.status === dragged.status).map((t) => t.id);
    const fromIdx = group.indexOf(dragged.id);
    const toIdx = group.indexOf(over.id);
    if (fromIdx === -1 || toIdx === -1) return;
    group.splice(fromIdx, 1);
    group.splice(overBelow ? toIdx + 1 : toIdx, 0, dragged.id);
    onReorder?.(dragged.status, group);
  }

  function handleDropEnd() {
    setDragId(null);
    setOverRowId(null);
  }

  // Find the first task ID of each new status group for divider styling.
  const statusFirstId = new Set<string>();
  let lastStatus: TaskStatus | null = null;
  for (const t of sorted) {
    if (t.status !== lastStatus) { statusFirstId.add(t.id); lastStatus = t.status; }
  }

  return (
    <div>
      {(header || columnsMenu) && (
        <div className={header ? "board-sticky" : undefined}>
          {header}
          {columnsMenu && (
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
              <ColumnsButton layout={layout} editItems={listEditors} />
            </div>
          )}
        </div>
      )}
      <div className="board-scroll">
      <table className={`board-table${selectedIds.length ? " selecting" : ""}`} style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed", minWidth: fixedTotal ?? 640 }}>
        <ColumnHeads
          layout={layout}
          extra={{
            ...(showAdd ? { actions: (
              <span style={{ display: "flex", justifyContent: "flex-end" }}>
                <button
                  type="button"
                  onClick={() => setAdding((v) => !v)}
                  title="Add a task"
                  style={{ background: "none", border: "none", cursor: "pointer", color: "var(--soft)", fontSize: 19, lineHeight: 1, padding: "0 4px" }}
                >
                  +
                </button>
              </span>
            ) } : {}),
          }}
        />
        <tbody>
          {showAdd && adding && <AddTaskRow cols={cols} onAdd={onAddTask!} onClose={() => setAdding(false)} />}

          {sorted.map((t, i) => {
            const firstDone = t.status === "COMPLETE" && (i === 0 || sorted[i - 1].status !== "COMPLETE");
            const doneCount = sorted.filter((x) => x.status === "COMPLETE").length;
            const toggleRow = firstDone ? (
              <tr key="done-toggle">
                <td colSpan={cols.length} style={{ padding: "14px 0 10px", borderTop: i > 0 ? "2px solid var(--line)" : undefined }}>
                  <button
                    type="button"
                    onClick={() => setShowDone((v) => !v)}
                    aria-expanded={showDone}
                    style={{ display: "inline-flex", alignItems: "center", gap: 8, background: "none", border: "none", padding: 0, cursor: "pointer", color: "var(--soft)", fontFamily: "var(--font-sans)", fontSize: 12, fontWeight: 700, letterSpacing: ".12em", textTransform: "uppercase" }}
                  >
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"
                      style={{ transform: showDone ? "none" : "rotate(-90deg)", transition: "transform .15s" }}>
                      <path d="M6 9l6 6 6-6" />
                    </svg>
                    Completed tasks ({doneCount})
                  </button>
                </td>
              </tr>
            ) : null;
            if (t.status === "COMPLETE" && !showDone) return toggleRow;
            const isFirst = statusFirstId.has(t.id) && i > 0 && !firstDone;
            const isOver = overRowId === t.id;
            const sameDrag = dragId ? (tasks.find((x) => x.id === dragId)?.status === t.status) : false;
            return (
              <React.Fragment key={t.id}>
              {toggleRow}
              <TaskRow
                task={t}
                selected={selected.has(t.id)}
                onSelect={(canEdit || !!t.editable) && !t.isTicket ? () => toggleSelect(t.id) : undefined}
                cols={cols}
                canEdit={(canEdit || !!t.editable) && !t.isTicket}
                canStar={canEdit || !!t.editable}
                highlighted={t.id === focusId}
                hasTags={hasTags}
                last={i === sorted.length - 1}
                statusDivider={isFirst}
                dragId={dragId}
                isOver={isOver && sameDrag}
                overBelow={overBelow}
                canReorder={Boolean(onReorder && canEdit)}
                onOpen={onOpen}
                onMove={onMove}
                onToggleStar={onToggleStar}
                onRename={onRename}
                onDeadline={onDeadline}
                onStartDate={onStartDate}
                onStatus={onStatus}
                onPriority={onPriority}
                onDelete={onRemove ? () => setConfirming(t) : undefined}
                onMoveToGoals={onMoveToGoals && !t.isWeeklyGoal && !t.isTicket ? () => onMoveToGoals(t.id) : undefined}
                onDragStart={() => setDragId(t.id)}
                onDragOver={(below) => { setOverRowId(t.id); setOverBelow(below); }}
                onDrop={() => { handleDrop(t.id); handleDropEnd(); }}
                onDragEnd={handleDropEnd}
              />
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
      </div>

      <SelectionBar
        count={selectedIds.length}
        noun="task"
        onClear={clearSelection}
        onStatus={onStatus ? (sid) => selectedIds.forEach((id) => onStatus(id, sid)) : undefined}
        onPriority={onPriority ? (pid) => selectedIds.forEach((id) => onPriority(id, pid)) : undefined}
        onStartDate={onStartDate ? (d) => selectedIds.forEach((id) => onStartDate(id, d)) : undefined}
        onDeadline={onDeadline ? (d) => selectedIds.forEach((id) => onDeadline(id, d)) : undefined}
        moveLabel="Move to Goals"
        onMove={onMoveToGoals ? () => { selectedIds.forEach(onMoveToGoals); clearSelection(); } : undefined}
        onDelete={onRemove ? () => { selectedIds.forEach(onRemove); clearSelection(); } : undefined}
      />

      {confirming && (
        <ConfirmDialog
          title="Delete this task?"
          body={<>"{confirming.title}" will be removed from the board. This can't be undone.</>}
          confirmLabel="Delete task"
          onCancel={() => setConfirming(null)}
          onConfirm={() => { onRemove?.(confirming.id); setConfirming(null); }}
        />
      )}
    </div>
  );
}

const thStyle: React.CSSProperties = {
  textAlign: "left", padding: "0 16px 12px 0", fontSize: 10.5,
  letterSpacing: ".14em", textTransform: "uppercase", color: "var(--soft)", fontWeight: 700, whiteSpace: "nowrap",
};

const td: React.CSSProperties = { padding: "9px 16px 9px 0", fontSize: 14, verticalAlign: "middle" };

function TaskRow({
  task, cols, selected = false, onSelect, canEdit, canStar, hasTags, highlighted = false, last, statusDivider, dragId, isOver, overBelow, canReorder,
  onOpen, onMove, onToggleStar, onRename, onDeadline, onStartDate, onStatus, onPriority, onDelete, onMoveToGoals,
  onDragStart, onDragOver, onDrop, onDragEnd,
}: {
  task: ListTask;
  cols: ColKey[];
  selected?: boolean;
  onSelect?: () => void;
  canEdit: boolean;
  /** Stars are personal, so a locked row (a ticket) can still be starred. */
  canStar: boolean;
  /** Some row in this list carries a tag, so every row keeps a tag slot. */
  hasTags: boolean;
  /** Scroll to this row and flash it. */
  highlighted?: boolean;
  last: boolean;
  statusDivider: boolean;
  dragId: string | null;
  isOver: boolean;
  overBelow: boolean;
  canReorder: boolean;
  onOpen?: (id: string) => void;
  onMove?: (id: string, status: TaskStatus) => void;
  onToggleStar?: (id: string) => void;
  onRename?: (id: string, title: string) => void;
  onDeadline?: (id: string, date: string) => void;
  onStartDate?: (id: string, date: string) => void;
  onStatus?: (id: string, statusId: string) => void;
  onPriority?: (id: string, priorityId: string) => void;
  onDelete?: () => void;
  onMoveToGoals?: () => void;
  onDragStart: () => void;
  onDragOver: (below: boolean) => void;
  onDrop: () => void;
  onDragEnd: () => void;
}) {
  const { statuses } = useStatuses();
  // Inside a Board the shared status list drives the pill; elsewhere, the three states.
  const useList = statuses.length > 0 && !!onStatus && !!task.goalStatusId;
  const { statuses: priorities } = usePriorities();
  const [menu, setMenu] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const done = task.status === "COMPLETE";
  const rowRef = useRef<HTMLTableRowElement>(null);
  const [flash, setFlash] = useState(highlighted);
  React.useEffect(() => {
    if (!highlighted) return;
    rowRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    setFlash(true);
    const t = setTimeout(() => setFlash(false), 2600);
    return () => clearTimeout(t);
  }, [highlighted]);
  const faded = dragId === task.id;

  function openMenu() {
    const r = menuBtnRef.current?.getBoundingClientRect();
    if (r) setMenuPos({ top: r.bottom + 6, left: Math.max(8, r.right - 150) });
    setMenu(true);
  }

  const topBorder = statusDivider ? "2px solid var(--line)" : (last ? "none" : "1px solid var(--line)");
  const dropLine = isOver
    ? (overBelow
      ? { boxShadow: "0 2px 0 0 var(--accent)" }
      : { boxShadow: "0 -2px 0 0 var(--accent)" })
    : {};

  return (
    <tr
      ref={rowRef}
      draggable={canReorder}
      className={`data-row board-row${done ? " data-row-done" : ""}${selected ? " is-selected" : ""}`}
      style={{ borderBottom: last ? "none" : "1px solid var(--line)", borderTop: topBorder, opacity: faded ? 0.35 : 1, ...dropLine, ...(flash ? { background: "#fff1c2" } : {}), transition: "background 1.2s ease" }}
      onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; onDragStart(); }}
      onDragOver={(e) => {
        if (!dragId) return;
        e.preventDefault();
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        onDragOver(e.clientY > r.top + r.height / 2);
      }}
      onDrop={(e) => { e.preventDefault(); onDrop(); }}
      onDragEnd={onDragEnd}
    >
      {cols.map((k) => (<React.Fragment key={k}>
      {/* Grip handle - only shown when reordering is possible */}
      {k === "task" && (
      <td data-col="task" style={{ ...td, position: "relative", cursor: onOpen ? "pointer" : undefined }} onClick={() => onOpen?.(task.id)} title={onOpen ? "Open task" : undefined}>
        {/* Handle and select box sit in the gutter left of the table. */}
        {(canReorder || onSelect) && (
          <span className="row-gutter" onClick={(e) => e.stopPropagation()}>
            {canReorder
              ? <span className="row-hover" title="Drag to reorder" style={{ color: "var(--faint)", cursor: "grab", fontSize: 13, lineHeight: 1, userSelect: "none" }}>⠿</span>
              : <span style={{ width: 8 }} />}
            {onSelect && <RowCheckbox checked={selected} onChange={onSelect} />}
          </span>
        )}
        <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, overflow: "hidden" }}>
          {/* Same-width slot on every row, tagged or not, so stars and titles line up. */}
          {hasTags && (
            <span style={{ width: 28, flexShrink: 0, display: "inline-flex" }}>
              {task.isWeeklyGoal ? <TaskTag kind="WG" /> : task.isTicket ? <TaskTag kind="T" /> : null}
            </span>
          )}
          {canStar && onToggleStar && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onToggleStar(task.id); }}
              title={task.starred ? "Starred - click to remove" : "Add a star"}
              style={{ background: "none", border: 0, cursor: "pointer", padding: 0, flexShrink: 0, fontSize: 14, lineHeight: 1, color: task.starred ? "#c99a17" : "var(--faint)" }}
            >
              {task.starred ? "★" : "☆"}
            </button>
          )}
          {!canStar && task.starred && <span style={{ color: "#c99a17", flexShrink: 0, fontSize: 14 }}>★</span>}
          {task.description && <DescHoverIcon text={task.description} />}
          <InlineTitle title={task.title} canEdit={canEdit} onRename={onRename ? (t) => onRename(task.id, t) : undefined} />
        </span>
      </td>
      )}

      {k === "assigned" && (
      <td style={{ ...td, overflow: "hidden" }}>
        <span className="faint" style={{ fontSize: 13, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {task.assignedTo ?? task.assignedBy ?? "-"}
        </span>
      </td>
      )}

      {k === "start" && (
      <td style={td}>
        <DatePicker plain clearable value={task.startDateISO ?? ""} disabled={!canEdit || !onStartDate} onChange={(v) => onStartDate?.(task.id, v)} />
      </td>
      )}

      {k === "deadline" && (
      <td style={td}>
        {/* Same as weekly goals: click anywhere in the cell for the calendar. */}
        <DatePicker plain clearable value={task.deadlineISO ?? ""} disabled={!canEdit || !onDeadline} onChange={(v) => onDeadline?.(task.id, v)} />
      </td>
      )}

      {k === "status" && (
      <td style={td}>
        {useList ? (
          <StatusPill value={task.goalStatusId!} disabled={!canEdit} onChange={(v) => onStatus?.(task.id, v)} />
        ) : (
          <PillSelect value={task.status} options={STATUS_OPTIONS} disabled={!canEdit || !onMove} onChange={(v) => onMove?.(task.id, v as TaskStatus)} />
        )}
      </td>
      )}

      {k === "priority" && (
      <td style={td}>
        {priorities.length > 0 && task.priorityId
          ? <PriorityPill value={task.priorityId} disabled={!canEdit || !onPriority} onChange={(v) => onPriority?.(task.id, v)} />
          : <span className="faint" style={{ fontSize: 13 }}>-</span>}
      </td>
      )}

      {k === "actions" && (
      <td style={td}>
        {canEdit && onDelete && (
          <>
            <button ref={menuBtnRef} className="row-hover" type="button" onClick={openMenu} title="Task options"
              style={{ background: "none", border: 0, cursor: "pointer", color: "var(--faint)", fontSize: 15, padding: 0, lineHeight: 1 }}>
              ⋯
            </button>
            {menu && menuPos && createPortal(
              <>
                <div onClick={() => setMenu(false)} style={{ position: "fixed", inset: 0, zIndex: 79 }} />
                <div style={{ position: "fixed", top: menuPos.top, left: menuPos.left, zIndex: 80, minWidth: 150, background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 10, boxShadow: "0 12px 30px rgba(23,21,15,.14)", overflow: "hidden" }}>
                  {onMoveToGoals && (
                    <button type="button" onClick={() => { setMenu(false); onMoveToGoals(); }} style={menuItem("var(--ink)")}>Move to Goals</button>
                  )}
                  <button type="button" onClick={() => { setMenu(false); onDelete(); }} style={menuItem("var(--err)")}>Delete Task</button>
                </div>
              </>,
              document.body
            )}
          </>
        )}
      </td>
      )}
      </React.Fragment>))}
    </tr>
  );
}

/** Short tags before the star: WG = weekly goal, T = ticket. */
export function TaskTag({ kind }: { kind: "WG" | "T" }) {
  const ticket = kind === "T";
  return (
    <span
      title={ticket ? "Ticket - resolve it on the Tickets page" : "Weekly goal"}
      style={{
        flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center",
        width: 26, height: 18, borderRadius: 999, fontSize: 9.5, fontWeight: 700,
        letterSpacing: ".04em", color: "#fff", background: ticket ? "#c2410c" : "var(--accent, #4b3fd6)",
      }}
    >
      {kind}
    </span>
  );
}

/**
 * The description, shown on hover. Drawn on <body> at the icon's screen spot,
 * since the table cell it sits in hides anything that spills out of it.
 */
/**
 * A new task, filled in straight in a row that looks like the rest: name,
 * deadline and status. Clicking outside the row saves it once it has a name;
 * an unnamed row just stays. Enter saves it too; Esc (or + again) removes it.
 */
function AddTaskRow({
  cols, onAdd, onClose,
}: {
  cols: ColKey[];
  onAdd: (task: NewTask) => Promise<{ ok: boolean; message?: string }>;
  onClose: () => void;
}) {
  const { statuses } = useStatuses();
  // The first "Not started" in the shared list, when the Board has one.
  const defaultStatusId = statuses.find((x) => x.builtIn && x.category === "NOT_STARTED")?.id ?? "";
  const [title, setTitle] = useState("");
  const [deadline, setDeadline] = useState("");
  const [start, setStart] = useState("");
  const [status, setStatus] = useState<TaskStatus>("NOT_STARTED");
  const [statusId, setStatusId] = useState(defaultStatusId);
  const { statuses: priorities } = usePriorities();
  const defaultPriorityId = priorities.find((x) => x.id === "prio-normal")?.id ?? priorities[0]?.id ?? "";
  const [priorityId, setPriorityId] = useState(defaultPriorityId);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const rowRef = useRef<HTMLTableRowElement>(null);
  const latest = useRef({ title, deadline, start, status, statusId, priorityId });
  latest.current = { title, deadline, start, status, statusId, priorityId };

  async function commit(keepOpen: boolean) {
    const t = latest.current.title.trim();
    if (!t || busy.current) return;
    busy.current = true;
    setSaving(true);
    setErr("");
    const v = latest.current;
    const picked = statuses.find((x) => x.id === v.statusId);
    const res = await onAdd({ title: t, status: picked?.category ?? v.status, deadline: v.deadline, startDate: v.start, statusId: picked?.id, priorityId: v.priorityId || undefined });
    busy.current = false;
    setSaving(false);
    if (!res.ok) { setErr(res.message || "Couldn't add that task."); return; }
    setTitle(""); setDeadline(""); setStart(""); setStatus("NOT_STARTED"); setStatusId(defaultStatusId); setPriorityId(defaultPriorityId);
    if (keepOpen) inputRef.current?.focus(); else onClose();
  }

  React.useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (rowRef.current?.contains(t) || t.closest?.("[data-datepicker-panel], [data-new-row-menu]")) return;
      // Nothing entered at all: just close. Anything filled in keeps the row.
      const v = latest.current;
      if (!v.title.trim() && !v.deadline && !v.start && v.status === "NOT_STARTED" && v.statusId === defaultStatusId && v.priorityId === defaultPriorityId) { onClose(); return; }
      void commit(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <tr ref={rowRef} style={{ borderBottom: "1px solid var(--line)" }}>
        {cols.map((k) => (<React.Fragment key={k}>
        {k === "task" && (
        <td data-col="task" style={td}>
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ width: 13, flexShrink: 0 }} />
            <input
              ref={inputRef}
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") { e.preventDefault(); void commit(false); }
                if (e.key === "Escape") onClose();
              }}
              placeholder="New task"
              disabled={saving}
              style={{ ...plain, flex: 1, border: "none", outline: "none", background: "transparent", cursor: "text" }}
            />
          </span>
        </td>
        )}
        {k === "assigned" && <td style={td}><span className="faint" style={{ fontSize: 13 }}>-</span></td>}
        {k === "start" && <td style={td}><DatePicker plain clearable value={start} onChange={setStart} /></td>}
        {k === "deadline" && <td style={td}><DatePicker plain clearable value={deadline} onChange={setDeadline} /></td>}
        {k === "status" && (
          <td style={td}>
            {defaultStatusId
              ? <StatusPill value={statusId} onChange={setStatusId} />
              : <PillSelect value={status} options={STATUS_OPTIONS} onChange={(v) => setStatus(v as TaskStatus)} />}
          </td>
        )}
        {k === "priority" && (
          <td style={td}>{defaultPriorityId ? <PriorityPill value={priorityId} onChange={setPriorityId} /> : null}</td>
        )}
        {k === "actions" && <td style={td}><NewRowMenu onDiscard={onClose} /></td>}
        </React.Fragment>))}
      </tr>
      {err && (
        <tr><td colSpan={cols.length} style={{ padding: "6px 0 10px", fontSize: 12.5, color: "var(--err)" }}>{err}</td></tr>
      )}
    </>
  );
}

function DescHoverIcon({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  return (
    <span
      ref={ref}
      style={{ display: "inline-flex", alignItems: "center", flexShrink: 0 }}
      onMouseEnter={() => {
        const r = ref.current?.getBoundingClientRect();
        if (r) setPos({ top: r.top - 8, left: Math.min(r.left, window.innerWidth - 250) });
      }}
      onMouseLeave={() => setPos(null)}
    >
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--soft)" strokeWidth="2.2" strokeLinecap="round">
        <line x1="4" y1="7" x2="20" y2="7" /><line x1="4" y1="12" x2="16" y2="12" /><line x1="4" y1="17" x2="11" y2="17" />
      </svg>
      {pos && createPortal(
        <span style={{ position: "fixed", top: pos.top, left: pos.left, transform: "translateY(-100%)", zIndex: 9999, width: 240, maxWidth: "80vw", background: "var(--sheet)", color: "var(--ink)", border: "1px solid var(--line)", borderRadius: 10, padding: "10px 12px", fontFamily: "var(--font-serif, Georgia, serif)", fontSize: 13, lineHeight: 1.5, whiteSpace: "pre-wrap", wordBreak: "break-word", maxHeight: 220, overflow: "auto", boxShadow: "0 12px 28px rgba(23,21,15,.14)", pointerEvents: "none" }}>
          {text}
        </span>,
        document.body
      )}
    </span>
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

/**
 * A row's title: click the words to edit them in place (Enter or click away
 * saves, Esc cancels). Clicks on the rest of the cell fall through to the
 * row, which opens the popup.
 */
export function InlineTitle({ title, canEdit, onRename, wrap = false }: {
  title: string; canEdit: boolean; onRename?: (title: string) => void; wrap?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const editable = canEdit && !!onRename;

  function done(save: boolean) {
    setEditing(false);
    const t = draft.trim();
    if (save && t && t !== title) onRename?.(t);
  }

  if (editing) {
    return (
      <input
        autoFocus
        value={draft}
        maxLength={300}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => done(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); done(true); }
          if (e.key === "Escape") { setDraft(title); done(false); }
        }}
        style={{ ...plain, cursor: "text", flex: 1, minWidth: 80, padding: "1px 6px", margin: "-2px 0 -2px -7px", border: "1px solid var(--line)", borderRadius: 6, background: "var(--sheet)", outline: "none" }}
      />
    );
  }
  return (
    <span
      onClick={editable ? (e) => { e.stopPropagation(); setDraft(title); setEditing(true); } : undefined}
      title={editable ? "Click to rename" : undefined}
      style={{
        ...plain, display: "inline", minWidth: 0, cursor: editable ? "text" : "pointer",
        ...(wrap ? { whiteSpace: "normal", wordBreak: "break-word" } : { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }),
      }}
    >
      {title}
    </span>
  );
}

/** The ⋯ on a new, unsaved row: Discard. Its menu counts as part of the row. */
export function NewRowMenu({ onDiscard }: { onDiscard: () => void }) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={ref} type="button" title="Row options" aria-label="Row options"
        onClick={() => { const r = ref.current?.getBoundingClientRect(); if (r) setPos({ top: r.bottom + 6, left: Math.max(8, r.right - 150) }); }}
        style={{ background: "none", border: 0, cursor: "pointer", color: "var(--faint)", fontSize: 15, padding: 0, lineHeight: 1 }}>
        ⋯
      </button>
      {pos && createPortal(
        <div data-new-row-menu>
          <div onClick={() => setPos(null)} style={{ position: "fixed", inset: 0, zIndex: 79 }} />
          <div style={{ position: "fixed", top: pos.top, left: pos.left, zIndex: 80, minWidth: 150, background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 10, boxShadow: "0 12px 30px rgba(23,21,15,.14)", overflow: "hidden" }}>
            <button type="button" onClick={() => { setPos(null); onDiscard(); }} style={menuItem("var(--err)")}>Discard</button>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}

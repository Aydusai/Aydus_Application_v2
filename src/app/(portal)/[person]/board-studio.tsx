"use client";

import { Fragment, createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  addTaskAction, addWeeklyGoalAction, deleteTaskAction, moveTaskAction, renameTaskAction,
  setTaskDeadlineAction, setTaskDescriptionAction, setTaskIsGoalAction, setTaskPriorityAction,
  setTaskProbabilityAction, setTaskStartDateAction, setTaskAssigneesAction, toggleTaskStarAction, saveWeeklyGoalNoteAction,
  listBoardLogsAction, carryForwardAction, undoCarryForwardAction, reorderTasksAction,
} from "@/app/actions";
import type { BoardTask, TaskStatus } from "../kanban/kanban-client";
import type { PersonNote, GoalStatus } from "../weekly-goals/weekly-goals-client";
import { StatusProvider, PriorityPill, usePriorities } from "../status-list";
import { InlineTitle } from "../task-list";
import { DateRangeCell } from "../date-range";
import { PersonAvatar } from "../avatar";
import { ConfirmDialog } from "../confirm";
import { KanbanView, PPicker, pValue, type KanbanLane } from "./kanban-view";
import { DescriptionField } from "../linkify";

/**
 * A person's Board: weekly goals and tasks in one list, a week at a time.
 * Inside each week, work sits under To do, In progress and Completed, so a
 * row's place is its status; hover a row to move it on. Goals and tasks keep
 * their own records (and their own permissions) - this only shows them
 * together.
 */

type Kind = "goal" | "task";
type Item = BoardTask & { kind: Kind; canEdit: boolean };
type Section = { key: TaskStatus; label: string; dot: string };

const SECTIONS: Section[] = [
  { key: "NOT_STARTED", label: "To do", dot: "#CBD5E1" },
  { key: "IN_PROGRESS", label: "In progress", dot: "#F5B700" },
  { key: "PARTLY_DONE", label: "Partly done", dot: "#8A6414" },
  { key: "COMPLETE", label: "Completed", dot: "var(--studio-mint-ink)" },
];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const NO_DATE = "nodate";

function mondayOf(iso: string): string {
  const d = new Date(iso + "T00:00:00Z");
  const dow = d.getUTCDay();
  d.setUTCDate(d.getUTCDate() + (dow === 0 ? -6 : 1 - dow));
  return d.toISOString().slice(0, 10);
}
function addDays(iso: string, n: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function short(iso: string): string {
  const d = new Date(iso + "T00:00:00Z");
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
function weekLabel(monday: string): string {
  const sat = addDays(monday, 5);
  const a = new Date(monday + "T00:00:00Z"), b = new Date(sat + "T00:00:00Z");
  return a.getUTCMonth() === b.getUTCMonth()
    ? `${a.getUTCDate()} - ${b.getUTCDate()} ${MONTHS[a.getUTCMonth()]}`
    : `${short(monday)} - ${short(sat)}`;
}
/** Today in India time, as the rest of the Board counts it. */
function todayISO(): string {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}
function weekOfItem(t: Item): string {
  if (t.deadlineISO) return mondayOf(t.deadlineISO);
  if (t.kind === "goal" && t.weekOf) return t.weekOf;
  return t.startDateISO ? mondayOf(t.startDateISO) : NO_DATE;
}

type TasksView = { boardId: string; canEdit: boolean; tasks: BoardTask[]; priorities: GoalStatus[]; canEditStatuses: boolean };
type GoalsView = { boardId: string; tasks: BoardTask[]; note?: PersonNote; priorities: GoalStatus[]; canEditPriorities: boolean };

export function BoardStudio(props: {
  title: string;
  ownerName: string;
  /** The Board's person: "Add" opens the menu's Add task box with them picked. */
  ownerId: string;
  /** Who's looking: a new row is assigned by them. */
  viewerName: string;
  boardId: string;
  switcher: { id: string; label: string; href: string }[] | null;
  goals: GoalsView | null;
  tasks: TasksView | null;
  focusId?: string | null;
  /** Inside a space: the space's own header stands in for the Board's. */
  embedded?: boolean;
  /** A space's members: the By column becomes Assigned to, picked from these. */
  people?: { id: string; name: string }[];
}) {
  const priorities = props.goals?.priorities ?? props.tasks?.priorities ?? [];
  const canEditPriorities = !!(props.goals?.canEditPriorities || props.tasks?.canEditStatuses);
  return (
    <StatusProvider scope="PRIORITY" statuses={priorities} canEdit={canEditPriorities}>
      <SpacePeople.Provider value={props.people ?? null}>
        <BoardInner {...props} />
      </SpacePeople.Provider>
    </StatusProvider>
  );
}

function BoardInner({
  title, ownerName, ownerId, boardId, goals, tasks, focusId = null, embedded = false,
}: {
  title: string; ownerName: string; ownerId: string; viewerName: string; boardId: string;
  switcher: { id: string; label: string; href: string }[] | null;
  goals: GoalsView | null; tasks: TasksView | null; focusId?: string | null; embedded?: boolean;
}) {
  const router = useRouter();
  const [, startT] = useTransition();
  const spacePeople = useContext(SpacePeople);

  const incoming: Item[] = useMemo(() => [
    // A carried-forward original is a record now: shown, greyed, not edited.
    ...(goals?.tasks ?? []).map((t) => ({ ...t, createdByName: t.createdByName ?? (embedded ? null : ownerName), createdById: t.createdByName ? t.createdById ?? null : (embedded ? null : ownerId), kind: "goal" as const, canEdit: !t.carriedToWeek })),
    ...(tasks?.tasks ?? []).map((t) => ({ ...t, createdByName: t.createdByName ?? (embedded ? null : ownerName), createdById: t.createdByName ? t.createdById ?? null : (embedded ? null : ownerId), kind: "task" as const, canEdit: !!(tasks?.canEdit || t.editable) && !t.isTicket && !t.carriedToWeek })),
  ], [goals, tasks, ownerName, ownerId, embedded]);
  const sig = incoming.map((t) => `${t.id}:${t.status}:${t.title}:${t.probability}:${t.weekOf}:${t.description}:${t.deadlineISO}:${t.startDateISO}:${t.priorityId}:${t.starred}:${t.isWeeklyGoal}:${t.carriedToWeek}:${(t.assignees ?? []).map((x) => x.id).join(",")}`).join("|");
  const [items, setItems] = useState<Item[]>(incoming);
  useEffect(() => { setItems(incoming); }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps

  const both = !!goals && !!tasks;
  const [filter, setFilter] = useState<"all" | Kind>("all");
  // Lets the menu's "Add task/goal" pick this Board's person while it's open.
  useEffect(() => {
    if (embedded) return;
    document.documentElement.dataset.boardOwner = ownerId;
    return () => { if (document.documentElement.dataset.boardOwner === ownerId) delete document.documentElement.dataset.boardOwner; };
  }, [ownerId, embedded]);
  const [query, setQuery] = useState("");
  // List or Board (kanban), remembered in this browser.
  const [view, setView] = useState<"list" | "board">("list");
  // The board (columns) view is retired: the list is the only view now.
  const pickView = (v: "list" | "board") => { setView(v); try { localStorage.setItem("aydus.board.view", v); } catch { /* private browsing */ } };
  const cols = useHiddenCols();
  // Column hiding went with the filter button: every column shows.
  const hide = NO_HIDDEN;
  const [adding, setAdding] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [notepad, setNotepad] = useState(false);
  const [logsOpen, setLogsOpen] = useState(false);
  // Weeks picked in the week menu; null means every week.
  const [pickedWeeks, setPickedWeeks] = useState<Set<string> | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  // Last week starts open; this remembers a hand fold of it.
  const [closedLast, setClosedLast] = useState(false);

  const today = todayISO();
  const thisWeek = mondayOf(today);

  // ── saves: change it on screen at once, put it back if the save fails ──
  const patch = (id: string, u: Partial<Item>) => setItems((prev) => prev.map((t) => (t.id === id ? { ...t, ...u } : t)));
  const run = (fn: () => Promise<{ ok: boolean; message?: string }>) =>
    startT(async () => {
      const res = await fn();
      if (!res.ok) { setItems(incoming); alert(res.message || "Couldn't save that."); }
      router.refresh();
    });
  // An add shows at once as a greyed row; the saved one replaces it on refresh.
  const addNow = (d: NewItem, save: () => Promise<{ ok: boolean; message?: string }>) => {
    const id = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const tmp: Item = {
      id, title: d.title, status: "NOT_STARTED", description: d.description || null, deadline: null,
      deadlineISO: d.deadline || null, startDateISO: d.start || null, priorityId: d.priorityId || undefined,
      assignedBy: null, createdByName: null, starred: false, isAssigned: false, isSelfAssigned: false,
      probability: 0, isWeeklyGoal: d.kind === "goal", weekOf: d.kind === "goal" ? d.week : null,
      campaignId: null, order: Number.MAX_SAFE_INTEGER, kind: d.kind, canEdit: false,
    };
    setItems((prev) => [...prev, tmp]);
    startT(async () => {
      const res = await save().catch(() => ({ ok: false, message: "Couldn't add that. Check your connection and try again." }));
      if (!res.ok) { setItems((prev) => prev.filter((x) => x.id !== id)); alert(`"${d.title}" wasn't added: ${res.message || "Couldn't add that."}`); }
      router.refresh();
    });
  };
  const opened2 = (wk: string | null) => { if (wk) { setOpened((p) => new Set(p).add(wk)); setPickedWeeks((p) => (p ? new Set(p).add(wk) : p)); } };
  const actions: RowActions = {
    move: (id, status) => { patch(id, { status }); run(() => moveTaskAction(id, status)); },
    rename: (id, t) => { patch(id, { title: t }); run(() => renameTaskAction(id, t)); },
    priority: (id, p) => { patch(id, { priorityId: p }); run(() => setTaskPriorityAction(id, p)); },
    deadline: (id, d) => {
      const it = items.find((x) => x.id === id);
      patch(id, { deadlineISO: d || null, deadline: d ? short(d) : null, ...(it?.kind === "goal" && d ? { weekOf: mondayOf(d) } : {}) });
      run(() => setTaskDeadlineAction(id, d));
    },
    start: (id, d) => { patch(id, { startDateISO: d || null }); run(() => setTaskStartDateAction(id, d)); },
    dates: (id, st, en) => {
      const it = items.find((x) => x.id === id);
      if (!it) return;
      patch(id, { startDateISO: st || null, deadlineISO: en || null, deadline: en ? short(en) : null, ...(it.kind === "goal" && en ? { weekOf: mondayOf(en) } : {}) });
      startT(async () => {
        const saves: Promise<{ ok: boolean; message?: string }>[] = [];
        if ((it.startDateISO ?? "") !== st) saves.push(setTaskStartDateAction(id, st));
        if ((it.deadlineISO ?? "") !== en) saves.push(setTaskDeadlineAction(id, en));
        const failed = (await Promise.all(saves)).find((r) => !r.ok);
        if (failed) { setItems(incoming); alert(failed.message || "Couldn't save that."); }
        router.refresh();
      });
    },
    probability: (id, p) => { patch(id, { probability: p }); run(() => setTaskProbabilityAction(id, p)); },
    assign: (id, people) => { patch(id, { assignees: people }); run(() => setTaskAssigneesAction(id, people.map((x) => x.id))); },
    star: (id) => {
      setItems((prev) => prev.map((t) => (t.id === id ? { ...t, starred: !t.starred } : t)));
      run(() => toggleTaskStarAction(id));
    },
    switchKind: (id, toGoal) => {
      patch(id, { kind: toGoal ? "goal" : "task", isWeeklyGoal: toGoal });
      run(() => setTaskIsGoalAction(id, toGoal));
    },
    remove: (id) => { setItems((prev) => prev.filter((t) => t.id !== id)); run(() => deleteTaskAction(id)); },
    open: (id) => setDetailId(id),
    undoCarry: (id) => { setItems((prev) => prev.filter((t) => t.id !== id)); run(() => undoCarryForwardAction(id)); },
  };
  // Drag a row by its grip: it lifts and follows the pointer, the rows around
  // it glide apart to show where it will land, and letting go settles it there
  // - in its own status (a new order) or another one (moved and placed).
  const startDrag = (e: React.PointerEvent<HTMLElement>, t: Item) => {
    if (e.button !== 0) return;
    const tr = e.currentTarget.closest("tr") as HTMLTableRowElement | null;
    const tbody = tr?.parentElement;
    if (!tr || !tbody) return;
    e.preventDefault();
    e.stopPropagation();
    const grip = e.currentTarget;
    grip.setPointerCapture(e.pointerId);
    const els = Array.from(tbody.querySelectorAll<HTMLElement>("tr.board-grp, tr.board-row"));
    const d = els.indexOf(tr);
    if (d < 0) return;
    const sy0 = window.scrollY;
    const rects = els.map((el) => { const r = el.getBoundingClientRect(); return { top: r.top + sy0, h: r.height }; });
    const gap = rects[d].h + 4; // the row plus the table's 4px spacing
    const startY = e.pageY;
    let k = d + 1; // the dragged row lands before element k (in the original layout)
    let lastPageY = e.pageY;
    let raf = 0;

    tr.classList.add("is-lifted");
    document.body.classList.add("is-row-dragging");
    els.forEach((el, i) => { if (i !== d) el.style.transition = "transform .22s cubic-bezier(.2,.8,.2,1)"; });

    const layout = () => {
      const dy = lastPageY - startY;
      tr.style.transform = `translateY(${dy}px)`;
      const mid = rects[d].top + rects[d].h / 2 + dy;
      let next = els.length;
      for (let i = 0; i < els.length; i++) {
        if (i === d) continue;
        // Compare with where the rows sit now that the dragged one has left its place.
        if (rects[i].top + rects[i].h / 2 - (i > d ? gap : 0) > mid) { next = i; break; }
      }
      k = Math.max(1, next);
      els.forEach((el, i) => {
        if (i === d) return;
        const shift = (i > d ? -gap : 0) + (i >= k ? gap : 0);
        el.style.transform = shift ? `translateY(${shift}px)` : "";
      });
    };
    // Near the top or bottom of the window, scroll so the drag can keep going.
    const edgeScroll = () => {
      const y = lastPageY - window.scrollY;
      const step = y < 80 ? -Math.ceil((80 - y) / 6) : y > window.innerHeight - 80 ? Math.ceil((y - window.innerHeight + 80) / 6) : 0;
      if (step) { window.scrollBy(0, step); lastPageY += step; layout(); }
      raf = requestAnimationFrame(edgeScroll);
    };
    raf = requestAnimationFrame(edgeScroll);

    const onMove = (ev: PointerEvent) => { lastPageY = ev.pageY; layout(); };
    const finish = (ev: PointerEvent, cancel: boolean) => {
      cancelAnimationFrame(raf);
      grip.removeEventListener("pointermove", onMove);
      grip.removeEventListener("pointerup", onUp);
      grip.removeEventListener("pointercancel", onCancel);
      try { grip.releasePointerCapture(ev.pointerId); } catch { /* already released */ }
      // Where it lands: just after the element before k (skipping itself).
      let prev = k - 1;
      if (prev === d) prev -= 1;
      const prevEl = els[prev];
      const moved = !cancel && !(k === d || k === d + 1);
      const land = !moved ? 0 : k > d
        ? rects[k - 1].top + rects[k - 1].h - (rects[d].top + rects[d].h)
        : rects[k].top - rects[d].top;
      tr.style.transition = "transform .2s cubic-bezier(.2,.8,.2,1)";
      tr.style.transform = `translateY(${land}px)`;
      const settle = () => {
        tr.classList.remove("is-lifted");
        document.body.classList.remove("is-row-dragging");
        els.forEach((el) => { el.style.transition = "none"; el.style.transform = ""; });
        requestAnimationFrame(() => els.forEach((el) => { el.style.transition = ""; }));
        if (!moved || !prevEl) return;
        const status = (prevEl.dataset.status ?? t.status) as TaskStatus;
        // The new order of the section it lands in.
        const order = els
          .map((el, i) => ({ el, i }))
          .filter(({ el, i }) => i !== d && el.classList.contains("board-row") && el.dataset.status === status)
          .map(({ el, i }) => ({ id: el.dataset.id!, i }));
        const at = prevEl.classList.contains("board-grp") ? 0 : order.findIndex((o) => o.i === prev) + 1;
        const ids = order.map((o) => o.id);
        ids.splice(at, 0, t.id);
        commitDrag(t, status, ids);
      };
      setTimeout(settle, land ? 200 : 0);
    };
    const onUp = (ev: PointerEvent) => finish(ev, false);
    const onCancel = (ev: PointerEvent) => finish(ev, true);
    grip.addEventListener("pointermove", onMove);
    grip.addEventListener("pointerup", onUp);
    grip.addEventListener("pointercancel", onCancel);
  };
  // A past week's Carry forward button (or "Carried forward" once it's all moved).
  const carryControl = (w: string, list: Item[]) => {
    if (w === NO_DATE || w >= thisWeek) return null;
    // Unfinished here and not yet carried: what Carry forward offers.
    const left = items.filter((t) => weekOfItem(t) === w && t.status !== "COMPLETE" && !t.carriedToWeek && t.canEdit && !t.isTicket);
    if (left.length) return <CarryForward week={w} to={thisWeek} items={left} onCarry={carry} />;
    return list.some((t) => t.carriedToWeek) ? (
      <span className="board-carried">
        <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round"><path d="m5 12 5 5 9-10" /></svg>
        Carried forward
      </span>
    ) : null;
  };
  // Kanban: a card dropped into another week and/or status, at a position.
  const dropCard = (id: string, week: string, status: TaskStatus, ids: string[]) => {
    const t = items.find((x) => x.id === id);
    if (!t) return;
    const from = weekOfItem(t);
    const patchDates: { start?: string; end?: string } = {};
    if (week !== from) {
      if (week === NO_DATE) {
        if (t.kind === "goal") { alert("A weekly goal needs a week. Drop it into one of the weeks."); return; }
        patchDates.start = ""; patchDates.end = "";
      } else {
        const delta = from === NO_DATE ? 0 : Math.round((Date.parse(week) - Date.parse(from)) / 86400000);
        patchDates.end = t.deadlineISO && from !== NO_DATE ? addDays(t.deadlineISO, delta) : addDays(week, 5);
        patchDates.start = t.startDateISO && from !== NO_DATE ? addDays(t.startDateISO, delta) : (t.startDateISO ?? "");
      }
    }
    const pos = new Map(ids.map((x, i) => [x, i]));
    setItems((prev) => prev.map((x) => {
      if (!pos.has(x.id)) return x;
      if (x.id !== id) return { ...x, order: pos.get(x.id)! };
      return {
        ...x, order: pos.get(x.id)!, status,
        ...("end" in patchDates ? { deadlineISO: patchDates.end || null, deadline: patchDates.end ? short(patchDates.end) : null, startDateISO: patchDates.start || null, ...(x.kind === "goal" && week !== NO_DATE ? { weekOf: week } : {}) } : {}),
      };
    }));
    startT(async () => {
      const fail = (m?: string) => { setItems(incoming); alert(m || "Couldn't move that."); router.refresh(); };
      if (status !== t.status) { const r = await moveTaskAction(id, status); if (!r.ok) return fail(r.message); }
      if ("end" in patchDates) {
        // Later week: deadline first, so the start never passes it; earlier: start first.
        const later = (patchDates.end ?? "") > (t.deadlineISO ?? "");
        const steps = [
          () => (t.deadlineISO ?? "") !== patchDates.end ? setTaskDeadlineAction(id, patchDates.end!) : null,
          () => (t.startDateISO ?? "") !== patchDates.start ? setTaskStartDateAction(id, patchDates.start!) : null,
        ];
        for (const step of later ? steps : [...steps].reverse()) { const p = step(); if (p) { const r = await p; if (!r.ok) return fail(r.message); } }
      }
      const boards = Array.from(new Set([goals?.boardId, tasks?.boardId].filter(Boolean) as string[]));
      for (const b of boards) await reorderTasksAction(b, ids);
      router.refresh();
    });
  };
  const commitDrag = (t: Item, status: TaskStatus, ids: string[]) => {
    const pos = new Map(ids.map((id, i) => [id, i]));
    setItems((prev) => prev.map((x) => (pos.has(x.id) ? { ...x, order: pos.get(x.id)!, ...(x.id === t.id ? { status } : {}) } : x)));
    startT(async () => {
      if (status !== t.status) {
        const res = await moveTaskAction(t.id, status);
        if (!res.ok) { setItems(incoming); alert(res.message || "Couldn't move that."); router.refresh(); return; }
      }
      const boards = Array.from(new Set([goals?.boardId, tasks?.boardId].filter(Boolean) as string[]));
      for (const b of boards) await reorderTasksAction(b, ids);
      router.refresh();
    });
  };
  const carry = (ids: string[]) => new Promise<boolean>((resolve) => {
    startT(async () => {
      const res = await carryForwardAction(ids);
      if (!res.ok) alert(res.message || "Couldn't carry those forward.");
      else setOpened((prev) => new Set(prev).add(thisWeek));
      router.refresh();
      resolve(res.ok);
    });
  });

  // ── group: week, then section ──
  const q = query.trim().toLowerCase();
  const shown = items.filter((t) => (filter === "all" || t.kind === filter) && (!q || t.title.toLowerCase().includes(q)));
  const byWeek = new Map<string, Item[]>();
  for (const t of shown) {
    const w = weekOfItem(t);
    if (!byWeek.has(w)) byWeek.set(w, []);
    byWeek.get(w)!.push(t);
  }
  if (!byWeek.has(thisWeek)) byWeek.set(thisWeek, []);
  if (adding && adding !== "top" && !byWeek.has(adding)) byWeek.set(adding, []);
  // This week, then what's coming (soonest first), then undated, then the past (latest first).
  const weeks = [...byWeek.keys()].sort((a, b) => {
    const rank = (w: string) => (w === thisWeek ? 0 : w === NO_DATE ? 2 : w > thisWeek ? 1 : 3);
    const ra = rank(a), rb = rank(b);
    if (ra !== rb) return ra - rb;
    return ra === 1 ? a.localeCompare(b) : b.localeCompare(a);
  });

  const shownWeeks = weeks.filter((w) => !pickedWeeks || pickedWeeks.has(w));
  const weekName = (w: string) => (w === NO_DATE ? "No deadline" : weekLabel(w));

  const [opened, setOpened] = useState<Set<string>>(() => {
    const s = new Set([thisWeek, NO_DATE]);
    const f = focusId ? incoming.find((t) => t.id === focusId) : null;
    if (f) s.add(weekOfItem(f));
    return s;
  });
  const toggleWeek = (w: string) => setOpened((prev) => { const n = new Set(prev); if (n.has(w)) n.delete(w); else n.add(w); return n; });
  // What's coming stays in view: upcoming weeks start open, and so does one that just got its first item.
  const upcoming = weeks.filter((w) => w !== NO_DATE && w > thisWeek).join(",");
  useEffect(() => {
    if (upcoming) setOpened((prev) => { const n = new Set(prev); for (const w of upcoming.split(",")) n.add(w); return n; });
  }, [upcoming]);

  const canAdd = !!goals || !!tasks?.canEdit;
  const initials = ownerName.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "A";

  const kindChips = both && (
    <div role="tablist" aria-label="Show" className="o3-tabs">
      {([["all", "All"], ["goal", "Goals"], ["task", "Tasks"]] as const).map(([k, label]) => (
        <button key={k} type="button" role="tab" aria-selected={filter === k} onClick={() => setFilter(k)}>
          <KindIcon kind={k} />{label}
        </button>
      ))}
    </div>
  );
  // In a space, the space's header holds Add: it asks for the row here.
  useEffect(() => {
    if (!embedded) return;
    const add = () => { setAdding("top"); window.scrollTo({ top: 0, behavior: "smooth" }); };
    window.addEventListener("aydus:space-add", add);
    return () => window.removeEventListener("aydus:space-add", add);
  }, [embedded]);
  // A person's Board adds through the menu's Add task box; a space's adds in place.
  const openAdd = () => embedded
    ? (setAdding("top"), window.scrollTo({ top: 0, behavior: "smooth" }))
    : window.dispatchEvent(new CustomEvent("aydus:quick-add", { detail: { ownerId } }));

  const nCols = 2 + (spacePeople && !hide.has("by") ? 1 : 0) + (hide.has("deadline") ? 0 : 1);
  // A week's rows in the order they're shown: to do, in progress, done; hand-set order, then deadline.
  const rowsOf = (w: string, s: TaskStatus) => (byWeek.get(w) ?? []).filter((t) => t.status === s)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.deadlineISO ?? "9999").localeCompare(b.deadlineISO ?? "9999"));
  const listOrder = shownWeeks.flatMap((w) => SECTIONS.flatMap((s) => rowsOf(w, s.key)));
  const detail = detailId ? items.find((t) => t.id === detailId) ?? null : null;
  const lastWeek = addDays(thisWeek, -7);
  const nextWeek = addDays(thisWeek, 7);
  // "This week", "Last week", "Next week"; any other week by its dates.
  const weekTitle = (w: string) => w === thisWeek ? "This week" : w === lastWeek ? "Last week" : w === nextWeek ? "Next week" : weekName(w);
  // Weeks before last week sit as one-line rows in a single card.
  // When last week was empty, the latest earlier week that had work stays a full card.
  const lastWithTasks = byWeek.has(lastWeek) ? null
    : shownWeeks.filter((w) => w !== NO_DATE && w < lastWeek).sort((a, b) => b.localeCompare(a))
      .find((w) => (byWeek.get(w) ?? []).some((t) => !t.carriedToWeek)) ?? null;
  const isOld = (w: string) => w !== NO_DATE && w < lastWeek && w !== lastWithTasks;
  const cardWeeks = shownWeeks.filter((w) => !isOld(w));
  const oldWeeks = shownWeeks.filter(isOld);
  const weekStats = (w: string) => {
    const live = (byWeek.get(w) ?? []).filter((t) => !t.carriedToWeek);
    const done = live.filter((t) => t.status === "COMPLETE").length;
    const carried = (byWeek.get(w) ?? []).filter((t) => t.carriedToWeek).length;
    return { total: live.length, done, carried, allDone: live.length > 0 && done === live.length };
  };
  const tick = <svg aria-hidden="true" width="18" height="18" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7.25" fill="#0F172A" /><path d="M5 8.2l2 2 4-4.2" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>;
  const ico = (d: string) => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
  const calIcon = ico("M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3 10h18M8 3v4M16 3v4");
  const checkIcon = ico("M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM8.5 12l2.5 2.5 4.5-5");
  const clockIcon = ico("M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2");
  const historyIcon = ico("M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2");
  const chevron = (open: boolean) => <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" style={{ transform: open ? "none" : "rotate(-90deg)", flexShrink: 0 }}><path d="m6 9 6 6 6-6" /></svg>;
  // One week's table: its rows, then the hover-only Add row.
  const weekTable = (w: string) => {
    const list = byWeek.get(w) ?? [];
    return (
      <div className="board-scroll-x">
        <table className="board-studio-table">
          <BoardCols />
          {list.length > 0 && <BoardHead />}
          <tbody>
            {SECTIONS.map((s) => {
              const rows = rowsOf(w, s.key);
              // An invisible marker per status keeps drag-and-drop's "drop among these" working.
              if (rows.length === 0 && list.length === 0) return null;
              return (
                <Fragment key={s.key}>
                  <tr className={`board-grp${rows.length ? "" : " is-empty"}`} data-status={s.key} aria-hidden="true"><td colSpan={nCols} /></tr>
                  {rows.map((t) => <Row key={t.id} t={t} today={today} focus={t.id === focusId} selected={t.id === detailId} a={actions} canGoals={!!goals} canTasks={!!tasks} onGrip={startDrag} />)}
                </Fragment>
              );
            })}
            {list.length === 0 && adding !== w && (
              <tr className="o3-empty-week"><td colSpan={nCols}>{filter === "goal" ? "No goals" : filter === "task" ? "No tasks" : "No tasks or goals"}</td></tr>
            )}
            {adding === w ? (
              <AddRow week={w} canGoal={!!goals && w !== NO_DATE} canTask={!!tasks?.canEdit}
                defaultKind={filter === "task" || !goals || w === NO_DATE ? "task" : "goal"}
                goalsBoardId={goals?.boardId ?? boardId} tasksBoardId={tasks?.boardId ?? boardId}
                onClose={() => setAdding(null)}
                onAdd={addNow} onAdded={opened2} />
            ) : canAdd && (w === NO_DATE ? !!tasks?.canEdit : true) && (
              <tr className="board-addrow"><td colSpan={nCols}>
                <button type="button" onClick={() => setAdding(w)}>
                  <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
                  Add {w === NO_DATE || !goals ? "task" : tasks?.canEdit ? "task/goal" : "goal"}
                </button>
              </td></tr>
            )}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <HiddenCols.Provider value={NO_HIDDEN}>
    <div className={`studio-page ab o3${detail ? " has-drawer" : ""}`}>
      <div className={embedded ? "o3-headblock" : "o3-headblock o3-sticky"}>
      <div className="o3-topline">
        {!embedded && <h1 className="o3-title">{title}</h1>}
        {(searchOpen || query) && (
          <span className="o3-search is-open">
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input autoFocus autoComplete="off" autoCorrect="off" spellCheck={false} data-1p-ignore data-lpignore="true" type="search" value={query}
              onChange={(e) => setQuery(e.target.value)} onBlur={() => { if (!query) setSearchOpen(false); }}
              onKeyDown={(e) => { if (e.key === "Escape") { setQuery(""); setSearchOpen(false); } }}
              placeholder="Search this board" aria-label="Search this board" />
          </span>
        )}
        {!(searchOpen || query) && (
          <button type="button" className="o3-btn" aria-label="Search this board" title="Search" onClick={() => setSearchOpen(true)}>
            <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          </button>
        )}
        {!embedded && (
          <button type="button" className="o3-btn" aria-label="Activity log" title="Activity log" onClick={() => setLogsOpen(true)}>
            <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5M12 7v5l3 2" /></svg>
          </button>
        )}
        {!embedded && canAdd && (
          <button type="button" className="o3-add" onClick={openAdd}>
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
            Add {goals && tasks?.canEdit ? "task / goal" : goals ? "goal" : "task"}
          </button>
        )}
      </div>
      {kindChips}
      </div>

      {adding === "top" && (
        <section className="o3-card">
          <div className="o3-week-head"><h2>New {goals && tasks?.canEdit ? "goal or task" : goals ? "weekly goal" : "task"}</h2><span className="o3-sub">Pick a start date, an end date, or both. It goes into the week of its end date.</span></div>
          <div className="board-scroll-x">
            <table className="board-studio-table">
              <BoardCols />
              <tbody>
                <AddRow week={null} canGoal={!!goals} canTask={!!tasks?.canEdit} defaultKind={filter === "task" || !goals ? "task" : "goal"}
                  goalsBoardId={goals?.boardId ?? boardId} tasksBoardId={tasks?.boardId ?? boardId} onClose={() => setAdding(null)}
                  onAdd={addNow} onAdded={opened2} />
              </tbody>
            </table>
          </div>
        </section>
      )}

      {view === "board" && shownWeeks.length > 0 && (
        <KanbanView
          hidden={hide}
          renderBy={spacePeople ? (k) => {
            const t = k as Item;
            return <AssigneeCell size={22} value={t.assignees ?? []} people={spacePeople} disabled={!t.canEdit} onChange={(v) => actions.assign(t.id, v)} />;
          } : undefined}
          today={today}
          lanes={shownWeeks.map((w): KanbanLane => ({
            key: w,
            label: w === NO_DATE ? "No deadline" : weekTitle(w),
            dates: w === NO_DATE || weekTitle(w) === weekName(w) ? undefined : weekName(w),
            isThisWeek: w === thisWeek,
            startsOpen: !isOld(w),
            items: [...(byWeek.get(w) ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.deadlineISO ?? "9999").localeCompare(b.deadlineISO ?? "9999")),
          }))}
          onOpen={actions.open}
          onPriority={actions.priority}
          onDrop={dropCard}
          laneExtra={(key, laneItems) => carryControl(key, laneItems as Item[])}
          weekName={weekLabel}
          onDates={(id, st, en) => actions.dates(id, st, en)}
          onDelete={(id) => actions.remove(id)}
          onUndoCarry={(id) => actions.undoCarry(id)}
          renderKind={(t) => <KindChip kind={t.kind} canSwitch={t.canEdit && !!goals && !!tasks} onSwitch={(k) => actions.switchKind(t.id, k === "goal")} />}
          addKinds={[...(goals ? ["goal" as const] : []), ...(tasks?.canEdit ? ["task" as const] : [])]}
          onAdd={async (week, status, name, kind) => {
            const due = addDays(week, 5);
            const res = kind === "goal" && goals
              ? await addWeeklyGoalAction(goals.boardId, name, { deadline: due, weekOf: week, status, priorityId: "prio-normal" })
              : tasks ? await addTaskAction(tasks.boardId, name, status, due, { priorityId: "prio-normal" }) : { ok: false, message: "You can't add here." };
            if (!res.ok) return res.message || "Couldn't add that.";
            router.refresh();
            return null;
          }}
        />
      )}
      {view === "list" && cardWeeks.map((w) => {
        const open = opened.has(w) || adding === w || ((w === lastWeek || w === lastWithTasks) && !closedLast);
        const st = weekStats(w);
        const named = weekTitle(w) !== weekName(w);
        const toggle = () => (w === lastWeek || w === lastWithTasks) && !opened.has(w) ? setClosedLast((v) => !v) : toggleWeek(w);
        return (
          <section key={w} className="o3-card o3-week">
            <div className="o3-week-head is-toggle" onClick={(e) => { if (!(e.target as HTMLElement).closest(".o3-week-right, .o3-fold")) toggle(); }}>
              <button type="button" className="o3-fold" aria-expanded={open} aria-label={`${open ? "Collapse" : "Expand"} ${weekTitle(w)}`} onClick={toggle}>{chevron(open)}</button>
              <span className="o3-tile" aria-hidden="true">{w === thisWeek ? calIcon : w === NO_DATE ? clockIcon : checkIcon}</span>
              <span className="o3-titles">
                <h2>{w === NO_DATE ? "No deadline" : weekTitle(w)}</h2>
                <span className="o3-sub">
                  {w === NO_DATE ? `${(byWeek.get(w) ?? []).length} waiting for a date`
                    : [named ? weekName(w) : null, st.total > 0 ? `${st.done} of ${st.total} done` : null, w === lastWithTasks ? "last week with tasks" : null].filter(Boolean).join(" · ") || "Nothing planned yet"}
                </span>
              </span>
              <span className="o3-week-right">
                {w !== NO_DATE && st.total > 0 && <Progress done={st.done} total={st.total} />}
                {carryControl(w, byWeek.get(w) ?? [])}
                {w === thisWeek ? <span className="o3-pill is-violet">Current</span>
                  : w !== NO_DATE && st.allDone ? <span className="o3-pill is-green">All done</span> : null}
              </span>
            </div>
            {open && ((byWeek.get(w) ?? []).length === 0 && adding !== w && w !== NO_DATE ? (
              <div className="o3-empty">
                <span className="o3-empty-ico" aria-hidden="true">{ico("M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.5 12.5l2.5 2.5 4.5-5")}</span>
                <span className="o3-empty-text">{filter === "goal" ? "No goals" : filter === "task" ? "No tasks" : "No tasks or goals"} planned yet.</span>
                {canAdd && <button type="button" className="o3-empty-add" onClick={() => setAdding(w)}>+ Add {!goals ? "task" : tasks?.canEdit ? "task" : "goal"}</button>}
              </div>
            ) : weekTable(w))}
          </section>
        );
      })}
      {view === "list" && oldWeeks.length > 0 && (
        <section className="o3-card o3-older">
          <div className="o3-week-head o3-older-head">
            <span className="o3-tile" aria-hidden="true">{historyIcon}</span>
            <span className="o3-titles">
              <h2>Earlier weeks</h2>
              <span className="o3-sub">{(() => {
                const all = oldWeeks.map(weekStats);
                const total = all.reduce((n, x) => n + x.total, 0), done = all.reduce((n, x) => n + x.done, 0);
                return `${oldWeeks.length} week${oldWeeks.length === 1 ? "" : "s"}${total ? ` · ${done} of ${total} done` : ""}`;
              })()}</span>
            </span>
          </div>
          {oldWeeks.map((w) => {
            const open = opened.has(w);
            const st = weekStats(w);
            return (
              <div key={w} className="o3-older-week">
                <div className="o3-older-row">
                  <button type="button" className="o3-older-open" aria-expanded={open} onClick={() => toggleWeek(w)}>
                    {chevron(open)}
                    <b>{weekName(w)}</b>
                    <span className="o3-sub">{st.total ? `${st.done} of ${st.total} done` : "Nothing yet"}</span>
                  </button>
                  <span className="o3-week-right">
                    {st.total > 0 && <Progress done={st.done} total={st.total} barFirst />}
                    <span className="o3-pillcol">
                      {carryControl(w, byWeek.get(w) ?? []) ?? (st.allDone
                        ? <span className="o3-pill is-green">All done</span>
                        : st.carried ? <span className="o3-sub">{st.carried} carried forward</span> : null)}
                    </span>
                  </span>
                </div>
                {open && weekTable(w)}
              </div>
            );
          })}
        </section>
      )}
      {shownWeeks.length === 0 && (
        <div className="o3-card" style={{ textAlign: "center", padding: "36px 24px", color: "var(--soft)" }}>Nothing here yet.</div>
      )}

      {detail && (
        <DetailPanel
          key={detail.id}
          item={detail}
          weekName={weekName(weekOfItem(detail))}
          people={spacePeople}
          a={actions}
          canSwitch={detail.canEdit && !!goals && !!tasks}
          logsBoardId={detail.kind === "goal" ? goals?.boardId ?? boardId : tasks?.boardId ?? boardId}
          onClose={() => setDetailId(null)}
          onNav={(dir) => {
            const i = listOrder.findIndex((t) => t.id === detail.id);
            const next = listOrder[i + dir];
            if (next) setDetailId(next.id);
          }}
          onSaveDesc={(id, d) => { patch(id, { description: d || null }); run(() => setTaskDescriptionAction(id, d)); }}
        />
      )}
      {notepad && goals?.note && <Notepad note={goals.note} onClose={() => setNotepad(false)} />}
      {logsOpen && <LogsPanel boardId={tasks?.boardId ?? goals?.boardId ?? boardId} title={title} onClose={() => setLogsOpen(false)} />}
    </div>
    </HiddenCols.Provider>
  );
}

/**
 * "Goal" / "Task" under a title. Click it and a small "Change to" menu
 * offers the other kind, so a goal becomes a task (or back) in place.
 */
/** Goal: a target. Task: a ticked box. */
function KindIcon({ kind, size = 15 }: { kind: Kind | "all"; size?: number }) {
  const d = kind === "goal" ? "M12 22a10 10 0 100-20 10 10 0 000 20zM12 18a6 6 0 100-12 6 6 0 000 12zM12 14a2 2 0 100-4 2 2 0 000 4z"
    : kind === "task" ? "M5 3h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2zM9 12l2 2 4-4"
    : "M12.83 2.18a2 2 0 00-1.66 0L2.6 6.08a1 1 0 000 1.83l8.58 3.91a2 2 0 001.66 0l8.58-3.9a1 1 0 000-1.83zM2 12a1 1 0 00.58.91l8.6 3.91a2 2 0 001.65 0l8.58-3.9A1 1 0 0022 12M2 17a1 1 0 00.58.91l8.6 3.91a2 2 0 001.65 0l8.58-3.9A1 1 0 0022 17";
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><path d={d} /></svg>;
}

function KindChip({ kind, canSwitch, onSwitch, iconOnly = false }: { kind: Kind; canSwitch: boolean; onSwitch: (k: Kind) => void; iconOnly?: boolean }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState({ top: 0, left: 0 });
  const ref = useRef<HTMLSpanElement>(null);
  const pop = useRef<HTMLSpanElement>(null);
  const other: Kind = kind === "goal" ? "task" : "goal";
  const name = (k: Kind) => (k === "goal" ? "Goal" : "Task");
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { const n = e.target as Node; if (!ref.current?.contains(n) && !pop.current?.contains(n)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const off = () => setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    window.addEventListener("scroll", off, true);
    window.addEventListener("resize", off);
    return () => {
      document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc);
      window.removeEventListener("scroll", off, true); window.removeEventListener("resize", off);
    };
  }, [open]);
  if (!canSwitch) return <span className={`board-kind ${kind}${iconOnly ? " is-icon" : ""}`} title={name(kind)}>{iconOnly ? <KindIcon kind={kind} /> : name(kind)}</span>;
  return (
    <span ref={ref} className="board-kind-pick">
      <button type="button" className={`board-kind ${kind}${iconOnly ? " is-icon" : ""}`} aria-haspopup="menu" aria-expanded={open} title={iconOnly ? `${name(kind)} · change type` : "Change type"} aria-label={iconOnly ? `${name(kind)}, change type` : undefined}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ top: r.bottom + 112 > window.innerHeight ? r.top - 104 : r.bottom + 6, left: Math.min(r.left, window.innerWidth - 168) });
          setOpen((v) => !v);
        }}>
        {iconOnly ? <KindIcon kind={kind} /> : name(kind)}
      </button>
      {open && createPortal(
        <span ref={pop} className="board-kind-pop" role="menu" style={{ top: at.top, left: at.left }}>
          <span className="board-kind-pop-label">Change to</span>
          <button type="button" role="menuitem" onClick={() => { setOpen(false); onSwitch(other); }}>
            <i className={other} aria-hidden="true" />{other === "goal" ? "Weekly goal" : "Task"}
          </button>
        </span>,
        document.body
      )}
    </span>
  );
}

/** Who a space's goal or task is assigned to: faces, and a member list to tick. */
function AssigneeCell({ value, people, disabled, onChange, size = 26 }: {
  value: { id: string; name: string }[]; people: { id: string; name: string }[]; disabled?: boolean;
  onChange: (v: { id: string; name: string }[]) => void; size?: number;
}) {
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    if (!at) return;
    const off = () => setAt(null);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") off(); };
    window.addEventListener("resize", off); document.addEventListener("keydown", esc);
    return () => { window.removeEventListener("resize", off); document.removeEventListener("keydown", esc); };
  }, [at]);
  const picked = new Set(value.map((v) => v.id));
  const shown = people.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      <button type="button" className="assign-cell" disabled={disabled} title={value.length ? value.map((v) => v.name).join(", ") : disabled ? "Not assigned" : "Assign"}
        onClick={(e) => {
          e.stopPropagation();
          const r = e.currentTarget.getBoundingClientRect();
          const H = Math.min(300, 70 + people.length * 38);
          setQ("");
          setAt({ top: r.bottom + 6 + H > window.innerHeight ? r.top - H - 6 : r.bottom + 6, left: Math.max(8, Math.min(r.left + r.width / 2 - 120, window.innerWidth - 248)) });
        }}>
        {value.length === 0 ? <span className="assign-none">{disabled ? "-" : "+"}</span> : (
          <>
            {value.slice(0, 2).map((v) => <span key={v.id} className="assign-av"><PersonAvatar name={v.name} userId={v.id} size={size} /></span>)}
            {value.length > 2 && <span className="assign-more">+{value.length - 2}</span>}
          </>
        )}
      </button>
      {at && createPortal(
        <>
          <div onClick={(e) => { e.stopPropagation(); setAt(null); }} style={{ position: "fixed", inset: 0, zIndex: 79 }} />
          <div role="dialog" aria-label="Assign to" className="assign-pop" style={{ top: at.top, left: at.left }} onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
            <span className="board-kind-pop-label">Assign to</span>
            {people.length > 6 && <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find someone" aria-label="Find someone" className="assign-find" />}
            <div className="assign-list">
              {shown.length === 0 && <span style={{ padding: "8px 10px", fontSize: 13.5, color: "var(--faint)" }}>{people.length ? "No one matches." : "No one is in this space yet."}</span>}
              {shown.map((p) => (
                <button key={p.id} type="button" role="menuitemcheckbox" aria-checked={picked.has(p.id)}
                  onClick={() => onChange(picked.has(p.id) ? value.filter((v) => v.id !== p.id) : [...value, p])}>
                  <PersonAvatar name={p.name} userId={p.id} size={24} />
                  <span>{p.name}</span>
                  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                </button>
              ))}
            </div>
          </div>
        </>,
        document.body
      )}
    </>
  );
}
export { AssigneeCell };

/** List or Board (kanban). */
/** The ⋯ at the top right of the Board: search, view, log, notepad, add. */
function BoardMore({ items }: { items: { label: string; onClick: () => void }[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <span ref={ref} style={{ position: "relative", display: "inline-flex" }}>
      <button type="button" className="o3-btn" aria-label="More" title="More" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="19" cy="12" r="1.7" /></svg>
      </button>
      {open && (
        <span role="menu" className="topbar-menu" style={{ minWidth: 200 }}>
          {items.map((it) => (
            <button key={it.label} type="button" role="menuitem" className="topbar-menu-item" onClick={() => { setOpen(false); it.onClick(); }}>{it.label}</button>
          ))}
        </span>
      )}
    </span>
  );
}

function ViewSwitch({ view, onChange, small = false }: { view: "list" | "board"; onChange: (v: "list" | "board") => void; small?: boolean }) {
  return (
    <span className={`board-view-switch${small ? " is-small" : ""}`} role="group" aria-label="View">
      <button type="button" aria-pressed={view === "list"} onClick={() => onChange("list")} title="List">
        <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" /></svg>
        {!small && "List"}
      </button>
      <button type="button" aria-pressed={view === "board"} onClick={() => onChange("board")} title="Board">
        <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="5" height="16" rx="1.5" /><rect x="10" y="4" width="5" height="11" rx="1.5" /><rect x="17" y="4" width="4" height="7" rx="1.5" /></svg>
        {!small && "Board"}
      </button>
    </span>
  );
}

/** Columns that can be hidden from the filter button. Remembered per browser. */
type ColKey = "by" | "deadline";
const HIDEABLE: { key: ColKey; label: string }[] = [
  { key: "by", label: "Assigned to" },
  { key: "deadline", label: "Dates" },
];
const HIDDEN_KEY = "aydus.board.hiddenColumns";
const HiddenCols = createContext<Set<ColKey>>(new Set());
const NO_HIDDEN: Set<ColKey> = new Set();
/** A space's members, when the Board is a space's: who items can be assigned to. */
const SpacePeople = createContext<{ id: string; name: string }[] | null>(null);

function useHiddenCols() {
  const [hidden, setHidden] = useState<Set<ColKey>>(new Set());
  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(HIDDEN_KEY) || "[]") as ColKey[];
      setHidden(new Set(raw.filter((k) => HIDEABLE.some((c) => c.key === k))));
    } catch { /* private browsing */ }
  }, []);
  const toggle = (k: ColKey) => setHidden((prev) => {
    const next = new Set(prev);
    if (next.has(k)) next.delete(k); else next.add(k);
    try { localStorage.setItem(HIDDEN_KEY, JSON.stringify([...next])); } catch { /* private browsing */ }
    return next;
  });
  return { hidden, toggle };
}

/** The round filter button beside the board's search: Hide columns. */
function ColumnsFilter({ hidden, toggle, small = false }: { hidden: Set<ColKey>; toggle: (k: ColKey) => void; small?: boolean }) {
  const people = useContext(SpacePeople);
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const n = hidden.size;
  useEffect(() => {
    if (!at) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setAt(null); };
    const off = () => setAt(null);
    document.addEventListener("keydown", esc);
    window.addEventListener("resize", off);
    return () => { document.removeEventListener("keydown", esc); window.removeEventListener("resize", off); };
  }, [at]);
  return (
    <>
      <button type="button" className={`board-filter${n ? " is-on" : ""}${small ? " is-small" : ""}`} aria-label="Hide columns" title="Hide columns" aria-expanded={!!at}
        onClick={(e) => {
          if (at) { setAt(null); return; }
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ top: r.bottom + 8, left: Math.max(8, Math.min(r.right - 220, window.innerWidth - 228)) });
        }}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M4 7h16M7 12h10M10 17h4" /></svg>
        {n > 0 && <em>{n}</em>}
      </button>
      {at && createPortal(
        <>
          <div onClick={() => setAt(null)} style={{ position: "fixed", inset: 0, zIndex: 79 }} />
          <div className="board-filter-pop" role="menu" aria-label="Hide columns" style={{ top: at.top, left: at.left }}>
            <span className="board-kind-pop-label">Hide columns</span>
            {HIDEABLE.filter((c) => c.key !== "by" || people).map((c) => (
              <button key={c.key} type="button" role="menuitemcheckbox" aria-checked={hidden.has(c.key)} onClick={() => toggle(c.key)}>
                <Check on={hidden.has(c.key)} />{c.label}
              </button>
            ))}
          </div>
        </>,
        document.body
      )}
    </>
  );
}

/** Column widths, shared by every week's table so they line up. No headings: the cells say what they are. */
/** "75%" and a bar: how much of a week is done. Green once it all is. */
function Progress({ done, total, barFirst = false }: { done: number; total: number; barFirst?: boolean }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <span className={`o3-progress${barFirst ? " is-bar-first" : ""}`} title={`${done} of ${total} done`}>
      <span className="o3-pct">{pct}%</span>
      <span className="o3-bar" aria-hidden="true"><span className={pct === 100 ? "is-full" : undefined} style={{ width: `${pct}%` }} /></span>
    </span>
  );
}

/** The column names over a week's rows (hidden on phones, where rows stack). */
function BoardHead() {
  const hide = useContext(HiddenCols);
  const people = useContext(SpacePeople);
  return (
    <thead>
      <tr className="o3-th">
        <th scope="col">Task</th>
        {people && !hide.has("by") && <th scope="col">By</th>}
        {!hide.has("deadline") && <th scope="col">Due</th>}
        <th scope="col"><span className="o3-sr">Actions</span></th>
      </tr>
    </thead>
  );
}

function BoardCols() {
  const hide = useContext(HiddenCols);
  const people = useContext(SpacePeople);
  return (
    <colgroup>
      <col />
      {people && !hide.has("by") && <col style={{ width: 104 }} />}
      {!hide.has("deadline") && <col className="ab-col-when" style={{ width: 150 }} />}
      <col style={{ width: 44 }} />
    </colgroup>
  );
}

function Check({ on }: { on: boolean }) {
  return (
    <span aria-hidden="true" style={{ width: 18, height: 18, borderRadius: 6, flexShrink: 0, display: "inline-grid", placeItems: "center", background: on ? "var(--studio-blue)" : "var(--studio-ground)", boxShadow: on ? "none" : "inset 0 0 0 1.5px #CBD5E1" }}>
      {on && <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round"><path d="M2 6l3 3 5-5" /></svg>}
    </span>
  );
}

/**
 * On a past week's card: move what's unfinished into this week. A checklist
 * (all ticked) lets some stay behind. The originals stay, greyed out.
 */
function CarryForward({ week, to, items, onCarry }: { week: string; to: string; items: Item[]; onCarry: (ids: string[]) => Promise<boolean> }) {
  const [at, setAt] = useState<{ top: number; left: number; above: number } | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const popRef = useRef<HTMLDivElement>(null);
  // Opens below the button; when that would run off the screen, above it.
  useLayoutEffect(() => {
    const el = popRef.current;
    if (!at || !el) return;
    const h = el.offsetHeight;
    if (at.top + h > window.innerHeight - 8) {
      const top = Math.max(8, at.above - 8 - h);
      if (top !== at.top) setAt({ ...at, top });
    }
  }, [at]);
  useEffect(() => {
    if (!at) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setAt(null); };
    const close = () => setAt(null);
    document.addEventListener("keydown", esc);
    window.addEventListener("resize", close);
    return () => { document.removeEventListener("keydown", esc); window.removeEventListener("resize", close); };
  }, [at]);
  const picked = items.filter((t) => !off.has(t.id));
  const W = 340;
  return (
    <>
      <button type="button" className="board-carry-btn" aria-expanded={!!at} aria-haspopup="dialog"
        onClick={(e) => {
          if (at) { setAt(null); return; }
          const r = e.currentTarget.getBoundingClientRect();
          setOff(new Set());
          setAt({ top: r.bottom + 8, above: r.top, left: Math.max(8, Math.min(r.right - W, window.innerWidth - W - 8)) });
        }}>
        Carry forward {items.length}
      </button>
      {at && createPortal(
        <>
          <div onClick={() => setAt(null)} style={{ position: "fixed", inset: 0, zIndex: 79 }} />
          <div ref={popRef} role="dialog" aria-label="Carry forward" className="board-carry-pop" style={{ top: at.top, left: at.left, width: W }}>
            <h3>Carry to {weekLabel(to)}</h3>
            <p>Untick anything you want to leave on {weekLabel(week)}. The originals stay there, greyed out.</p>
            <div className="board-carry-list studio-scroll">
              {items.map((t) => {
                const on = !off.has(t.id);
                return (
                  <button key={t.id} type="button" role="checkbox" aria-checked={on} className="board-carry-pick"
                    onClick={() => setOff((prev) => { const n = new Set(prev); if (n.has(t.id)) n.delete(t.id); else n.add(t.id); return n; })}>
                    <Check on={on} />
                    <span className="t">{t.title}</span>
                    <span className={`st${t.status === "IN_PROGRESS" || t.status === "PARTLY_DONE" ? " ip" : ""}`}>{STATUS_NAME[t.status]}</span>
                  </button>
                );
              })}
            </div>
            <div className="board-carry-foot">
              <button type="button" className="ghost" onClick={() => setAt(null)}>Cancel</button>
              <button type="button" className="go" disabled={!picked.length || busy}
                onClick={async () => { setBusy(true); const ok = await onCarry(picked.map((t) => t.id)); setBusy(false); if (ok) setAt(null); }}>
                {busy ? "Carrying…" : `Carry forward ${picked.length}`}
              </button>
            </div>
          </div>
        </>,
        document.body
      )}
    </>
  );
}

type RowActions = {
  move: (id: string, s: TaskStatus) => void;
  rename: (id: string, t: string) => void;
  priority: (id: string, p: string) => void;
  deadline: (id: string, d: string) => void;
  start: (id: string, d: string) => void;
  dates: (id: string, start: string, end: string) => void;
  probability: (id: string, p: number) => void;
  assign: (id: string, people: { id: string; name: string }[]) => void;
  star: (id: string) => void;
  switchKind: (id: string, toGoal: boolean) => void;
  remove: (id: string) => void;
  open: (id: string) => void;
  undoCarry: (id: string) => void;
};

/** A status as a small circle: empty (to do), half-filled (in progress), three-quarters (partly done), ticked (done). */
function StatusIcon({ status, size = 14 }: { status: TaskStatus; size?: number }) {
  if (status === "PARTLY_DONE") return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 16 16" style={{ flexShrink: 0 }}><circle cx="8" cy="8" r="6.75" fill="none" stroke="#7F56D9" strokeWidth="1.3" /><path d="M8 8V1.25a6.75 6.75 0 1 1 -6.75 6.75z" fill="#7F56D9" /></svg>
  );
  if (status === "COMPLETE") return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 16 16" style={{ flexShrink: 0 }}><circle cx="8" cy="8" r="7.25" fill="#16A34A" /><path d="M5 8.2l2 2 4-4.2" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
  );
  if (status === "IN_PROGRESS") return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 16 16" style={{ flexShrink: 0 }}><circle cx="8" cy="8" r="6.75" fill="none" stroke="#7F56D9" strokeWidth="1.3" /><path d="M8 1.25a6.75 6.75 0 0 1 0 13.5z" fill="#7F56D9" /></svg>
  );
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 16 16" style={{ flexShrink: 0 }}><circle cx="8" cy="8" r="6.75" fill="none" stroke="#94A3B8" strokeWidth="1.3" /></svg>
  );
}
const STATUS_NAME: Record<TaskStatus, string> = { NOT_STARTED: "To do", IN_PROGRESS: "In progress", PARTLY_DONE: "Partly done", COMPLETE: "Done" };

/** The status circle; click it for To do, In progress, Partly done and Done. */
function StatusButton({ status, disabled, onChange, label = false }: { status: TaskStatus; disabled?: boolean; onChange: (s: TaskStatus) => void; label?: boolean }) {
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  useEffect(() => {
    if (!at) return;
    const off = () => setAt(null);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") off(); };
    window.addEventListener("resize", off); window.addEventListener("scroll", off, true); document.addEventListener("keydown", esc);
    return () => { window.removeEventListener("resize", off); window.removeEventListener("scroll", off, true); document.removeEventListener("keydown", esc); };
  }, [at]);
  return (
    <>
      <button type="button" className={`ab-status${label ? " has-label" : ""}`} disabled={disabled} title={`Status: ${STATUS_NAME[status]}`} aria-label={`Status: ${STATUS_NAME[status]}`} aria-haspopup="menu" aria-expanded={!!at}
        onClick={(e) => {
          e.stopPropagation();
          if (at) { setAt(null); return; }
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ top: r.bottom + 180 > window.innerHeight ? r.top - 176 : r.bottom + 6, left: Math.max(8, Math.min(r.left - 6, window.innerWidth - 198)) });
        }}>
        <StatusIcon status={status} size={label ? 16 : 22} />
        {label && STATUS_NAME[status]}
      </button>
      {at && createPortal(
        <>
          <div onClick={(e) => { e.stopPropagation(); setAt(null); }} style={{ position: "fixed", inset: 0, zIndex: 79 }} />
          <div role="menu" className="board-menu ab-status-menu" style={{ top: at.top, left: at.left }} onClick={(e) => e.stopPropagation()}>
            {(["NOT_STARTED", "IN_PROGRESS", "PARTLY_DONE", "COMPLETE"] as const).map((s) => (
              <button key={s} type="button" role="menuitemradio" aria-checked={s === status} onClick={() => { setAt(null); if (s !== status) onChange(s); }}>
                <StatusIcon status={s} />{STATUS_NAME[s]}
              </button>
            ))}
          </div>
        </>,
        document.body
      )}
    </>
  );
}

function Row({ t, today, focus, selected, a, canGoals, canTasks, onGrip }: { t: Item; today: string; focus: boolean; selected: boolean; a: RowActions; canGoals: boolean; canTasks: boolean; onGrip: (e: React.PointerEvent<HTMLElement>, t: Item) => void }) {
  const hide = useContext(HiddenCols);
  const people = useContext(SpacePeople);
  const ref = useRef<HTMLTableRowElement>(null);
  const titleWasOpen = useRef(false);
  const [flash, setFlash] = useState(focus);
  const [menu, setMenu] = useState<{ top: number; left: number } | null>(null);
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    if (!focus) return;
    ref.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    const x = setTimeout(() => setFlash(false), 2600);
    return () => clearTimeout(x);
  }, [focus]);

  const late = t.status !== "COMPLETE" && !t.carriedToWeek && !!t.deadlineISO && t.deadlineISO < today;
  const daysLate = late ? Math.round((Date.parse(today) - Date.parse(t.deadlineISO!)) / 86400000) : 0;
  const dueToday = t.status !== "COMPLETE" && !t.carriedToWeek && t.deadlineISO === today;

  return (
    <tr ref={ref} data-id={t.id} data-status={t.status}
      // Anywhere on the row that isn't a control opens the details panel.
      // A click that only closes an open title box shouldn't also open it.
      onPointerDownCapture={() => { titleWasOpen.current = !!document.querySelector(".inline-title-edit"); }}
      onClick={(e) => {
        if (titleWasOpen.current) { titleWasOpen.current = false; return; }
        const el = e.target as HTMLElement;
        if (!e.currentTarget.contains(el) || el.closest("button, a, input, textarea, select, label, [role=button], [role=menu], [role=dialog], [role=alertdialog], .board-grip, .inline-title-edit")) return;
        a.open(t.id);
      }}
      className={`board-row${t.status === "COMPLETE" ? " is-done" : ""}${t.carriedToWeek ? " is-carried" : ""}${flash ? " is-flash" : ""}${selected ? " is-selected" : ""}`}>
      <td style={{ cursor: "pointer" }}>
        {t.canEdit && (
          <span className="board-grip" title="Drag to reorder or move" aria-hidden="true"
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => onGrip(e, t)}>
            <svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor"><circle cx="2.5" cy="3" r="1.5" /><circle cx="7.5" cy="3" r="1.5" /><circle cx="2.5" cy="8" r="1.5" /><circle cx="7.5" cy="8" r="1.5" /><circle cx="2.5" cy="13" r="1.5" /><circle cx="7.5" cy="13" r="1.5" /></svg>
          </span>
        )}
        <div className="ab-line">
          <span className="board-flag" onClick={(e) => e.stopPropagation()}>
            {t.priorityId ? <PriorityPill badge value={t.priorityId} disabled={!t.canEdit} onChange={(v) => a.priority(t.id, v)} /> : <span className="prio-badge is-empty" aria-hidden="true" />}
          </span>
          <StatusButton status={t.status} disabled={!t.canEdit} onChange={(s) => a.move(t.id, s)} />
          <span className="ab-stack">
            <span className="board-name">
              <InlineTitle title={t.title} canEdit={t.canEdit} onRename={(v) => a.rename(t.id, v)} wrap />
            </span>
            <span className="ab-meta">
              {t.description && <span className="ab-desc-text" title={t.description}>{t.description.split("\n")[0]}</span>}
              {t.carriedToWeek && <span className="board-carry-tag is-to">Moved to {weekLabel(t.carriedToWeek)}</span>}
              {t.carriedFromWeek && !t.carriedToWeek && (
                <span className="board-carry-tag is-from">
                  <svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round"><path d="M4 12h13M12 6l6 6-6 6" /></svg>
                  From {weekLabel(t.carriedFromWeek)}
                </span>
              )}
            </span>
          </span>
        </div>
      </td>
      {people && !hide.has("by") && <td className="c"><AssigneeCell value={t.assignees ?? []} people={people} disabled={!t.canEdit} onChange={(v) => a.assign(t.id, v)} /></td>}
      {!hide.has("deadline") && (
        <td className={`ab-when${late ? " is-late" : ""}`} title={late ? `${daysLate} day${daysLate === 1 ? "" : "s"} past the deadline` : dueToday ? "Due today" : undefined}>
          <span className="ab-kind"><KindChip iconOnly kind={t.kind} canSwitch={t.canEdit && canGoals && canTasks} onSwitch={(k) => a.switchKind(t.id, k === "goal")} /></span>
          <DateRangeCell short which="range" start={t.startDateISO ?? ""} end={t.deadlineISO ?? ""} disabled={!t.canEdit} placeholder="No date" onChange={(st, en) => a.dates(t.id, st, en)} />
        </td>
      )}
      <td className="ab-act">
        {t.canEdit && (
          <button type="button" className="ab-more" aria-label="More" title="More" onClick={(e) => {
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
            setMenu({ top: r.bottom + 6, left: Math.max(8, r.right - 190) });
          }}>
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
          </button>
        )}
        {menu && createPortal(
          <>
            <div onClick={() => setMenu(null)} style={{ position: "fixed", inset: 0, zIndex: 79 }} />
            <div role="menu" className="board-menu" style={{ top: menu.top, left: menu.left }}>
              <button type="button" onClick={() => { setMenu(null); a.open(t.id); }}>Open details</button>
              {t.carriedFromWeek && <button type="button" onClick={() => { setMenu(null); a.undoCarry(t.id); }}>Undo carry forward</button>}
              <button type="button" style={{ color: "var(--err)" }} onClick={() => { setMenu(null); setConfirming(true); }}>Delete</button>
            </div>
          </>,
          document.body
        )}
        {confirming && (
          <ConfirmDialog title={`Delete this ${t.kind === "goal" ? "goal" : "task"}?`} body={<>&ldquo;{t.title}&rdquo; will be removed. This can&apos;t be undone.</>}
            confirmLabel="Delete" onCancel={() => setConfirming(false)} onConfirm={() => { setConfirming(false); a.remove(t.id); }} />
        )}
      </td>
    </tr>
  );
}

type NewItem = { kind: Kind; title: string; start: string; deadline: string; priorityId: string; week: string; description?: string };

function AddRow({ week, canGoal, canTask, defaultKind, goalsBoardId, tasksBoardId, onClose, onAdd, onAdded }: {
  /** The week it's added from, or null for the page's Add (the dates decide). */
  week: string | null; canGoal: boolean; canTask: boolean; defaultKind: Kind;
  goalsBoardId: string; tasksBoardId: string; onClose: () => void; onAdded: (week: string | null) => void;
  /** Shows the new row at once and saves it in the background. */
  onAdd: (d: NewItem, save: () => Promise<{ ok: boolean; message?: string }>) => void;
}) {
  const hide = useContext(HiddenCols);
  const people = useContext(SpacePeople);
  const [kind, setKind] = useState<Kind>(canGoal && defaultKind === "goal" ? "goal" : canTask ? "task" : "goal");
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  // Added from a week: due that week's Saturday until changed.
  const weekEnd = week && week !== NO_DATE ? addDays(week, 5) : "";
  const [deadline, setDeadline] = useState(weekEnd);
  const [start, setStart] = useState("");
  const [prob, setProb] = useState(0);
  const { statuses: priorities } = usePriorities();
  const defaultPriority = priorities.find((p) => p.id === "prio-normal")?.id ?? priorities[0]?.id ?? "";
  const [priority, setPriority] = useState(defaultPriority);
  const [err, setErr] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const hasDate = !!(start || deadline);
  const ready = !!title.trim() && hasDate;
  const nCols = 2 + (people && !hide.has("by") ? 1 : 0) + (hide.has("deadline") ? 0 : 1);
  const dates = <DateRangeCell short which="range" start={start} end={deadline} placeholder="Date" onChange={(st, en) => { setStart(st); setDeadline(en); setErr(""); }} />;

  function save(keepOpen: boolean) {
    const name = title.trim();
    if (!name) return;
    if (!hasDate) { setErr("Pick a start date or an end date."); return; }
    setErr("");
    // No waiting on the server: the row shows straight away and saves behind it.
    const wk = mondayOf(deadline || start);
    const k = kind, st = start, dl = deadline, pr = priority, pb = prob, ds = desc.trim();
    onAdd({ kind: k, title: name, start: st, deadline: dl, priorityId: pr, week: wk, description: ds }, () => k === "goal"
      ? addWeeklyGoalAction(goalsBoardId, name, { deadline: dl || undefined, startDate: st || undefined, weekOf: wk, probability: pb, priorityId: pr || undefined, description: ds || undefined })
      : addTaskAction(tasksBoardId, name, "NOT_STARTED", dl, { startDate: st, priorityId: pr || undefined, probability: pb, description: ds || undefined }));
    setTitle(""); setDesc(""); setDeadline(weekEnd); setStart(""); setPriority(defaultPriority); setProb(0);
    onAdded(wk);
    if (keepOpen) inputRef.current?.focus(); else onClose();
  }

  return (
    <>
      <tr className="board-new">
        <td colSpan={nCols}>
          <form className="ab-addcard" aria-label="New goal or task" onSubmit={(e) => { e.preventDefault(); save(false); }}
            onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
            <div className="ab-addcard-main">
              <input ref={inputRef} autoFocus value={title} onChange={(e) => setTitle(e.target.value)}
                placeholder={kind === "goal" ? "Goal name" : "Task name"} aria-label="Name" className="ab-addcard-name" />
              <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Description" aria-label="Description" className="ab-addcard-desc" />
            </div>
            <div className="ab-addcard-tools">
              <span className="ab-addcard-date">{dates}</span>
              {defaultPriority ? <span className="ab-addcard-prio"><PriorityPill badge value={priority} onChange={setPriority} /></span> : null}
              {canGoal && canTask && (
                <span className="board-kind-switch" role="radiogroup" aria-label="Type">
                  {(["goal", "task"] as const).map((k) => (
                    <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}>{k === "goal" ? "Goal" : "Task"}</button>
                  ))}
                </span>
              )}
              <button type="button" className="ab-addcard-close" aria-label="Cancel" title="Cancel (Esc)" onClick={onClose}>
                <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
              </button>
              <button type="submit" className="ab-addcard-send" disabled={!ready} aria-label="Add" title={hasDate ? "Add (Enter)" : "Pick a date first"}>
                <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
              </button>
            </div>
          </form>
          {(err || (!hasDate && title.trim())) && (
            <div className="ab-addcard-note" style={{ color: err ? "var(--err)" : "var(--soft)" }}>{err || "Pick a date to add it. Esc closes."}</div>
          )}
        </td>
      </tr>
    </>
  );
}

/**
 * A goal or task opened from the list: a panel on the right, with the list
 * still in view. Everything in it saves as it changes; up and down move to
 * the next one without closing.
 */
function DetailPanel({ item, weekName, people, a, canSwitch, logsBoardId, onClose, onNav, onSaveDesc }: {
  item: Item; weekName: string; people: { id: string; name: string }[] | null; a: RowActions; canSwitch: boolean;
  logsBoardId: string; onClose: () => void; onNav: (dir: -1 | 1) => void; onSaveDesc: (id: string, d: string) => void;
}) {
  const { statuses: priorities } = usePriorities();
  const [title, setTitle] = useState(item.title);
  useEffect(() => { setTitle(item.title); }, [item.title]);
  const [desc, setDesc] = useState(item.description ?? "");
  const [menu, setMenu] = useState<{ top: number; left: number } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [logs, setLogs] = useState<{ id: string; text: string; actorName: string | null; actorId?: string | null; at: string }[] | null>(null);
  // The description saves when it rests for a moment, and on the way out.
  const saved = useRef(item.description ?? "");
  const latest = useRef(desc);
  latest.current = desc;
  useEffect(() => {
    if (desc === saved.current) return;
    const x = setTimeout(() => { saved.current = desc; onSaveDesc(item.id, desc); }, 800);
    return () => clearTimeout(x);
  }, [desc]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (latest.current !== saved.current) onSaveDesc(item.id, latest.current); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let alive = true;
    listBoardLogsAction(logsBoardId).then((res) => { if (alive && res.ok) setLogs(res.logs); });
    return () => { alive = false; };
  }, [logsBoardId, item.id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector("[role=menu], .range-panel, .p-picker, [role=alertdialog]")) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") { (e.target as HTMLElement).blur(); return; }
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const commitTitle = () => { const v = title.trim(); if (!v) setTitle(item.title); else if (v !== item.title) a.rename(item.id, v); };
  const prio = priorities.find((p) => p.id === item.priorityId);
  const mine = (logs ?? []).filter((l) => l.text.includes(`“${item.title}”`)).slice(0, 8);
  const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

  return (
    <aside className="ab-drawer" aria-label={`${item.kind === "goal" ? "Goal" : "Task"} details`}>
      <div className="ab-drawer-top">
        <KindChip kind={item.kind} canSwitch={canSwitch} onSwitch={(k) => a.switchKind(item.id, k === "goal")} />
        <span>{weekName}</span>
        <span className="ab-drawer-btns">
          <button type="button" aria-label="Previous" title="Previous" onClick={() => onNav(-1)}><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 15l6-6 6 6" /></svg></button>
          <button type="button" aria-label="Next" title="Next" onClick={() => onNav(1)}><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg></button>
          {item.canEdit && (
            <button type="button" aria-label="More" title="More" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ top: r.bottom + 6, left: Math.max(8, r.right - 190) }); }}>
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
            </button>
          )}
          <button type="button" aria-label="Close" title="Close" onClick={onClose}><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
        </span>
      </div>

      <div className="ab-drawer-body studio-scroll">
        <div className="ab-drawer-title">
          <StatusButton status={item.status} disabled={!item.canEdit} onChange={(s) => a.move(item.id, s)} />
          {item.canEdit
            ? <textarea value={title} rows={1} aria-label="Title" onChange={(e) => setTitle(e.target.value.replace(/\n/g, " "))} onBlur={commitTitle}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); (e.target as HTMLTextAreaElement).blur(); } }} />
            : <h2>{item.title}</h2>}
        </div>

        <dl className="ab-props">
          <dt>Status</dt>
          <dd><StatusButton label status={item.status} disabled={!item.canEdit} onChange={(s) => a.move(item.id, s)} /></dd>
          <dt>Priority</dt>
          <dd><span className="ab-prop-btn">{item.priorityId ? <PriorityPill value={item.priorityId} disabled={!item.canEdit} onChange={(v) => a.priority(item.id, v)} /> : null}{prio?.label ?? "None"}</span></dd>
          {people ? (
            <>
              <dt>Assigned to</dt>
              <dd><AssigneeCell value={item.assignees ?? []} people={people} disabled={!item.canEdit} onChange={(v) => a.assign(item.id, v)} />
                <span className="ab-prop-note">{(item.assignees ?? []).map((p) => p.name).join(", ")}</span></dd>
            </>
          ) : (item.createdByName ?? item.assignedBy) ? (
            <>
              <dt>Added by</dt>
              <dd><span className="ab-prop-btn"><PersonAvatar name={(item.createdByName ?? item.assignedBy)!} userId={item.createdById} size={20} />{item.createdByName ?? item.assignedBy}</span></dd>
            </>
          ) : null}
          <dt>Dates</dt>
          <dd><DateRangeCell which="range" start={item.startDateISO ?? ""} end={item.deadlineISO ?? ""} disabled={!item.canEdit} placeholder="Pick dates" onChange={(st, en) => a.dates(item.id, st, en)} /></dd>
          <dt>Probability</dt>
          <dd><span className="ab-prop-btn"><PPicker value={item.probability} disabled={!item.canEdit} onChange={(v) => a.probability(item.id, v)} /></span></dd>
          {item.carriedFromWeek && (<><dt>Carried from</dt><dd><span className="ab-prop-btn">{weekLabel(item.carriedFromWeek)}</span></dd></>)}
          {item.carriedToWeek && (<><dt>Moved to</dt><dd><span className="ab-prop-btn">{weekLabel(item.carriedToWeek)}</span></dd></>)}
        </dl>

        <label className="ab-label" htmlFor="ab-desc">Description</label>
        <DescriptionField id="ab-desc" value={desc} onChange={setDesc} disabled={!item.canEdit} rows={4} />

        <div className="ab-activity">
          <span className="ab-label">Activity</span>
          {!logs && <span className="ab-faint">Loading…</span>}
          {logs && mine.length === 0 && <span className="ab-faint">No changes logged yet.</span>}
          {mine.map((l) => (
            <span key={l.id}><b>{l.actorName || "Someone"}</b> {l.text.replace(` ${`“${item.title}”`}`, "")} <em>· {when(l.at)}</em></span>
          ))}
        </div>
      </div>

      {menu && createPortal(
        <>
          <div onClick={() => setMenu(null)} style={{ position: "fixed", inset: 0, zIndex: 79 }} />
          <div role="menu" className="board-menu" style={{ top: menu.top, left: menu.left }}>
            {item.carriedFromWeek && <button type="button" onClick={() => { setMenu(null); a.undoCarry(item.id); onClose(); }}>Undo carry forward</button>}
            <button type="button" style={{ color: "var(--err)" }} onClick={() => { setMenu(null); setConfirming(true); }}>Delete</button>
          </div>
        </>,
        document.body
      )}
      {confirming && (
        <ConfirmDialog title={`Delete this ${item.kind === "goal" ? "goal" : "task"}?`} body={<>&ldquo;{item.title}&rdquo; will be removed. This can&apos;t be undone.</>}
          confirmLabel="Delete" onCancel={() => setConfirming(false)} onConfirm={() => { setConfirming(false); a.remove(item.id); onClose(); }} />
      )}
    </aside>
  );
}

function Notepad({ note, onClose }: { note: PersonNote; onClose: () => void }) {
  const router = useRouter();
  const [text, setText] = useState(note.content);
  const [saving, startSave] = useTransition();
  const [err, setErr] = useState("");
  const edited = note.updatedAt
    ? `Last edited ${new Date(note.updatedAt).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}${note.updatedBy ? ` by ${note.updatedBy}` : ""}`
    : "Nothing written yet.";
  function save() {
    setErr("");
    startSave(async () => {
      const res = await saveWeeklyGoalNoteAction(note.personId, text);
      if (!res.ok) { setErr(res.message || "Couldn't save the note."); return; }
      router.refresh();
      onClose();
    });
  }
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(20,22,31,.4)", zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center", padding: 20, animation: "ui-scrim-in .2s ease" }}>
      <div role="dialog" aria-modal="true" aria-label="Notepad" onClick={(e) => e.stopPropagation()} style={{ width: "min(680px, 100%)", boxSizing: "border-box", background: "#fff", borderRadius: 22, padding: 24, animation: "ui-sheet-in .3s var(--ease-out)" }}>
        <h2 style={{ margin: "0 0 4px", fontSize: 22 }}>Notepad - {note.personName}</h2>
        <p style={{ fontSize: 13, color: "var(--soft)", margin: "0 0 14px" }}>{edited}</p>
        <textarea className="studio-input" autoFocus value={text} onChange={(e) => setText(e.target.value)} rows={14}
          onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") save(); }}
          placeholder={`Notes about ${note.personName}'s weekly goals…`} style={{ resize: "vertical", lineHeight: 1.6 }} />
        {err && <div style={{ color: "var(--err)", fontSize: 13, marginTop: 8 }}>{err}</div>}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 16 }}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="btn" onClick={save} disabled={saving || text === note.content}>{saving ? "Saving…" : "Save"}</button>
        </div>
      </div>
    </div>
  );
}

/** Everything that changed on this Board, newest first. */
export function LogsPanel({ boardId, title, onClose }: { boardId: string; title: string; onClose: () => void }) {
  const [logs, setLogs] = useState<{ id: string; text: string; actorName: string | null; actorId?: string | null; at: string }[] | null>(null);
  const [err, setErr] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    let alive = true;
    listBoardLogsAction(boardId).then((res) => {
      if (!alive) return;
      if (res.ok) setLogs(res.logs); else setErr(res.message);
    });
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => { alive = false; document.removeEventListener("keydown", onKey); };
  }, [boardId, onClose]);

  // Grouped by day, in the viewer's time.
  const days = new Map<string, typeof logs>();
  const ql = query.trim().toLowerCase();
  for (const l of (logs ?? []).filter((x) => !ql || `${x.actorName ?? ""} ${x.text}`.toLowerCase().includes(ql))) {
    const d = new Date(l.at);
    const key = d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
    if (!days.has(key)) days.set(key, []);
    days.get(key)!.push(l);
  }

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(28,27,26,.28)", zIndex: 60, display: "flex", justifyContent: "flex-end", animation: "ui-scrim-in .2s ease" }}>
      <aside role="dialog" aria-modal="true" aria-label="Activity log" onClick={(e) => e.stopPropagation()} className="board-logs">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600, color: "#0F172A" }}>Activity log</h2>
            <p style={{ margin: "2px 0 0", fontSize: 12.5, color: "#64748B" }}>Every change on {title}, newest first.</p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="fl-icon-btn">
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>
        <div style={{ position: "relative", marginTop: 14 }}>
          <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ position: "absolute", left: 13, top: "50%", transform: "translateY(-50%)", color: "#94A3B8" }}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input autoComplete="off" autoCorrect="off" spellCheck={false} data-1p-ignore data-lpignore="true" type="search" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" aria-label="Search the logs" className="fl-input" style={{ paddingLeft: 36, width: "100%" }} />
        </div>
        <div className="studio-scroll" style={{ flex: 1, overflowY: "auto", marginTop: 12, paddingRight: 4 }}>
          {err && <div className="badge-err" style={{ display: "block", padding: "10px 12px", borderRadius: 12, fontSize: 13.5, textTransform: "none", letterSpacing: 0 }}>{err}</div>}
          {!logs && !err && <p style={{ color: "var(--soft)", fontSize: 14 }}>Loading…</p>}
          {logs && logs.length > 0 && days.size === 0 && <p style={{ color: "var(--soft)", fontSize: 14, margin: "8px 2px" }}>Nothing matches &ldquo;{query.trim()}&rdquo;.</p>}
          {logs && logs.length === 0 && (
            <div className="fl-empty" style={{ padding: "28px 18px", textAlign: "center", color: "#64748B", fontSize: 14 }}>
              Nothing logged yet. Adds, edits, moves and deletes show up here from now on.
            </div>
          )}
          {[...days.entries()].map(([day, list]) => (
            <section key={day} style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 12, fontWeight: 600, letterSpacing: ".08em", textTransform: "uppercase", color: "#64748B", margin: "6px 4px 4px" }}>{day}</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 0 }}>
                {list!.map((l) => (
                  <div key={l.id} className="board-log-row">
                    <PersonAvatar name={l.actorName || "Someone"} userId={l.actorId} size={28} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 14, lineHeight: 1.45, color: "#0F172A" }}><strong style={{ fontWeight: 600 }}>{l.actorName || "Someone"}</strong> {l.text}</div>
                      <div style={{ fontSize: 12, color: "#64748B", marginTop: 2 }}>{new Date(l.at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </aside>
    </div>
  );
}

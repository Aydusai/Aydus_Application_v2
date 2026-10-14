"use client";

import { useRef } from "react";
import type { TaskStatus } from "../kanban/kanban-client";
import { PriorityPill } from "../status-list";
import { PersonAvatar } from "../avatar";

/**
 * The Board as a kanban: a row per week, a column per status. Cards are
 * picked up and dropped anywhere - another status, another week, or a new
 * place in the same spot - and the cards around them make room as you go.
 */

export type KanbanItem = {
  id: string;
  title: string;
  kind: "goal" | "task";
  status: TaskStatus;
  deadlineISO: string | null;
  startDateISO?: string | null;
  priorityId?: string;
  probability: number;
  createdByName?: string | null;
  assignedBy: string | null;
  canEdit: boolean;
  carriedToWeek?: string | null;
  carriedFromWeek?: string | null;
  description?: string | null;
};

/**
 * P (probability) on its 0 to 1 scale, in tenths. Older items were scored out
 * of 10; those read as tenths (7 shows as 0.7) without rewriting anything.
 */
export function pValue(v: number): number {
  if (!Number.isFinite(v) || v <= 0) return 0;
  return v > 1 ? Math.min(1, Math.round(v) / 10) : Math.round(v * 10) / 10;
}

export type KanbanLane = { key: string; label: string; isThisWeek: boolean; items: KanbanItem[] };

const COLS: { key: TaskStatus; label: string; dot: string }[] = [
  { key: "NOT_STARTED", label: "To do", dot: "#C3C8D6" },
  { key: "IN_PROGRESS", label: "In progress", dot: "#F5B700" },
  { key: "COMPLETE", label: "Completed", dot: "var(--studio-mint-ink)" },
];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (iso: string) => { const d = new Date(iso + "T00:00:00Z"); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };
/** "12 - 13 Oct", "30 Sep - 2 Oct", or just the deadline when there's no start. */
const range = (start: string | null | undefined, end: string) => {
  if (!start || start >= end) return short(end);
  return start.slice(0, 7) === end.slice(0, 7) ? `${Number(start.slice(8))} - ${short(end)}` : `${short(start)} - ${short(end)}`;
};

export function KanbanView({ lanes, today, onOpen, onPriority, onDrop, laneExtra, weekName }: {
  lanes: KanbanLane[];
  today: string;
  onOpen: (id: string) => void;
  onPriority: (id: string, priorityId: string) => void;
  /** Where a card was dropped: its week, its status, and the new order of that cell. */
  onDrop: (id: string, week: string, status: TaskStatus, orderedIds: string[]) => void;
  /** Under a week's name: its Carry forward button, for past weeks. */
  laneExtra?: (week: string, items: KanbanItem[]) => React.ReactNode;
  /** "12 - 17 Oct" for a week's Monday. */
  weekName: (monday: string) => string;
}) {
  const root = useRef<HTMLDivElement>(null);

  const startDrag = (e: React.PointerEvent<HTMLElement>, item: KanbanItem) => {
    if (e.button !== 0 || !item.canEdit || item.carriedToWeek) return;
    const card = e.currentTarget;
    const startX = e.clientX, startY = e.clientY;
    const r0 = card.getBoundingClientRect();
    let clone: HTMLElement | null = null;
    let holder: HTMLElement | null = null;
    let target: { cell: HTMLElement; index: number } | null = null;
    let raf = 0;
    let lastX = startX, lastY = startY;

    const place = () => {
      if (!clone) return;
      clone.style.transform = `translate(${lastX - startX}px, ${lastY - startY}px) rotate(1.2deg) scale(1.03)`;
      clone.style.visibility = "hidden";
      const under = document.elementFromPoint(lastX, lastY);
      clone.style.visibility = "";
      const cell = under?.closest<HTMLElement>(".kb-cell");
      if (!cell || cell.dataset.locked) return;
      const cards = Array.from(cell.querySelectorAll<HTMLElement>(".kb-card")).filter((c) => c !== card);
      let index = cards.length;
      for (let i = 0; i < cards.length; i++) {
        const r = cards[i].getBoundingClientRect();
        if (lastY < r.top + r.height / 2) { index = i; break; }
      }
      if (target && target.cell === cell && target.index === index) return;
      target = { cell, index };
      // The gap: a placeholder the size of the card, where it would land.
      if (!holder) { holder = document.createElement("div"); holder.className = "kb-holder"; holder.style.height = `${r0.height}px`; }
      const before = cards[index] ?? null;
      cell.insertBefore(holder, before);
    };
    const edge = () => {
      const step = lastY < 80 ? -Math.ceil((80 - lastY) / 6) : lastY > window.innerHeight - 80 ? Math.ceil((lastY - window.innerHeight + 80) / 6) : 0;
      if (step && clone) { window.scrollBy(0, step); place(); }
      raf = requestAnimationFrame(edge);
    };

    const onMove = (ev: PointerEvent) => {
      lastX = ev.clientX; lastY = ev.clientY;
      if (!clone) {
        if (Math.hypot(lastX - startX, lastY - startY) < 5) return;
        // Pick it up.
        clone = card.cloneNode(true) as HTMLElement;
        clone.classList.add("kb-lifted");
        Object.assign(clone.style, { position: "fixed", left: `${r0.left}px`, top: `${r0.top}px`, width: `${r0.width}px`, margin: "0", zIndex: "90", pointerEvents: "none" });
        document.body.appendChild(clone);
        card.classList.add("kb-ghost");
        document.body.classList.add("is-row-dragging");
        raf = requestAnimationFrame(edge);
      }
      place();
    };
    const end = (cancel: boolean) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      cancelAnimationFrame(raf);
      if (!clone) { if (!cancel) onOpen(item.id); return; }
      const finalTarget = target;
      const done = () => {
        clone?.remove();
        holder?.remove();
        card.classList.remove("kb-ghost");
        document.body.classList.remove("is-row-dragging");
        if (cancel || !finalTarget) return;
        const cell = finalTarget.cell;
        const ids = Array.from(cell.querySelectorAll<HTMLElement>(".kb-card")).map((c) => c.dataset.id!).filter((id) => id !== item.id);
        ids.splice(finalTarget.index, 0, item.id);
        onDrop(item.id, cell.dataset.week!, cell.dataset.status as TaskStatus, ids);
      };
      // Settle into the gap, then hand over.
      const dest = holder?.getBoundingClientRect();
      if (dest && clone && !cancel) {
        clone.style.transition = "transform .18s cubic-bezier(.2,.8,.2,1)";
        clone.style.transform = `translate(${dest.left - r0.left}px, ${dest.top - r0.top}px)`;
        setTimeout(done, 180);
      } else done();
    };
    const onUp = () => end(false);
    const onCancel = () => end(true);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  };

  return (
    <div className="studio-card kb" ref={root}>
      <div className="kb-scroll">
        <div className="kb-grid">
          <div />
          {COLS.map((c) => (
            <div key={c.key} className="kb-colh"><i style={{ background: c.dot }} />{c.label}</div>
          ))}
          {lanes.map((lane) => {
            const done = lane.items.filter((t) => t.status === "COMPLETE" && !t.carriedToWeek).length;
            const total = lane.items.filter((t) => !t.carriedToWeek).length;
            return [
              <div key={`${lane.key}-name`} className="kb-lane">
                <b>{lane.label}</b>
                {lane.isThisWeek && <span className="board-this-week">This week</span>}
                <span className="kb-lane-count">{total ? `${done} of ${total} done` : lane.items.length ? "All carried forward" : "Nothing yet"}</span>
                {laneExtra?.(lane.key, lane.items)}
              </div>,
              ...COLS.map((c) => {
                const cards = lane.items.filter((t) => t.status === c.key);
                return (
                  <div key={`${lane.key}-${c.key}`} className="kb-cell" data-week={lane.key} data-status={c.key}>
                    {cards.map((t) => {
                      const late = t.status !== "COMPLETE" && !t.carriedToWeek && !!t.deadlineISO && t.deadlineISO < today;
                      const dueToday = t.status !== "COMPLETE" && !t.carriedToWeek && t.deadlineISO === today;
                      const days = late ? Math.round((Date.parse(today) - Date.parse(t.deadlineISO!)) / 86400000) : 0;
                      const by = t.createdByName ?? t.assignedBy;
                      return (
                        <div key={t.id} data-id={t.id} role="button" tabIndex={0}
                          className={`kb-card${t.status === "COMPLETE" ? " is-done" : ""}${t.carriedToWeek ? " is-carried" : ""}${t.canEdit && !t.carriedToWeek ? " can-drag" : ""}`}
                          onPointerDown={(e) => {
                            if ((e.target as HTMLElement).closest(".prio-badge, button")) return;
                            if (!t.canEdit || t.carriedToWeek) return;
                            e.preventDefault();
                            startDrag(e, t);
                          }}
                          onClick={(e) => { if (!t.canEdit || t.carriedToWeek) { if (!(e.target as HTMLElement).closest(".prio-badge")) onOpen(t.id); } }}
                          onKeyDown={(e) => { if (e.key === "Enter") onOpen(t.id); }}>
                          <span className="kb-top">
                            <span className="kb-flag" onClick={(e) => e.stopPropagation()}>
                              {t.priorityId && <PriorityPill badge value={t.priorityId} disabled={!t.canEdit} onChange={(v) => onPriority(t.id, v)} />}
                            </span>
                            <span className="kb-title">{t.title}</span>
                          </span>
                          <span className="kb-meta">
                            <span className={`board-kind ${t.kind}`}>{t.kind === "goal" ? "Goal" : "Task"}</span>
                            {t.carriedToWeek
                              ? <span className="board-carry-tag is-to">Moved to {weekName(t.carriedToWeek)}</span>
                              : t.deadlineISO && (
                                <span className={`kb-date${late ? " late" : dueToday ? " today" : ""}`}
                                  title={late ? `${days} day${days === 1 ? "" : "s"} late` : dueToday ? "Due today" : undefined}>
                                  <svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
                                  {range(t.startDateISO, t.deadlineISO)}
                                </span>
                              )}
                            {t.carriedFromWeek && !t.carriedToWeek && (
                              <span className="board-carry-tag is-from">
                                <svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round"><path d="M4 12h13M12 6l6 6-6 6" /></svg>
                                From {weekName(t.carriedFromWeek)}
                              </span>
                            )}
                            <span className="kb-right">
                              {t.description && (
                                <button type="button" className="kb-desc" title={t.description} aria-label="Description" onClick={(e) => { e.stopPropagation(); onOpen(t.id); }}>
                                  <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M5 7h14M5 12h14M5 17h9" /></svg>
                                </button>
                              )}
                              <span className="kb-p" style={{ "--v": pValue(t.probability) } as React.CSSProperties} title={`P ${pValue(t.probability)}`}>
                                <span>{pValue(t.probability)}</span>
                              </span>
                              {by && <PersonAvatar name={by} size={24} />}
                            </span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                );
              }),
            ];
          })}
        </div>
      </div>
    </div>
  );
}

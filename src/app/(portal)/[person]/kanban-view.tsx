"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { RangePanel } from "../date-range";
import { ConfirmDialog } from "../confirm";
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

export function KanbanView({ lanes, today, onOpen, onPriority, onDrop, laneExtra, weekName, renderKind, onAdd, addKinds, onDates, onProbability, onDelete, onUndoCarry, hidden, renderBy }: {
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
  /** The Goal / Task tag, clickable where the type can be switched. */
  renderKind?: (item: KanbanItem) => React.ReactNode;
  /** Adds an item to a week and status; resolves to an error message, or null. */
  onAdd?: (week: string, status: TaskStatus, title: string, kind: "goal" | "task") => Promise<string | null>;
  /** Which kinds can be added here (nothing means no + Add). */
  addKinds?: ("goal" | "task")[];
  onDates?: (id: string, start: string, end: string) => void;
  onProbability?: (id: string, p: number) => void;
  onDelete?: (id: string) => void;
  onUndoCarry?: (id: string) => void;
  /** Columns hidden with the filter: the same pieces are hidden on cards. */
  hidden?: Set<string>;
  /** In place of the By face: a space's Assigned to picker. */
  renderBy?: (item: KanbanItem) => React.ReactNode;
}) {
  const hid = (k: string) => !!hidden?.has(k);
  const root = useRef<HTMLDivElement>(null);
  // Folded weeks: a week where everything is done starts folded; any week can be folded or opened by hand.
  const [fold, setFold] = useState<Record<string, boolean>>({});
  const [adding, setAdding] = useState<{ week: string; status: TaskStatus } | null>(null);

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
      const before = cards[index] ?? cell.querySelector<HTMLElement>(".kb-add, .kb-composer");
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
            const live = lane.items.filter((t) => !t.carriedToWeek);
            const done = live.filter((t) => t.status === "COMPLETE").length;
            const total = live.length;
            const allDone = total > 0 && done === total;
            const open = fold[lane.key] ?? !(allDone && !lane.isThisWeek);
            const toggle = () => setFold((f) => ({ ...f, [lane.key]: !open }));
            const name = (
              <div key={`${lane.key}-name`} className="kb-lane">
                <button type="button" className="kb-fold" aria-expanded={open} aria-label={`${open ? "Fold" : "Open"} ${lane.label}`} onClick={toggle}>
                  <b>{lane.label}</b>
                  <svg aria-hidden="true" className="kb-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
                </button>
                {lane.isThisWeek && <span className="board-this-week">This week</span>}
                <span className="kb-lane-count">{total ? `${done} of ${total} done` : lane.items.length ? "All carried forward" : "Nothing yet"}</span>
                {laneExtra?.(lane.key, lane.items)}
              </div>
            );
            if (!open) {
              return [
                name,
                <button key={`${lane.key}-folded`} type="button" className={`kb-folded${allDone ? " is-done" : ""}`} onClick={toggle} aria-label={`Open ${lane.label}`}>
                  {allDone ? (
                    <>
                      <span className="kb-folded-tick" aria-hidden="true">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                      </span>
                      <b>All done</b>
                    </>
                  ) : total ? COLS.map((c) => {
                    const n = live.filter((t) => t.status === c.key).length;
                    return n ? <span key={c.key} className="kb-folded-n"><i style={{ background: c.dot }} />{n} {c.label.toLowerCase()}</span> : null;
                  }) : <span className="kb-folded-n">Nothing yet</span>}
                  <span className="kb-folded-chev" aria-hidden="true">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
                  </span>
                </button>,
              ];
            }
            return [
              name,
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
                            // Menus and pickers live in portals; their events bubble here through React, not the page.
                            if (!e.currentTarget.contains(e.target as Node)) return;
                            if ((e.target as HTMLElement).closest(".prio-badge, button")) return;
                            if (!t.canEdit || t.carriedToWeek) return;
                            e.preventDefault();
                            startDrag(e, t);
                          }}
                          onClick={(e) => { if (!e.currentTarget.contains(e.target as Node)) return; if (!t.canEdit || t.carriedToWeek) { if (!(e.target as HTMLElement).closest(".prio-badge, button")) onOpen(t.id); } }}
                          onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) onOpen(t.id); }}>
                          <span className="kb-top">
                            <span className="kb-flag" onClick={(e) => e.stopPropagation()}>
                              {t.priorityId && <PriorityPill badge value={t.priorityId} disabled={!t.canEdit} onChange={(v) => onPriority(t.id, v)} />}
                            </span>
                            <span className="kb-title">{t.title}</span>
                            {t.canEdit && onDelete && (
                              <CardMenu item={t} onOpen={() => onOpen(t.id)} onDelete={() => onDelete(t.id)}
                                onUndoCarry={t.carriedFromWeek && onUndoCarry ? () => onUndoCarry(t.id) : undefined} />
                            )}
                          </span>
                          <span className="kb-meta">
                            {renderKind && !t.carriedToWeek
                              ? <span className="kb-kind" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>{renderKind(t)}</span>
                              : <span className={`board-kind ${t.kind}`}>{t.kind === "goal" ? "Goal" : "Task"}</span>}
                            {t.carriedToWeek
                              ? <span className="board-carry-tag is-to">Moved to {weekName(t.carriedToWeek)}</span>
                              : t.deadlineISO && !hid("deadline") && (
                                <DateChip start={hid("start") ? "" : t.startDateISO ?? ""} end={t.deadlineISO} late={late} dueToday={dueToday}
                                  title={late ? `${days} day${days === 1 ? "" : "s"} late` : dueToday ? "Due today" : undefined}
                                  disabled={!t.canEdit || !onDates} onChange={(st, en) => onDates?.(t.id, st, en)} />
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
                              {!hid("p") && <PPicker small value={t.probability} disabled={!t.canEdit || !!t.carriedToWeek || !onProbability} onChange={(v) => onProbability?.(t.id, v)} />}
                              {!hid("by") && (renderBy
                                ? <span onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()} style={{ display: "inline-flex" }}>{renderBy(t)}</span>
                                : by && <PersonAvatar name={by} size={24} />)}
                            </span>
                          </span>
                        </div>
                      );
                    })}
                    {onAdd && addKinds && addKinds.length > 0 && lane.key !== "nodate" && (
                      adding?.week === lane.key && adding.status === c.key
                        ? <Composer kinds={addKinds} hint={`Due ${short(addDays(lane.key, 5))}`} onClose={() => setAdding(null)}
                            onAdd={(title, kind) => onAdd(lane.key, c.key, title, kind)} />
                        : <button type="button" className="kb-add" onClick={() => setAdding({ week: lane.key, status: c.key })}>+ Add</button>
                    )}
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

const addDays = (iso: string, n: number) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** Name it, pick Goal or Task, Enter adds it here and keeps the box open for the next one. */
function Composer({ kinds, hint, onAdd, onClose }: {
  kinds: ("goal" | "task")[]; hint: string;
  onAdd: (title: string, kind: "goal" | "task") => Promise<string | null>; onClose: () => void;
}) {
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState(kinds[0]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const save = async () => {
    const name = title.trim();
    if (!name || busy) return;
    setBusy(true); setErr("");
    const msg = await onAdd(name, kind);
    setBusy(false);
    if (msg) { setErr(msg); return; }
    setTitle("");
    input.current?.focus();
  };
  return (
    <div className="kb-composer">
      <input ref={input} autoFocus value={title} disabled={busy} maxLength={300} placeholder={kind === "goal" ? "New weekly goal" : "New task"} aria-label="Name"
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); save(); } if (e.key === "Escape") onClose(); }}
        onBlur={() => { if (!title.trim() && !busy) onClose(); }} />
      <span className="kb-composer-row">
        {kinds.length > 1 && (
          <span className="board-kind-switch" role="radiogroup" aria-label="Type">
            {kinds.map((k) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k} onMouseDown={(e) => e.preventDefault()} onClick={() => setKind(k)}>{k === "goal" ? "Goal" : "Task"}</button>
            ))}
          </span>
        )}
        <span className="kb-composer-hint">{err || (busy ? "Adding…" : `${hint} · Enter to add`)}</span>
      </span>
    </div>
  );
}

/** P, 0 to 1 in tenths: a ring that fills as it grows. Click it for a slider with a stop at every tenth. */
export function PPicker({ value, disabled, onChange, small = false, plain = false }: { value: number; disabled?: boolean; onChange: (v: number) => void; small?: boolean; /** Just the number, no ring (the Board list). */ plain?: boolean }) {
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const v = pValue(value);
  const [draft, setDraft] = useState(v);
  const track = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!at) return;
    const close = () => setAt(null);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("resize", close); window.addEventListener("scroll", close, true); document.addEventListener("keydown", esc);
    track.current?.focus();
    return () => { window.removeEventListener("resize", close); window.removeEventListener("scroll", close, true); document.removeEventListener("keydown", esc); };
  }, [at]);
  const commit = (x: number) => { if (x !== v) onChange(x); };
  const fromX = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    return Math.round(Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * 10) / 10;
  };
  return (
    <>
      <button type="button" className={plain ? "p-num" : `p-ring${small ? " is-small" : ""}`} style={{ "--v": v } as React.CSSProperties} disabled={disabled}
        aria-haspopup="dialog" aria-expanded={!!at} title={`P ${v}`} aria-label={`Probability ${v}`}
        onClick={(e) => {
          e.stopPropagation();
          if (at) { setAt(null); return; }
          const r = e.currentTarget.getBoundingClientRect();
          const W = 264, H = 96;
          setDraft(v);
          setAt({ top: r.bottom + 6 + H > window.innerHeight ? r.top - H - 6 : r.bottom + 6, left: Math.max(8, Math.min(r.left + r.width / 2 - W / 2, window.innerWidth - W - 8)) });
        }}>
        <span>{v}</span>
      </button>
      {at && createPortal(
        <>
          <div onClick={() => setAt(null)} onPointerDown={(e) => e.stopPropagation()} style={{ position: "fixed", inset: 0, zIndex: 79 }} />
          <div role="dialog" aria-label="Probability" className="p-picker" style={{ top: at.top, left: at.left }} onClick={(e) => e.stopPropagation()}>
            <span className="p-picker-label">Probability <b>{draft}</b></span>
            <div ref={track} className="p-slider" role="slider" tabIndex={0} aria-label="Probability" aria-valuemin={0} aria-valuemax={1} aria-valuenow={draft}
              onPointerDown={(e) => {
                e.stopPropagation();
                const el = e.currentTarget;
                el.setPointerCapture(e.pointerId);
                let cur = fromX(e.clientX);
                setDraft(cur);
                const move = (ev: PointerEvent) => { cur = fromX(ev.clientX); setDraft(cur); };
                const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); commit(cur); };
                el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
              }}
              onKeyDown={(e) => {
                const step = e.key === "ArrowRight" || e.key === "ArrowUp" ? 0.1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -0.1 : 0;
                if (e.key === "Enter") { setAt(null); return; }
                if (!step) return;
                e.preventDefault();
                const n = Math.round(Math.min(1, Math.max(0, draft + step)) * 10) / 10;
                setDraft(n); commit(n);
              }}>
              <span className="p-slider-track" />
              <span className="p-slider-fill" style={{ width: `${draft * 100}%` }} />
              {Array.from({ length: 11 }, (_, i) => <span key={i} className={`p-slider-tick${i / 10 <= draft ? " on" : ""}`} style={{ left: `${i * 10}%` }} />)}
              <span className="p-slider-thumb" style={{ left: `${draft * 100}%` }} />
            </div>
            <span className="p-slider-ends"><span>0</span><span>0.5</span><span>1</span></span>
          </div>
        </>,
        document.body
      )}
    </>
  );
}

/** The date chip: start - deadline. Click to change either, in the same range picker as the List. */
function DateChip({ start, end, late, dueToday, title, disabled, onChange }: {
  start: string; end: string; late: boolean; dueToday: boolean; title?: string; disabled: boolean; onChange: (start: string, end: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={ref} type="button" disabled={disabled} title={title} className={`kb-date${late ? " late" : dueToday ? " today" : ""}`}
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}>
        <svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
        {range(start, end)}
      </button>
      {open && <RangePanel anchor={ref.current} side="end" start={start} end={end} onClose={(s, e2) => { setOpen(false); if (s !== start || e2 !== end) onChange(s, e2); }} />}
    </>
  );
}

/** ⋯ on a card: open it, undo a carry forward, or delete it (after a confirm). */
function CardMenu({ item, onOpen, onDelete, onUndoCarry }: { item: KanbanItem; onOpen: () => void; onDelete: () => void; onUndoCarry?: () => void }) {
  const [menu, setMenu] = useState<{ top: number; left: number } | null>(null);
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("scroll", close, true); window.addEventListener("resize", close); document.addEventListener("keydown", esc);
    return () => { window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); document.removeEventListener("keydown", esc); };
  }, [menu]);
  return (
    <>
      <button type="button" className={`kb-more${menu ? " is-open" : ""}`} aria-label="More" title="More" aria-haspopup="menu" aria-expanded={!!menu}
        onClick={(e) => {
          e.stopPropagation();
          const r = e.currentTarget.getBoundingClientRect();
          setMenu({ top: r.bottom + 156 > window.innerHeight ? r.top - 150 : r.bottom + 6, left: Math.max(8, Math.min(r.right - 190, window.innerWidth - 198)) });
        }}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
      </button>
      {menu && createPortal(
        <>
          <div onClick={() => setMenu(null)} style={{ position: "fixed", inset: 0, zIndex: 79 }} />
          <div role="menu" className="board-menu" style={{ top: menu.top, left: menu.left }}>
            <button type="button" role="menuitem" onClick={() => { setMenu(null); onOpen(); }}>Open details</button>
            {onUndoCarry && <button type="button" role="menuitem" onClick={() => { setMenu(null); onUndoCarry(); }}>Undo carry forward</button>}
            <button type="button" role="menuitem" style={{ color: "var(--err)" }} onClick={() => { setMenu(null); setConfirming(true); }}>Delete</button>
          </div>
        </>,
        document.body
      )}
      {confirming && createPortal(
        <ConfirmDialog title={`Delete this ${item.kind === "goal" ? "goal" : "task"}?`} body={<>&ldquo;{item.title}&rdquo; will be removed. This can&apos;t be undone.</>}
          confirmLabel="Delete" onCancel={() => setConfirming(false)} onConfirm={() => { setConfirming(false); onDelete(); }} />,
        document.body
      )}
    </>
  );
}

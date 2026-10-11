"use client";

import { useEffect, useRef } from "react";
import { flushSync } from "react-dom";

/**
 * Drag-to-reorder for Board table rows, done the direct way: the row stays
 * glued to the pointer (from wherever it was grabbed), its neighbours slide
 * aside to make room, the ends of the group resist softly instead of stopping
 * dead, and on release the row settles into its slot before the new order is
 * saved. Esc puts it back.
 *
 * Rows opt in with `data-reorder-id` and `data-reorder-group`; a drag only
 * moves within its group. Positions are set straight on the elements while
 * dragging (no re-render per pointer move), and cleared in the same frame the
 * new order renders, so nothing jumps.
 */
const EASE = "cubic-bezier(.32, .72, 0, 1)"; // settles without overshoot
const SETTLE_MS = 260;
const THRESHOLD = 4; // px before a press becomes a drag

/** Soft resistance past a boundary - the further past, the less it follows. */
function rubberband(over: number, size: number, c = 0.55) {
  return (over * size * c) / (size + c * Math.abs(over));
}

type Drag = {
  id: string;
  group: string;
  row: HTMLElement;
  rows: HTMLElement[];
  ids: string[];
  from: number;
  to: number;
  startY: number;
  rects: DOMRect[];
  active: boolean;
  onCommit: (group: string, ids: string[]) => void;
  cleanup: () => void;
};

export function useRowReorder() {
  const drag = useRef<Drag | null>(null);
  const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  useEffect(() => () => drag.current?.cleanup(), []);

  function clearStyles(rows: HTMLElement[]) {
    for (const r of rows) {
      r.style.transform = "";
      r.style.transition = "";
      r.style.position = "";
      r.style.zIndex = "";
      r.style.filter = "";
      r.style.background = "";
      r.style.cursor = "";
    }
    document.body.style.userSelect = "";
    document.body.style.cursor = "";
  }

  function finish(d: Drag, commit: boolean) {
    d.cleanup();
    drag.current = null;
    if (!d.active) return;
    const { rows, rects, from } = d;
    const to = commit ? d.to : from;
    // Where the row comes to rest: past every row it crossed.
    let offset = 0;
    if (to > from) for (let i = from + 1; i <= to; i++) offset += rects[i].height;
    if (to < from) for (let i = to; i < from; i++) offset -= rects[i].height;

    const ms = reduced() ? 0 : SETTLE_MS;
    d.row.style.transition = `transform ${ms}ms ${EASE}, filter ${ms}ms ${EASE}`;
    d.row.style.transform = `translateY(${offset}px)`;
    d.row.style.filter = "none";
    if (!commit) rows.forEach((r, i) => { if (i !== from) r.style.transform = ""; });

    window.setTimeout(() => {
      if (to !== from) {
        const ids = [...d.ids];
        const [moved] = ids.splice(from, 1);
        ids.splice(to, 0, moved);
        // Render the new order and drop the offsets in the same frame.
        flushSync(() => d.onCommit(d.group, ids));
      }
      clearStyles(rows);
    }, ms);
  }

  /** Call from the drag handle's onPointerDown. */
  function start(e: React.PointerEvent, onCommit: (group: string, ids: string[]) => void) {
    if (e.button !== 0 || drag.current) return;
    const row = (e.currentTarget as HTMLElement).closest("tr") as HTMLElement | null;
    const group = row?.dataset.reorderGroup;
    const tbody = row?.parentElement;
    if (!row || group == null || !tbody) return;
    e.preventDefault();
    e.stopPropagation();

    const rows = Array.from(tbody.querySelectorAll<HTMLElement>("tr[data-reorder-group]")).filter((r) => r.dataset.reorderGroup === group);
    const from = rows.indexOf(row);
    if (from === -1 || rows.length < 2) return;
    const rects = rows.map((r) => r.getBoundingClientRect());
    const handle = e.currentTarget as HTMLElement;
    const pointerId = e.pointerId;
    try { handle.setPointerCapture(pointerId); } catch { /* not capturable */ }

    const minDy = rects[0].top - rects[from].top;
    const maxDy = rects[rects.length - 1].top - rects[from].top;
    const h = rects[from].height;
    const mid = (i: number) => rects[i].top + rects[i].height / 2;

    const onMove = (ev: PointerEvent) => {
      const d = drag.current;
      if (!d || ev.pointerId !== pointerId) return;
      let dy = ev.clientY - d.startY;
      if (!d.active) {
        if (Math.abs(dy) < THRESHOLD) return;
        d.active = true;
        // Lift: above its neighbours, a soft shadow, a solid face.
        row.style.position = "relative";
        row.style.zIndex = "6";
        row.style.background = "var(--sheet)";
        row.style.filter = "drop-shadow(0 8px 18px rgba(23,21,15,.16))";
        row.style.cursor = "grabbing";
        document.body.style.userSelect = "none";
        document.body.style.cursor = "grabbing";
        const ms = reduced() ? 0 : 200;
        rows.forEach((r, i) => { if (i !== from) r.style.transition = `transform ${ms}ms ${EASE}`; });
      }
      if (dy < minDy) dy = minDy + rubberband(dy - minDy, h);
      if (dy > maxDy) dy = maxDy + rubberband(dy - maxDy, h);
      row.style.transform = `translateY(${dy}px)`;

      // The slot under the row's centre.
      const centre = mid(from) + dy;
      let to = from;
      for (let i = 0; i < from; i++) if (centre < mid(i)) { to = i; break; }
      for (let i = rows.length - 1; i > from; i--) if (centre > mid(i)) { to = i; break; }
      d.to = to;
      rows.forEach((r, i) => {
        if (i === from) return;
        const shift = from < i && i <= to ? -h : to <= i && i < from ? h : 0;
        r.style.transform = shift ? `translateY(${shift}px)` : "";
      });
    };
    const onUp = (ev: PointerEvent) => { if (ev.pointerId === pointerId && drag.current) finish(drag.current, true); };
    const onCancel = () => { if (drag.current) finish(drag.current, false); };
    const onKey = (ev: KeyboardEvent) => { if (ev.key === "Escape" && drag.current) finish(drag.current, false); };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey);

    drag.current = {
      id: row.dataset.reorderId ?? "", group, row, rows, ids: rows.map((r) => r.dataset.reorderId ?? ""),
      from, to: from, startY: e.clientY, rects, active: false, onCommit,
      cleanup: () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        window.removeEventListener("keydown", onKey);
        try { handle.releasePointerCapture(pointerId); } catch { /* already released */ }
      },
    };
  }

  return { start };
}

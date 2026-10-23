"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * One calendar for a start date and an end date (the deadline). Either cell
 * opens it; the first click picks the date of the side you opened, then it
 * moves on to the other side. Nothing is saved until the panel closes.
 */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DOW = ["M", "T", "W", "T", "F", "S", "S"];
const W = 300;

const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
export function fmtDay(v: string): string {
  const [y, m, d] = v.split("-").map(Number);
  return `${d} ${SHORT[m - 1]} ${y}`;
}
const todayISO = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

export function DateRangeCell({
  which, start, end, onChange, disabled = false, placeholder = "-", extra, short = false,
}: {
  /** Which date this cell shows (and which side the panel starts on); "range" shows both, as "8 - 13 Oct". */
  which: "start" | "end" | "range";
  start: string;
  end: string;
  onChange: (start: string, end: string) => void;
  disabled?: boolean;
  placeholder?: string;
  /** Shown after the date, e.g. "2d late". */
  extra?: React.ReactNode;
  /** "12 Oct" without the year (the week's heading already says when). */
  short?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const value = which === "start" ? start : which === "end" ? end : end || start;
  const day = (v: string) => (short ? fmtDay(v).replace(/ \d{4}$/, "") : fmtDay(v));
  const label = which === "range" && start && end && start !== end
    ? (start.slice(0, 7) === end.slice(0, 7) ? `${+start.slice(8)} - ${day(end)}` : `${day(start)} - ${day(end)}`)
    : value ? day(value) : "";
  return (
    <>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}
        className={`range-cell${value ? "" : " is-empty"}`}
        style={{ cursor: disabled ? "default" : "pointer", color: value ? "var(--ink)" : "var(--faint)" }}
      >
        {label || placeholder}
        {extra}
      </button>
      {open && (
        <RangePanel
          anchor={btnRef.current}
          side={which === "range" ? "end" : which}
          start={start}
          end={end}
          onClose={(s, e2) => { setOpen(false); if (s !== start || e2 !== end) onChange(s, e2); }}
        />
      )}
    </>
  );
}

export function RangePanel({ anchor, side, start: s0, end: e0, onClose, single = false }: {
  anchor: HTMLElement | null; side: "start" | "end"; start: string; end: string;
  onClose: (start: string, end: string) => void;
  /** One date only (a deadline): no start tab, and picking a day is the answer. */
  single?: boolean;
}) {
  const [start, setStart] = useState(s0);
  const [end, setEnd] = useState(e0);
  const [active, setActive] = useState<"start" | "end">(side);
  const seed = (side === "start" ? s0 : e0) || s0 || e0 || todayISO();
  const [view, setView] = useState({ y: +seed.slice(0, 4), m: +seed.slice(5, 7) - 1 });
  const [hover, setHover] = useState("");
  const latest = useRef({ start, end });
  latest.current = { start, end };

  const r = anchor?.getBoundingClientRect();
  const left = r ? Math.min(Math.max(8, r.left), window.innerWidth - W - 8) : 8;
  const below = r ? r.bottom + 8 : 80;
  const top = r && below + 400 > window.innerHeight ? Math.max(8, r.top - 408) : below;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(latest.current.start, latest.current.end); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function pick(d: string) {
    if (single) { setEnd(d); onClose("", d); return; }
    if (active === "start") {
      setStart(d);
      if (end && d > end) setEnd("");
      setActive("end");
    } else {
      if (start && d < start) { setEnd(start); setStart(d); } else setEnd(d);
      onClose(start && d < start ? d : start, start && d < start ? start : d);
    }
  }
  const shift = (n: number) => setView((v) => { const m = v.m + n; return { y: v.y + Math.floor(m / 12), m: ((m % 12) + 12) % 12 }; });

  const first = new Date(Date.UTC(view.y, view.m, 1)).getUTCDay();
  const offset = (first + 6) % 7; // weeks start on Monday
  const days = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate();
  const cells: (number | null)[] = [...Array(offset).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const today = todayISO();
  const rangeEnd = end || (active === "end" && start && hover > start ? hover : "");

  return createPortal(
    <div data-datepicker-panel="" onClick={(e) => e.stopPropagation()}>
      <div onClick={() => onClose(latest.current.start, latest.current.end)} style={{ position: "fixed", inset: 0, zIndex: 79 }} />
      <div role="dialog" aria-label="Pick dates" className="range-panel" style={{ top, left, width: W }}>
        <div className="range-tabs">
          {(single ? (["end"] as const) : (["start", "end"] as const)).map((k) => {
            const v = k === "start" ? start : end;
            return (
              <button key={k} type="button" aria-pressed={active === k} onClick={() => setActive(k)}>
                <span>{k === "start" ? "Start date" : single ? "Deadline" : "End date"}</span>
                <strong>{v ? fmtDay(v) : "Not set"}</strong>
              </button>
            );
          })}
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", margin: "12px 2px 8px" }}>
          <strong style={{ fontFamily: "var(--font-studio-display)", fontSize: 17 }}>{MONTHS[view.m]} {view.y}</strong>
          <span style={{ display: "flex", gap: 6 }}>
            <button type="button" className="range-nav" aria-label="Previous month" onClick={() => shift(-1)}>‹</button>
            <button type="button" className="range-nav" aria-label="Next month" onClick={() => shift(1)}>›</button>
          </span>
        </div>
        <div className="range-grid" onMouseLeave={() => setHover("")}>
          {DOW.map((d, i) => <span key={i} className="range-dow">{d}</span>)}
          {cells.map((d, i) => {
            if (d === null) return <span key={i} />;
            const k = iso(view.y, view.m, d);
            const isEdge = k === start || k === end;
            const inRange = !!start && !!rangeEnd && k > start && k < rangeEnd;
            return (
              <button key={i} type="button" onMouseEnter={() => setHover(k)} onClick={() => pick(k)}
                className={`range-day${isEdge ? " is-edge" : ""}${inRange ? " in-range" : ""}${k === today ? " is-today" : ""}`}>
                {d}
              </button>
            );
          })}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 10 }}>
          <button type="button" className="range-link" onClick={() => { setStart(""); setEnd(""); setActive(single ? "end" : "start"); }}>Clear</button>
          <button type="button" className="range-done" onClick={() => onClose(start, end)}>Done</button>
        </div>
      </div>
    </div>,
    document.body
  );
}

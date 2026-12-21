"use client";

import { useEffect, useRef, useState } from "react";
import { Floating } from "../floating";
import { ChevronDown, ChevronSide, focusSoon } from "./shared";

const FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, "0")}`;
const parse = (v: string | undefined | null): [number, number] | null => {
  const m = /^(\d{4})-(\d{2})$/.exec(v ?? "");
  return m ? [Number(m[1]), Number(m[2])] : null;
};
const shiftYm = (v: string, d: number) => {
  const p = parse(v);
  if (!p) return v;
  const t = p[0] * 12 + (p[1] - 1) + d;
  return ym(Math.floor(t / 12), (t % 12) + 1);
};
/** "December 2026" for "2026-12". */
export function monthLabel(v: string): string {
  const p = parse(v);
  return p ? `${FULL[p[1] - 1]} ${p[0]}` : v;
}
function thisMonth() {
  const d = new Date();
  return ym(d.getFullYear(), d.getMonth() + 1);
}

export type MonthPickerProps = {
  /** "YYYY-MM". */
  value: string;
  onChange: (value: string) => void;
  /** Earliest pickable month, "YYYY-MM" (optional). */
  min?: string;
  /** Latest pickable month, "YYYY-MM": later months are disabled. Commonly the current month. */
  max?: string;
  /** Show the outer < > buttons that step one month either side of the button. */
  showArrows?: boolean;
  /** Month drawn with the violet outline. Defaults to the current month on this device. */
  current?: string;
  /** Hidden input for forms. */
  name?: string;
  disabled?: boolean;
  /** sm = 32px (default; card headers), md = 36px (form fields). */
  size?: "sm" | "md";
  className?: string;
  id?: string;
  "aria-label"?: string;
};

/**
 * "December 2026 v" that opens a small popover: the year with < > to switch
 * it, then a 3 x 4 grid of months. Picked month solid violet, the current
 * month outlined, months past `max` (or before `min`) disabled. Arrow keys
 * move through the grid, Page Up / Down change the year.
 */
export function MonthPicker({
  value, onChange, min, max, showArrows = false, current, name, disabled = false, size = "sm", className = "", id, ...aria
}: MonthPickerProps) {
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(() => parse(value)?.[0] ?? new Date().getFullYear());
  const [focusM, setFocusM] = useState(1);
  const btnRef = useRef<HTMLButtonElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const sel = parse(value);
  const now = current ?? thisMonth();
  const out = (v: string) => (min !== undefined && v < min) || (max !== undefined && v > max);
  const minY = parse(min)?.[0];
  const maxY = parse(max)?.[0];

  const openIt = () => {
    if (disabled) return;
    const p = sel ?? parse(now) ?? [new Date().getFullYear(), 1];
    setYear(p[0]);
    setFocusM(p[1]);
    setOpen(true);
  };
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) btnRef.current?.focus({ preventScroll: true });
  };
  const pick = (v: string) => { if (out(v)) return; if (v !== value) onChange(v); close(); };

  // Focus follows the keyboard position in the grid (and lands on the picked month on open).
  useEffect(() => {
    if (!open) return;
    return focusSoon(() => gridRef.current?.querySelector<HTMLButtonElement>(`[data-m="${focusM}"]`));
  }, [open, focusM, year]);

  const onGridKey = (e: React.KeyboardEvent) => {
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 };
    if (e.key in step) {
      e.preventDefault();
      const t = year * 12 + (focusM - 1) + step[e.key];
      const ny = Math.floor(t / 12);
      if ((minY !== undefined && ny < minY) || (maxY !== undefined && ny > maxY)) return;
      setYear(ny); setFocusM((t % 12) + 1);
    } else if (e.key === "PageUp" || e.key === "PageDown") {
      e.preventDefault();
      const ny = year + (e.key === "PageUp" ? -1 : 1);
      if ((minY !== undefined && ny < minY) || (maxY !== undefined && ny > maxY)) return;
      setYear(ny);
    } else if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "Tab") { e.preventDefault(); }
  };

  const prev = shiftYm(value, -1), next = shiftYm(value, 1);
  const label = sel ? `${FULL[sel[1] - 1]} ${sel[0]}` : "Select a month";

  return (
    <span className={`ui-mp ${className}`}>
      {showArrows && (
        <button type="button" className={`ui-sq is-${size}`} aria-label="Previous month" disabled={disabled || !sel || out(prev)} onClick={() => onChange(prev)}>
          <ChevronSide dir="left" />
        </button>
      )}
      <button
        ref={btnRef}
        type="button"
        id={id}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={aria["aria-label"] ? `${aria["aria-label"]}: ${label}` : undefined}
        disabled={disabled}
        className={`ui-field ui-mp-btn is-${size}${open ? " is-open" : ""}${sel ? "" : " is-empty"}`}
        onClick={() => (open ? close() : openIt())}
        onKeyDown={(e) => { if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); openIt(); } }}
      >
        <span className="ui-field-text">{label}</span>
        <ChevronDown />
      </button>
      {showArrows && (
        <button type="button" className={`ui-sq is-${size}`} aria-label="Next month" disabled={disabled || !sel || out(next)} onClick={() => onChange(next)}>
          <ChevronSide dir="right" />
        </button>
      )}
      {name !== undefined && <input type="hidden" name={name} value={value} />}
      <Floating anchor={btnRef} open={open} onClose={() => close(false)} width={272} className="ui-pop ui-mp-pop" role="dialog" ariaLabel="Pick a month">
        <div className="ui-mp-head">
          <button type="button" className="ui-sq is-sm is-plain" aria-label="Previous year" tabIndex={-1} disabled={minY !== undefined && year <= minY} onClick={() => setYear((y) => y - 1)}>
            <ChevronSide dir="left" />
          </button>
          <span className="ui-mp-year" aria-live="polite">{year}</span>
          <button type="button" className="ui-sq is-sm is-plain" aria-label="Next year" tabIndex={-1} disabled={maxY !== undefined && year >= maxY} onClick={() => setYear((y) => y + 1)}>
            <ChevronSide dir="right" />
          </button>
        </div>
        <div ref={gridRef} className="ui-mp-grid" role="grid" aria-label={String(year)} onKeyDown={onGridKey}>
          {SHORT.map((s, i) => {
            const v = ym(year, i + 1);
            const on = sel && sel[0] === year && sel[1] === i + 1;
            return (
              <button
                key={s}
                type="button"
                role="gridcell"
                data-m={i + 1}
                tabIndex={focusM === i + 1 ? 0 : -1}
                aria-selected={!!on}
                aria-label={`${FULL[i]} ${year}`}
                aria-current={v === now ? "date" : undefined}
                aria-disabled={out(v) || undefined}
                className={`ui-mp-cell${on ? " is-on" : ""}${v === now ? " is-now" : ""}${out(v) ? " is-off" : ""}`}
                onClick={() => pick(v)}
              >
                {s}
              </button>
            );
          })}
        </div>
      </Floating>
    </span>
  );
}

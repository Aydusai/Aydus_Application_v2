"use client";

import { useEffect, useRef, useState } from "react";
import { Floating } from "../floating";
import { formatTime, joinTime, parseTime, splitTime, timeInRange } from "./time";
import { scrollIntoList } from "./shared";

export type TimePickerProps = {
  /** "HH:mm" 24-hour, or "" for none. */
  value: string;
  onChange: (value: string) => void;
  /** Hidden input (value "HH:mm") so it posts with a <form>. */
  name?: string;
  placeholder?: string;
  disabled?: boolean;
  /** Earliest / latest allowed time, "HH:mm". Cells outside are disabled and typed times outside are not taken. */
  min?: string;
  max?: string;
  /** Minutes column step (default 1). Typing any minute still works. */
  minuteStep?: number;
  /** md = 36px (default), sm = 32px. */
  size?: "sm" | "md";
  className?: string;
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  required?: boolean;
};

const HOURS = Array.from({ length: 12 }, (_, i) => i + 1);

const CLOCK = (
  <svg className="ui-tp-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
);

/**
 * A time box that reads "9:00 AM". Type into it ("9", "930pm", "21:15") or
 * pick from the popover: hour 01-12, minute, AM/PM columns. Each pick applies
 * straight away; outside click or Esc closes. Up / Down step the minutes.
 */
export function TimePicker({
  value, onChange, name, placeholder = "Select time", disabled = false, min, max, minuteStep = 1,
  size = "md", className = "", id, required, ...aria
}: TimePickerProps) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(formatTime(value));
  const [typing, setTyping] = useState(false);
  const [bad, setBad] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const colRefs = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];

  // Show the outside value whenever we aren't in the middle of typing.
  useEffect(() => { if (!typing) setDraft(formatTime(value)); }, [value, typing]);

  const parts = splitTime(value);
  const minutes = Array.from({ length: Math.ceil(60 / Math.max(1, minuteStep)) }, (_, i) => i * Math.max(1, minuteStep));
  if (parts && !minutes.includes(parts.m)) { minutes.push(parts.m); minutes.sort((a, b) => a - b); }
  const ok = (v: string) => timeInRange(v, min, max);
  const set = (v: string) => { setBad(false); if (v !== value) onChange(v); };

  // Selected cells centred in their columns when it opens.
  useEffect(() => {
    if (!open) return;
    const raf = requestAnimationFrame(() => colRefs.forEach((r) => scrollIntoList(r.current, r.current?.querySelector<HTMLElement>(".is-on") ?? null, true)));
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const commit = () => {
    setTyping(false);
    const t = draft.trim();
    if (t === "") { setBad(false); if (value !== "") onChange(""); setDraft(""); return; }
    const v = parseTime(t);
    if (v && ok(v)) { set(v); setDraft(formatTime(v)); }
    else { setBad(true); setDraft(formatTime(value)); }
  };

  const base = parts ?? { h12: 9, m: 0, pm: false };
  const pickHour = (h12: number) => set(joinTime(h12, parts?.m ?? 0, base.pm));
  const pickMin = (m: number) => set(joinTime(base.h12, m, base.pm));
  const pickPm = (pm: boolean) => set(joinTime(base.h12, parts?.m ?? 0, pm));

  const stepMinutes = (d: number) => {
    const cur = parts ? parts.h * 60 + parts.m : 9 * 60;
    const next = ((cur + d) % 1440 + 1440) % 1440;
    const v = `${String(Math.floor(next / 60)).padStart(2, "0")}:${String(next % 60).padStart(2, "0")}`;
    if (ok(v)) { setTyping(false); set(v); }
  };

  const hourOff = (h12: number) => !minutes.some((m) => ok(joinTime(h12, m, base.pm)));
  const minOff = (m: number) => !ok(joinTime(base.h12, m, base.pm));
  const pmOff = (pm: boolean) => !HOURS.some((h) => minutes.some((m) => ok(joinTime(h, m, pm))));

  const cell = (key: string | number, label: string, on: boolean, off: boolean, act: () => void) => (
    <button
      key={key}
      type="button"
      tabIndex={-1}
      className={`ui-tp-cell${on ? " is-on" : ""}`}
      aria-pressed={on}
      disabled={off}
      onMouseDown={(e) => e.preventDefault() /* keep focus (and the caret) in the box */}
      onClick={() => { setTyping(false); act(); }}
    >
      {label}
    </button>
  );

  return (
    <div ref={wrapRef} className={`ui-field ui-tp is-${size}${open ? " is-open" : ""}${bad ? " is-bad" : ""}${disabled ? " is-disabled" : ""} ${className}`}
      onMouseDown={(e) => { if (e.target !== inputRef.current && !disabled) { e.preventDefault(); inputRef.current?.focus(); setOpen(true); } }}>
      {CLOCK}
      <input
        ref={inputRef}
        id={id}
        type="text"
        inputMode="text"
        autoComplete="off"
        spellCheck={false}
        className="ui-tp-input"
        placeholder={placeholder}
        value={draft}
        disabled={disabled}
        required={required}
        aria-label={aria["aria-label"]}
        aria-labelledby={aria["aria-labelledby"]}
        aria-invalid={bad || undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          setTyping(true);
          setDraft(e.target.value);
          const v = parseTime(e.target.value);
          if (v && ok(v)) set(v);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); commit(); setOpen(false); }
          else if (e.key === "Escape") { if (typing) commit(); setOpen(false); }
          else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setOpen(true); stepMinutes((e.key === "ArrowUp" ? 1 : -1) * Math.max(1, minuteStep)); }
          else if (e.key === "Tab") setOpen(false);
        }}
      />
      {name !== undefined && <input type="hidden" name={name} value={value} />}
      <Floating anchor={wrapRef} open={open && !disabled} onClose={() => setOpen(false)} className="ui-pop ui-tp-pop" role="dialog" ariaLabel="Pick a time">
        <div className="ui-tp-cols">
          <div ref={colRefs[0]} className="ui-tp-col" aria-label="Hour">
            {HOURS.map((h) => cell(h, String(h).padStart(2, "0"), parts?.h12 === h, hourOff(h), () => pickHour(h)))}
          </div>
          <div ref={colRefs[1]} className="ui-tp-col" aria-label="Minute">
            {minutes.map((m) => cell(m, String(m).padStart(2, "0"), parts?.m === m, minOff(m), () => pickMin(m)))}
          </div>
          <div ref={colRefs[2]} className="ui-tp-col is-short" aria-label="AM or PM">
            {cell("am", "AM", !!parts && !parts.pm, pmOff(false), () => pickPm(false))}
            {cell("pm", "PM", !!parts && parts.pm, pmOff(true), () => pickPm(true))}
          </div>
        </div>
      </Floating>
    </div>
  );
}

"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { ConfirmDialog } from "./confirm";
import { DatePicker } from "./timeoff/timeoff-client";
import { TONE, type Tone } from "./pill";
import { useStatuses, usePriorities } from "./status-list";

/**
 * The bar along the bottom of the screen while rows are selected on a Board
 * table: set status, priority or dates for all of them, move them to the
 * other half, or delete them.
 */
export function SelectionBar({
  count, noun, onClear, onStatus, onPriority, onStartDate, onDeadline, moveLabel, onMove, onDelete,
}: {
  count: number;
  /** "goal" / "task", for the delete question. */
  noun: string;
  onClear: () => void;
  onStatus?: (statusId: string) => void;
  onPriority?: (priorityId: string) => void;
  onStartDate?: (date: string) => void;
  onDeadline?: (date: string) => void;
  moveLabel?: string;
  onMove?: () => void;
  onDelete?: () => void;
}) {
  const { statuses } = useStatuses();
  const { statuses: priorities } = usePriorities();
  const [open, setOpen] = useState<null | "status" | "priority" | "dates">(null);
  const [confirming, setConfirming] = useState(false);
  const [start, setStart] = useState("");
  const [due, setDue] = useState("");
  if (count === 0 || typeof document === "undefined") return null;

  const toggle = (k: "status" | "priority" | "dates") => setOpen((o) => (o === k ? null : k));
  const btn = (active = false): React.CSSProperties => ({
    display: "inline-flex", alignItems: "center", gap: 7, background: active ? "rgba(255,255,255,.12)" : "none",
    border: 0, borderRadius: 8, cursor: "pointer", color: "var(--kf-F3F1EA)", fontFamily: "var(--font-sans)", fontSize: 13.5,
    padding: "8px 12px", whiteSpace: "nowrap",
  });
  const pop: React.CSSProperties = {
    position: "absolute", bottom: "calc(100% + 10px)", left: 0, minWidth: 200, background: "var(--sheet)", color: "var(--ink)",
    border: "1px solid var(--line)", borderRadius: 12, boxShadow: "0 14px 34px rgba(23,21,15,.2)", padding: "6px 0", zIndex: 2,
    animation: "ui-pop-in .18s var(--ease-out)", transformOrigin: "bottom left",
  };
  const item: React.CSSProperties = {
    display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", background: "none", border: "none",
    cursor: "pointer", padding: "9px 14px", fontFamily: "var(--font-sans)", fontSize: 13.5, color: "var(--ink)",
  };
  const swatch = (tone: string) => {
    const t = TONE[(tone in TONE ? tone : "blue") as Tone];
    return <span style={{ width: 12, height: 12, borderRadius: "50%", background: t.bg, border: `1.5px solid ${t.fg}`, flexShrink: 0 }} />;
  };
  const divider = <span style={{ width: 1, alignSelf: "stretch", margin: "6px 4px", background: "var(--kb-FFFFFF-a018)" }} />;

  return createPortal(
    <div data-datepicker-panel style={{ position: "fixed", left: "50%", bottom: 24, transform: "translateX(-50%)", zIndex: 78, maxWidth: "calc(100vw - 24px)" }}>
      {open && <div onClick={() => setOpen(null)} style={{ position: "fixed", inset: 0, zIndex: 0 }} />}
      <div style={{ position: "relative", zIndex: 1, display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap", background: "var(--kb-1D1C19-a086)", backdropFilter: "blur(20px) saturate(180%)", WebkitBackdropFilter: "blur(20px) saturate(180%)", borderTop: "1px solid var(--kl-FFFFFF-a014)", borderRadius: 14, padding: 8, boxShadow: "0 18px 44px rgba(0,0,0,.32)", animation: "ui-rise-in .3s var(--ease-out)" }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 10, border: "1px solid var(--kl-FFFFFF-a022)", borderRadius: 9, padding: "7px 12px", color: "var(--kf-F3F1EA)", fontFamily: "var(--font-sans)", fontSize: 13.5, marginRight: 6 }}>
          {count} {count === 1 ? noun : `${noun}s`} selected
          <button type="button" onClick={onClear} title="Clear selection" aria-label="Clear selection" style={{ background: "none", border: 0, cursor: "pointer", color: "var(--kf-F3F1EA)", fontSize: 14, padding: 0, lineHeight: 1 }}>✕</button>
        </span>

        {onStatus && statuses.length > 0 && (
          <span style={{ position: "relative" }}>
            <button type="button" onClick={() => toggle("status")} style={btn(open === "status")}>◎ Status</button>
            {open === "status" && (
              <div style={pop}>
                {statuses.map((s) => (
                  <button key={s.id} type="button" style={item} onClick={() => { setOpen(null); onStatus(s.id); }}>{swatch(s.tone)} {s.label}</button>
                ))}
              </div>
            )}
          </span>
        )}

        {onPriority && priorities.length > 0 && (
          <span style={{ position: "relative" }}>
            <button type="button" onClick={() => toggle("priority")} style={btn(open === "priority")}>⚑ Priority</button>
            {open === "priority" && (
              <div style={pop}>
                {priorities.map((p) => (
                  <button key={p.id} type="button" style={item} onClick={() => { setOpen(null); onPriority(p.id); }}>{swatch(p.tone)} {p.label}</button>
                ))}
              </div>
            )}
          </span>
        )}

        {(onStartDate || onDeadline) && (
          <span style={{ position: "relative" }}>
            <button type="button" onClick={() => toggle("dates")} style={btn(open === "dates")}>▦ Dates</button>
            {open === "dates" && (
              <div style={{ ...pop, padding: "12px 14px", minWidth: 240, display: "flex", flexDirection: "column", gap: 10 }}>
                {onStartDate && (
                  <label style={{ fontSize: 12, color: "var(--soft)", fontWeight: 600 }}>
                    Start date
                    <DatePicker compact clearable value={start} onChange={(v) => { setStart(v); onStartDate(v); }} />
                  </label>
                )}
                {onDeadline && (
                  <label style={{ fontSize: 12, color: "var(--soft)", fontWeight: 600 }}>
                    Deadline
                    <DatePicker compact clearable value={due} onChange={(v) => { setDue(v); onDeadline(v); }} />
                  </label>
                )}
              </div>
            )}
          </span>
        )}

        {(onMove || onDelete) && divider}
        {onMove && moveLabel && <button type="button" onClick={onMove} style={btn()}>⇢ {moveLabel}</button>}
        {onDelete && (
          <button type="button" onClick={() => setConfirming(true)} title="Delete" aria-label="Delete selected" style={{ ...btn(), color: "var(--kf-FF8A7A)" }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /><path d="M10 11v6M14 11v6" /><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" /></svg>
          </button>
        )}
      </div>
      {confirming && onDelete && (
        <ConfirmDialog
          title={`Delete ${count} ${count === 1 ? noun : `${noun}s`}?`}
          body={<>They&apos;ll be removed from the Board. This can&apos;t be undone.</>}
          confirmLabel="Delete"
          onCancel={() => setConfirming(false)}
          onConfirm={() => { setConfirming(false); onDelete(); }}
        />
      )}
    </div>,
    document.body
  );
}

/** The row's select box: shown on hover, or always while anything is selected. */
export function RowCheckbox({ checked, onChange }: { checked: boolean; onChange: () => void }) {
  return (
    <span
      role="checkbox"
      aria-checked={checked}
      tabIndex={0}
      className="row-select"
      onClick={(e) => { e.stopPropagation(); onChange(); }}
      onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); onChange(); } }}
      title={checked ? "Unselect" : "Select"}
      style={{
        width: 15, height: 15, borderRadius: 4, flexShrink: 0, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center",
        border: `1.5px solid ${checked ? "var(--ink)" : "var(--faint)"}`, background: checked ? "var(--ink)" : "transparent",
      }}
    >
      {checked && <svg width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="var(--paper)" strokeWidth="2.2" strokeLinecap="round"><path d="M2 6l3 3 5-5" /></svg>}
    </span>
  );
}

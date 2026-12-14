"use client";

import { Chevron } from "./chevron";

/**
 * The one palette every colored status pill in the app draws from - the
 * Creators table's dropdowns, and now any other table's status-like column.
 * Green and red are the two fixed anchors (a clear "good" and "not"); the
 * rest are pastels in the same soft family for whatever sits in between,
 * rather than each table inventing its own slightly-different color story.
 */
export const TONE = {
  green:  { bg: "#d4edbc", fg: "#2f6b2a" },
  red:    { bg: "#ffcfc9", fg: "#9a352a" },
  amber:  { bg: "#ffe8b8", fg: "#8a6414" },
  orange: { bg: "#ffdcb8", fg: "#8a4a14" },
  blue:   { bg: "#d6e4f7", fg: "#2f4f8a" },
  teal:   { bg: "#c9ece4", fg: "#1f6b5c" },
  purple: { bg: "#e3d9f7", fg: "#5b3f96" },
  grey:   { bg: "#e8e5de", fg: "#5f5b52" },
} as const;

export type Tone = keyof typeof TONE;
export type PillOption = { value: string; label: string; tone: Tone };

/**
 * A native <select>, painted as a colored pill matching its current value.
 * The browser's own dropdown behavior (keyboard, click-to-open, screen
 * readers) stays intact - only the paint job changes. Sizes to its own text
 * (width: fit-content) rather than stretching to fill its column, so the
 * pill stays the same small size everywhere it's used.
 */
export function PillSelect({
  value, options, onChange, disabled = false,
}: {
  value: string; options: PillOption[]; onChange: (v: string) => void; disabled?: boolean;
}) {
  const current = options.find((o) => o.value === value);
  const tone = TONE[current?.tone ?? "blue"];

  // Read-only contexts (a board with no edit rights) get the same colored
  // badge, just without the arrow or a real control underneath - a disabled
  // <select> would still look interactive and pick up the browser's own
  // greyed-out styling, undoing the color it's there to show.
  if (disabled) {
    return (
      <span
        title={current?.label ?? value}
        style={{
          display: "inline-block", width: "fit-content", maxWidth: 220, fontFamily: "var(--font-sans)",
          fontSize: 12, fontWeight: 600, color: tone.fg, background: tone.bg,
          borderRadius: 999, padding: "4px 9px",
          overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
        }}
      >
        {current?.label ?? value}
      </span>
    );
  }

  // The pill is drawn by hand, sized to the longest option so every pill in a
  // column matches; the real <select> sits invisibly on top to keep the
  // browser's own dropdown.
  return (
    <span
      title={current?.label ?? value}
      style={{
        position: "relative", display: "inline-flex", alignItems: "center", width: "fit-content", maxWidth: "100%", textAlign: "left",
        fontFamily: "var(--font-sans)", fontSize: 12, fontWeight: 600, color: tone.fg, background: tone.bg,
        borderRadius: 999, padding: "4px 22px 4px 9px", cursor: "pointer",
      }}
    >
      {/* Every option stacked in one grid cell, only the current one visible:
          all pills in a column come out as wide as the longest option. */}
      <span style={{ display: "inline-grid", maxWidth: 190 }}>
        {options.map((o) => (
          <span key={o.value} aria-hidden={o.value !== value}
            style={{ gridArea: "1 / 1", visibility: o.value === value ? "visible" : "hidden", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {o.label}
          </span>
        ))}
        {!current && <span style={{ gridArea: "1 / 1", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{value}</span>}
      </span>
      <span style={{ position: "absolute", right: 6, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }}>
        <Chevron color={tone.fg} />
      </span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={current?.label ?? "Choose"}
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0, cursor: "pointer", border: 0, fontSize: 12 }}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} style={{ color: "var(--kf-000000)", background: "var(--kb-FFFFFF)" }}>{o.label}</option>
        ))}
      </select>
    </span>
  );
}

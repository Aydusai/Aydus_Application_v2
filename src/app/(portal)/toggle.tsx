"use client";

import { useState } from "react";

/**
 * A foldable band with a title, an optional note beside it, and a count on the
 * right. `nested` is the quieter, indented variant used inside another Toggle.
 *
 * Shared so the Dashboard and All Goals fold the same way - two implementations
 * of "a section you can collapse" drift apart.
 */
export function Toggle({
  title,
  note,
  count,
  nested = false,
  defaultOpen = false,
  children,
}: {
  title: string;
  note?: string;
  count: number;
  nested?: boolean;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div
      style={{
        borderTop: "1px solid var(--line)",
        paddingTop: nested ? 10 : 14,
        marginTop: nested ? 0 : 2,
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        style={{
          display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left",
          background: "none", border: "none", cursor: "pointer", padding: 0,
          fontFamily: "var(--font-sans)",
        }}
      >
        <span style={{ color: "var(--soft)", fontSize: 11, width: 14, flexShrink: 0 }}>{open ? "\u25be" : "\u25b8"}</span>
        <span
          style={{
            fontSize: nested ? 13 : 14.5,
            fontWeight: nested ? 500 : 700,
            color: nested ? "var(--soft)" : "var(--ink)",
          }}
        >
          {title}
        </span>
        {note && <span className="faint" style={{ fontSize: 12.5 }}>{note}</span>}
        <span className="faint" style={{ fontSize: 12.5, marginLeft: "auto", flexShrink: 0 }}>{count}</span>
      </button>

      {open && <div style={{ padding: nested ? "14px 0 18px 24px" : "18px 0 22px" }}>{children}</div>}
    </div>
  );
}

/** The line shown when a fold opens onto nothing. */
export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="faint serif" style={{ fontSize: 15, margin: 0 }}>{children}</p>;
}

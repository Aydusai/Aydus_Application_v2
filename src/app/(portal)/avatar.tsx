"use client";

import { useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * A person as a small round badge of their initials, in a soft colour that
 * stays the same for them everywhere. Hover (or focus) shows their full name.
 */
const PALETTE: { bg: string; fg: string }[] = [
  { bg: "var(--kb-FDE6DC)", fg: "var(--kf-8A3B14)" }, // peach
  { bg: "var(--kb-DFF0E6)", fg: "var(--kf-2F6B3A)" }, // mint
  { bg: "var(--kb-E3E7FD)", fg: "var(--kf-2C3AA8)" }, // periwinkle
  { bg: "var(--kb-F3E3F7)", fg: "var(--kf-7A2F8A)" }, // lilac
  { bg: "var(--kb-FDF1D3)", fg: "var(--kf-8A6414)" }, // butter
  { bg: "var(--kb-DCF0F0)", fg: "var(--kf-1F6B6B)" }, // sea
  { bg: "var(--kb-FBE2E6)", fg: "var(--kf-9A2B45)" }, // rose
];

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0][0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1][0] ?? "" : parts[0][1] ?? "";
  return (first + last).toUpperCase();
}

function colourFor(name: string) {
  let h = 0;
  for (const ch of name.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

export function PersonAvatar({ name, size = 26 }: { name: string; size?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [tip, setTip] = useState<{ top: number; left: number } | null>(null);
  const c = colourFor(name);
  const show = () => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setTip({ top: r.top - 6, left: r.left + r.width / 2 });
  };
  return (
    <span
      ref={ref}
      tabIndex={0}
      aria-label={name}
      onMouseEnter={show}
      onMouseLeave={() => setTip(null)}
      onFocus={show}
      onBlur={() => setTip(null)}
      onClick={(e) => e.stopPropagation()}
      style={{
        width: size, height: size, borderRadius: "50%", flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center",
        background: c.bg, color: c.fg, fontFamily: "var(--font-sans)", fontSize: Math.round(size * 0.4), fontWeight: 700, letterSpacing: ".02em", cursor: "default",
      }}
    >
      {initials(name)}
      {tip && createPortal(
        <span role="tooltip" style={{
          position: "fixed", top: tip.top, left: tip.left, transform: "translate(-50%, -100%)", zIndex: 9999, pointerEvents: "none",
          background: "var(--t-fill)", color: "var(--paper)", fontFamily: "var(--font-sans)", fontSize: 12, fontWeight: 600,
          padding: "5px 9px", borderRadius: 7, whiteSpace: "nowrap", boxShadow: "0 8px 20px rgba(23,21,15,.18)",
          animation: "ui-fade-in .12s ease",
        }}>
          {name}
        </span>,
        document.body
      )}
    </span>
  );
}

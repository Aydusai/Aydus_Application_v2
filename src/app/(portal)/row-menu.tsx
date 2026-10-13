"use client";

import { useState } from "react";
import { createPortal } from "react-dom";

export type RowMenuItem = { label: string; onClick: () => void; danger?: boolean; disabled?: boolean };

/** The ⋯ at the end of a table row: a small menu of what you can do with it. */
export function RowMenu({ items, label = "More" }: { items: RowMenuItem[]; label?: string }) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  return (
    <>
      <button
        type="button"
        className="row-dots"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={!!pos}
        onClick={(e) => {
          e.stopPropagation();
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          setPos({ top: r.bottom + 6, left: Math.max(8, r.right - 180) });
        }}
      >
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
      </button>
      {pos && createPortal(
        <>
          <div onClick={() => setPos(null)} style={{ position: "fixed", inset: 0, zIndex: 79 }} />
          <div role="menu" className="board-menu" style={{ top: pos.top, left: pos.left }}>
            {items.map((it) => (
              <button key={it.label} type="button" role="menuitem" disabled={it.disabled} style={it.danger ? { color: "var(--err)" } : undefined}
                onClick={() => { setPos(null); it.onClick(); }}>
                {it.label}
              </button>
            ))}
          </div>
        </>,
        document.body
      )}
    </>
  );
}

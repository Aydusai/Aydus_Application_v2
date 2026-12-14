"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";

/**
 * A yes/no gate in front of something irreversible.
 *
 * Styled rather than a native confirm() so it matches the rest of the portal,
 * and so the destructive button can be marked as such. Escape cancels, and the
 * cancel button holds focus - the safe option is the one you land on.
 */
export function ConfirmDialog({
  title,
  body,
  confirmLabel = "Delete",
  pending = false,
  onConfirm,
  onCancel,
}: {
  title: string;
  body?: React.ReactNode;
  confirmLabel?: string;
  pending?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onCancel]);

  if (typeof document === "undefined") return null;
  // Portalled to <body>: a card or row with a transform or containment would
  // otherwise trap the fixed scrim inside itself.
  return createPortal(
    <div
      onClick={(e) => { e.stopPropagation(); onCancel(); }}
      style={{
        position: "fixed", inset: 0, background: "var(--kb-1C1B1A-a032)", animation: "ui-scrim-in .2s ease", zIndex: 80,
        display: "flex", alignItems: "center", justifyContent: "center", padding: 24,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        style={{
          animation: "ui-sheet-in .3s var(--ease-out)",
          background: "var(--kb-FFFFFF)", border: 0, borderRadius: 14, boxShadow: "0 0 0 1px var(--kl-ECEAE6), 0 24px 60px rgba(28,27,26,.18)", fontFamily: "var(--font-studio)",
          padding: "24px 24px 20px", width: "100%", maxWidth: 400,
          // Explicit rather than inherited - this dialog gets mounted inside
          // all sorts of ancestors (a right-aligned table cell among them),
          // and being position:fixed doesn't stop text-align from inheriting
          // from wherever it physically sits in the DOM.
          textAlign: "left",
        }}
      >
        <h3 style={{ fontFamily: "var(--font-studio)", fontSize: 17, fontWeight: 600, margin: "0 0 8px", lineHeight: 1.3 }}>{title}</h3>
        {body && (
          <div style={{ fontSize: 14.5, lineHeight: 1.5, margin: "0 0 20px", color: "var(--kf-6B6862)" }}>{body}</div>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: body ? 0 : 20 }}>
          <button type="button" className="fl-btn ghost" onClick={onCancel} disabled={pending} autoFocus>
            Cancel
          </button>
          <button type="button" className="fl-btn danger" onClick={onConfirm} disabled={pending}>
            {pending ? "Deleting…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

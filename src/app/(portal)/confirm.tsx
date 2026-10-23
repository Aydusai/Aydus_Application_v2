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
        position: "fixed", inset: 0, background: "rgba(23,21,15,.4)", animation: "ui-scrim-in .2s ease", zIndex: 80,
        display: "flex", alignItems: "center", justifyContent: "center", padding: 24,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        style={{
          animation: "ui-sheet-in .3s var(--ease-out)",
          background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 22,
          padding: "24px 24px 20px", width: "100%", maxWidth: 400,
          // Explicit rather than inherited - this dialog gets mounted inside
          // all sorts of ancestors (a right-aligned table cell among them),
          // and being position:fixed doesn't stop text-align from inheriting
          // from wherever it physically sits in the DOM.
          textAlign: "left",
        }}
      >
        <h3 style={{ fontSize: 18, fontWeight: 700, margin: "0 0 10px", lineHeight: 1.3 }}>{title}</h3>
        {body && (
          <div className="muted serif" style={{ fontSize: 15, lineHeight: 1.5, margin: "0 0 20px" }}>{body}</div>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: body ? 0 : 20 }}>
          <button className="btn btn-ghost" style={{ padding: "9px 16px", fontSize: 13 }} onClick={onCancel} disabled={pending} autoFocus>
            Cancel
          </button>
          <button
            onClick={onConfirm}
            disabled={pending}
            style={{
              padding: "9px 18px", fontSize: 13, fontWeight: 600, fontFamily: "var(--font-sans)",
              cursor: pending ? "default" : "pointer", borderRadius: 999,
              border: "1px solid var(--err)", background: "var(--err)", color: "#fff", opacity: pending ? 0.7 : 1,
            }}
          >
            {pending ? "Deleting…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

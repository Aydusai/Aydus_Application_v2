"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

/**
 * A yes/no gate in front of something that matters (deleting, logging out,
 * adding people to a ticket...).
 *
 * Styled rather than a native confirm() so it matches the rest of the portal:
 * centred over a light dim, white rounded card. `tone` marks the confirm
 * button red (danger, the default, for anything destructive) or violet
 * (primary). Escape or a click outside cancels, and the cancel button holds
 * focus - the safe option is the one you land on. Styles: rd-ui.css (ui-cf-).
 */
export function ConfirmDialog({
  title,
  body,
  confirmLabel = "Delete",
  cancelLabel = "Cancel",
  pendingLabel,
  tone = "danger",
  pending = false,
  onConfirm,
  onCancel,
}: {
  title: string;
  body?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Confirm button text while `pending` (default "Deleting…" for danger, "Working…" for primary). */
  pendingLabel?: string;
  tone?: "danger" | "primary";
  pending?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") cancelRef.current(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  if (typeof document === "undefined") return null;
  // Portalled to <body>: a card or row with a transform or containment would
  // otherwise trap the fixed scrim inside itself. text-align is set on the
  // card itself: this gets mounted inside all sorts of ancestors (a
  // right-aligned table cell among them).
  return createPortal(
    <div className="ui-cf-dim" onClick={(e) => { e.stopPropagation(); if (!pending) onCancel(); }}>
      <div className="ui-cf" onClick={(e) => e.stopPropagation()} role="alertdialog" aria-modal="true" aria-label={title}>
        <h3 className="ui-cf-title">{title}</h3>
        {body && <div className="ui-cf-body">{body}</div>}
        <div className="ui-cf-btns">
          <button type="button" className="ui-btn" onClick={onCancel} disabled={pending} autoFocus>
            {cancelLabel}
          </button>
          <button type="button" className={`ui-btn ${tone === "primary" ? "is-primary" : "is-danger"}`} onClick={onConfirm} disabled={pending}>
            {pending ? pendingLabel ?? (tone === "primary" ? "Working…" : "Deleting…") : confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

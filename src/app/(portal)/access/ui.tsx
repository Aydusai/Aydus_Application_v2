"use client";

// Small shared pieces for the Access screens. Styles live in
// src/app/styles/rd-access.css (classes prefixed "ax-").
import { useEffect } from "react";
import { Icon } from "./bits";

export { Pill, StatusPill, STATUS_LABEL, CardHead, Icon, plural, fmtDay, fmtAt, fmtAfter } from "./bits";

export function Banner({ kind, children }: { kind: "err" | "ok" | "warn"; children: React.ReactNode }) {
  return <div className={`ax-banner is-${kind}`} role={kind === "err" ? "alert" : "status"}>{children}</div>;
}

export function Field({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="ax-field">
      <span>{label}</span>
      {children}
      {hint && <span className="ax-hint">{hint}</span>}
    </label>
  );
}

export const monoArea: React.CSSProperties = { fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", fontSize: 13, minHeight: 110, resize: "vertical" };

/** The admin screens' on/off switch (kept as is: the employee page uses it). */
export function Switch({ on, onClick, disabled = false, label }: { on: boolean; onClick: () => void; disabled?: boolean; label: string }) {
  return (
    <button
      type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={onClick}
      style={{
        width: 44, height: 26, flexShrink: 0, borderRadius: 999, border: 0, background: on ? "var(--studio-blue)" : "#D9DCE5",
        position: "relative", cursor: disabled ? "default" : "pointer", transition: "background .15s", opacity: disabled ? 0.6 : 1,
      }}
    >
      <span style={{ position: "absolute", top: 3, left: on ? 21 : 3, width: 20, height: 20, borderRadius: "50%", background: "#fff", boxShadow: "0 1px 3px rgba(20,22,31,.25)", transition: "left .15s" }} />
    </button>
  );
}

/** The small violet switch the Access screens use. */
export function Toggle({ on, onClick, disabled = false, label }: { on: boolean; onClick: () => void; disabled?: boolean; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={onClick} className={`ax-sw${on ? " on" : ""}`} />;
}

/** Centred popup over a light dim: title bar, body, and an optional footer of buttons. */
export function Modal({ title, onClose, children, footer, width = 520 }: {
  title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; width?: number;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="ax-scrim" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="ax-dlg" style={{ maxWidth: width }} onClick={(e) => e.stopPropagation()}>
        <div className="ax-dlg-head">
          <span className="ax-dlg-title">{title}</span>
          <button type="button" className="ax-dlg-x" onClick={onClose} aria-label="Close">{Icon.x}</button>
        </div>
        <div className="ax-dlg-body">{children}</div>
        {footer && <div className="ax-dlg-foot">{footer}</div>}
      </div>
    </div>
  );
}


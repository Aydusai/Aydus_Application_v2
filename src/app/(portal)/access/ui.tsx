"use client";

// Small shared pieces for the Access screens, in the same Studio style as
// admin-client.tsx (which keeps its own copies private).
import { useEffect } from "react";
import { TONE, type Tone } from "../pill";

const STATUS_TONE: Record<string, Tone> = {
  DONE: "green", ACTIVE: "green", COMPLETE: "green", ONBOARDED: "green",
  PENDING: "blue", RUNNING: "blue", PROVISIONING: "blue", REVOKING: "blue",
  MANUAL: "amber", WAITING: "amber", AWAITING_APPROVAL: "amber", REJECTED: "red", MANUAL_PENDING: "amber", MANUAL_REVOKE_PENDING: "amber",
  PARTIAL: "orange", FAILED: "red", REVOKE_FAILED: "red", ACCESS_LEFT: "red",
  REVOKED: "grey", SKIPPED: "grey", WAIVED: "grey", CANCELLED: "grey", EXITED: "grey",
  PRE_JOINING: "purple", READY: "teal",
};

export const STATUS_LABEL: Record<string, string> = {
  PENDING: "Pending", RUNNING: "Running", DONE: "Done", MANUAL: "Task open", FAILED: "Failed", SKIPPED: "Skipped",
  WAIVED: "Waived", WAITING: "Waiting on tasks", AWAITING_APPROVAL: "Waiting for approval", REJECTED: "Turned down", COMPLETE: "Complete", PARTIAL: "Partly done", CANCELLED: "Cancelled",
  ACTIVE: "Active", PROVISIONING: "Provisioning", MANUAL_PENDING: "Task open", REVOKING: "Revoking", REVOKED: "Revoked",
  MANUAL_REVOKE_PENDING: "Removal task open", REVOKE_FAILED: "Revoke failed",
  PRE_JOINING: "Pre-joining", READY: "Ready to onboard", ONBOARDED: "Onboarded", ACCESS_LEFT: "Exited, access left", EXITED: "Exited",
};

export function StatusPill({ status }: { status: string }) {
  const t = TONE[STATUS_TONE[status] ?? "grey"];
  return (
    <span style={{ display: "inline-flex", alignItems: "center", padding: "3px 10px", borderRadius: 999, fontSize: 12, fontWeight: 600, background: t.bg, color: t.fg, whiteSpace: "nowrap", lineHeight: 1.5 }}>
      {STATUS_LABEL[status] ?? status}
    </span>
  );
}

export function Banner({ kind, children }: { kind: "err" | "ok" | "warn"; children: React.ReactNode }) {
  return (
    <div className={kind === "err" ? "badge badge-err" : kind === "warn" ? "badge badge-warn" : "badge badge-ok"} style={{ display: "block", padding: "10px 14px", borderRadius: 10, fontSize: 13.5, whiteSpace: "normal", lineHeight: 1.5 }}>
      {children}
    </div>
  );
}

export const fieldLabel: React.CSSProperties = { fontSize: 11, letterSpacing: ".14em", textTransform: "uppercase", fontWeight: 600, color: "var(--soft)" };

export function Field({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
      <span style={fieldLabel}>{label}</span>
      {children}
      {hint && <span className="faint" style={{ fontSize: 12.5, lineHeight: 1.5 }}>{hint}</span>}
    </label>
  );
}

export const dangerButton: React.CSSProperties = {
  background: "none", border: "1px solid var(--err-ln)", color: "var(--err)", borderRadius: 999,
  padding: "10px 18px", fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "var(--font-sans)",
};

export const monoArea: React.CSSProperties = { fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", fontSize: 13, minHeight: 110, resize: "vertical" };

/** The on/off switch from admin-client's permission matrix. */
export function Switch({ on, onClick, disabled = false, label }: { on: boolean; onClick: () => void; disabled?: boolean; label: string }) {
  return (
    <button
      type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={onClick}
      style={{
        width: 44, height: 26, flexShrink: 0, borderRadius: 999, border: 0, background: on ? "var(--studio-blue)" : "#D9DCE5",
        position: "relative", cursor: disabled ? "default" : "pointer", transition: "background .15s", opacity: disabled ? 0.6 : 1,
      }}
    >
      <span style={{ position: "absolute", top: 3, left: on ? 21 : 3, width: 20, height: 20, borderRadius: "50%", background: "var(--kb-FFFFFF)", boxShadow: "0 1px 3px rgba(20,22,31,.25)", transition: "left .15s" }} />
    </button>
  );
}

export function Modal({ title, onClose, children, width = 620 }: { title: string; onClose: () => void; children: React.ReactNode; width?: number }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "var(--kb-17150F-a04)", animation: "ui-scrim-in .2s ease", zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()} style={{ animation: "ui-sheet-in .3s var(--ease-out)", background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 16, padding: 24, width: "100%", maxWidth: width, maxHeight: "88vh", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18, gap: 12 }}>
          <h3 style={{ fontSize: 19, margin: 0 }}>{title}</h3>
          <button type="button" onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", cursor: "pointer", fontSize: 15, color: "var(--soft)" }}>✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

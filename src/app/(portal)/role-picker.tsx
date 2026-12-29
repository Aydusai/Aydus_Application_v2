"use client";

import { useEffect, useState } from "react";
import { roleOptionsAction } from "@/app/role-options-action";

const NEW = "__new__";

/**
 * Pick a person's role from the roles in use (Apps and roles decides the apps
 * each role gets). "New role…" lets you type one that doesn't exist yet.
 */
export function RolePicker({ value, onChange, className, ariaLabel = "Role", maxLength = 60 }: {
  value: string;
  onChange: (v: string) => void;
  className?: string;
  ariaLabel?: string;
  maxLength?: number;
}) {
  const [options, setOptions] = useState<string[] | null>(null);
  const [typing, setTyping] = useState(false);

  useEffect(() => {
    let live = true;
    roleOptionsAction().then((o) => { if (live) setOptions(o); }).catch(() => { if (live) setOptions([]); });
    return () => { live = false; };
  }, []);

  const list = options ?? [];
  // Keep a value that isn't in the list (an older free-text role) selectable.
  const shown = value && !list.some((o) => o.toLowerCase() === value.trim().toLowerCase()) ? [value, ...list] : list;
  const selected = shown.find((o) => o.toLowerCase() === value.trim().toLowerCase()) ?? "";

  if (typing) {
    return (
      <span style={{ display: "flex", gap: 6 }}>
        <input className={className} autoFocus value={value} maxLength={maxLength} placeholder="New role, e.g. Video Editor" aria-label={ariaLabel}
          autoComplete="off" style={{ flex: 1, minWidth: 0 }}
          onChange={(e) => onChange(e.target.value.replace(/\s{2,}/g, " ").slice(0, maxLength))}
          onKeyDown={(e) => { if (e.key === "Escape") { setTyping(false); onChange(""); } }} />
        <button type="button" className="pg-btn" onClick={() => { setTyping(false); onChange(""); }}>Cancel</button>
      </span>
    );
  }
  return (
    <select className={className} aria-label={ariaLabel} value={selected}
      onChange={(e) => { if (e.target.value === NEW) { setTyping(true); onChange(""); } else onChange(e.target.value); }}>
      <option value="">{options === null ? "Loading roles…" : "Choose a role"}</option>
      {shown.map((o) => <option key={o} value={o}>{o}</option>)}
      <option value={NEW}>+ New role…</option>
    </select>
  );
}

"use client";

import { useState, useTransition } from "react";
import { setUserGrant } from "@/app/actions";
import { Switch } from "@/app/(portal)/access/ui";

/** Whether this person can manage OTHER people's access (the access.manage permission), shown inline with their own Access panel instead of buried in the general permissions matrix. */
export function AccessPermissionToggle({ userId, initialOn, viaAdmin = false }: { userId: string; initialOn: boolean; viaAdmin?: boolean }) {
  const [on, setOn] = useState(initialOn);
  const [pending, startT] = useTransition();
  const [error, setError] = useState("");

  const toggle = () => {
    if (pending) return;
    const next = !on;
    setOn(next);
    setError("");
    startT(async () => {
      const res = await setUserGrant(userId, "access.manage", next);
      if (!res.ok) {
        setOn(!next);
        setError(res.message || "Couldn't save that change.");
      }
    });
  };

  // Admins always manage tool access; nothing to switch.
  if (viaAdmin) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 14, padding: "6px 0" }}>
        <div>
          <div style={{ fontSize: 15, fontWeight: 600 }}>Access provisioning</div>
          <div className="faint" style={{ fontSize: 12.5, marginTop: 2 }}>Included with Admin access: they can manage tool access and onboard or offboard people.</div>
        </div>
        <Switch on disabled label="Access provisioning (included with Admin)" onClick={() => {}} />
      </div>
    );
  }

  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 14, padding: "6px 0" }}>
      <div>
        <div style={{ fontSize: 15, fontWeight: 600 }}>Access provisioning</div>
        <div className="faint" style={{ fontSize: 12.5, marginTop: 2 }}>Let them set job roles and tool access, and onboard or offboard other people&apos;s tools.</div>
        {error && <div style={{ color: "var(--err)", fontSize: 12.5, marginTop: 4 }}>{error}</div>}
      </div>
      <Switch on={on} disabled={pending} label="Access provisioning" onClick={toggle} />
    </div>
  );
}

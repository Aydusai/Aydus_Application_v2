"use client";

import { useEffect, useState, useTransition } from "react";
import {
  listManagerAssignmentsAction,
  setEmployeeManagersAction,
  type ManagedPersonRow,
} from "@/app/leave-attendance-actions";

export function ManagersClient() {
  const [rows, setRows] = useState<ManagedPersonRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function load() {
    startTransition(async () => {
      const res = await listManagerAssignmentsAction();
      if (res.ok) setRows(res.rows); else setError(res.message);
    });
  }
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps

  function setManagers(userId: string, managerIds: string[]) {
    setError(null);
    startTransition(async () => {
      const res = await setEmployeeManagersAction(userId, managerIds);
      if (!res.ok) setError(res.message); else load();
    });
  }

  return (
    <section aria-labelledby="mgr-h">
      <div className="ops-bar">
        <h2 id="mgr-h" className="fl-h">Who reports to whom</h2>
        <span className="n">{rows?.length ?? 0}</span>
      </div>
      {error && <div className="ops-alert" role="alert">{error}</div>}
      {!rows ? (
        <p className="fl-empty" style={{ margin: 0 }}>Loading…</p>
      ) : (
        <div className="ops-scroll">
          <table className="ops-table auto">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Managers</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td style={{ fontWeight: 500 }}>{p.name}</td>
                  <td className="soft">{p.email}</td>
                  <td>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                      {p.managerIds.map((mid) => (
                        <span key={mid} className="fp-chip" style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 10px", border: "1px solid var(--kl-E4E1DA)", borderRadius: 999, fontSize: 13.5 }}>
                          {rows.find((o) => o.id === mid)?.name ?? "Unknown"}
                          <button type="button" aria-label={`Remove ${rows.find((o) => o.id === mid)?.name ?? "manager"}`} style={{ border: 0, background: "none", cursor: "pointer", padding: 0, fontSize: 15, lineHeight: 1 }} onClick={() => setManagers(p.id, p.managerIds.filter((x) => x !== mid))}>×</button>
                        </span>
                      ))}
                      <select
                        className="fl-input"
                        aria-label={`Add a manager for ${p.name}`}
                        style={{ minWidth: 160, height: 34, fontSize: 14 }}
                        value=""
                        onChange={(e) => e.target.value && setManagers(p.id, [...p.managerIds, e.target.value])}
                      >
                        <option value="">{p.managerIds.length ? "Add another…" : "Add a manager…"}</option>
                        {rows.filter((o) => o.id !== p.id && !p.managerIds.includes(o.id)).map((o) => (
                          <option key={o.id} value={o.id}>{o.name}</option>
                        ))}
                      </select>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

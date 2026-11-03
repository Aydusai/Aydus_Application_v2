"use client";

import { useEffect, useState, useTransition } from "react";
import {
  listManagerAssignmentsAction,
  setEmployeeManagerAction,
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

  function setManager(userId: string, managerId: string) {
    setError(null);
    startTransition(async () => {
      const res = await setEmployeeManagerAction(userId, managerId || null);
      if (!res.ok) setError(res.message); else load();
    });
  }

  return (
    <section aria-labelledby="mgr-h">
      <div className="ops-bar">
        <h2 id="mgr-h" className="fl-h">Employees</h2>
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
                <th>Manager</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td style={{ fontWeight: 500 }}>{p.name}</td>
                  <td className="soft">{p.email}</td>
                  <td>
                    <select
                      className="fl-input"
                      aria-label={`Manager for ${p.name}`}
                      style={{ minWidth: 200, height: 36, fontSize: 14 }}
                      value={p.managerId ?? ""}
                      onChange={(e) => setManager(p.id, e.target.value)}
                    >
                      <option value="">No manager</option>
                      {rows.filter((o) => o.id !== p.id).map((o) => (
                        <option key={o.id} value={o.id}>{o.name}</option>
                      ))}
                    </select>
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

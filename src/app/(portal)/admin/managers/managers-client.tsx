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
    <section className="studio-card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <h2 className="studio-card-title">Employees</h2>
        <span className="studio-count">{rows?.length ?? 0}</span>
      </div>
      {error && <div className="badge badge-err" style={{ width: "fit-content" }}>{error}</div>}
      {!rows ? (
        <p style={{ fontSize: 15, color: "var(--soft)", margin: 0 }}>Loading…</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead>
              <tr style={{ textAlign: "left", color: "var(--soft)" }}>
                <th style={{ padding: "6px 10px" }}>Name</th>
                <th style={{ padding: "6px 10px" }}>Email</th>
                <th style={{ padding: "6px 10px" }}>Manager</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} style={{ borderTop: "1px solid var(--line)" }}>
                  <td style={{ padding: "8px 10px" }}>{p.name}</td>
                  <td style={{ padding: "8px 10px", color: "var(--soft)" }}>{p.email}</td>
                  <td style={{ padding: "8px 10px" }}>
                    <select
                      className="studio-input"
                      style={{ minWidth: 200 }}
                      value={p.managerId ?? ""}
                      onChange={(e) => setManager(p.id, e.target.value)}
                    >
                      <option value="">— No manager —</option>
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

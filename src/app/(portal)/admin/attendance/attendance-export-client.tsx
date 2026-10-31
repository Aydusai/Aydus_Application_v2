"use client";

import { useEffect, useState, useTransition } from "react";
import {
  listExportablePeopleAction,
  exportAttendanceAction,
  type ExportablePerson,
} from "@/app/leave-attendance-actions";

function pad2(n: number) {
  return String(n).padStart(2, "0");
}
function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function monthStartISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-01`;
}

/** Decodes a base64 .xlsx and triggers a browser download — no server-side file streaming needed. */
function downloadBase64(base64: string, fileName: string) {
  const bytes = atob(base64);
  const arr = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) arr[i] = bytes.charCodeAt(i);
  const blob = new Blob([arr], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function AttendanceExportClient() {
  const [people, setPeople] = useState<ExportablePerson[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [startDate, setStartDate] = useState(monthStartISO());
  const [endDate, setEndDate] = useState(todayISO());
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    startTransition(async () => {
      const res = await listExportablePeopleAction();
      if (res.ok) setPeople(res.rows);
      else setError(res.message);
    });
  }, []);

  const allSelected = !!people && selected.size === people.length && people.length > 0;
  function toggleAll() {
    if (!people) return;
    setSelected(allSelected ? new Set() : new Set(people.map((p) => p.id)));
  }
  function toggleOne(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function download() {
    setError(null);
    startTransition(async () => {
      const userIds = selected.size === 0 ? ("ALL" as const) : Array.from(selected);
      const res = await exportAttendanceAction({ userIds, startDate, endDate });
      if (!res.ok) { setError(res.message); return; }
      downloadBase64(res.base64, res.fileName);
    });
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {error && <div className="badge badge-err" style={{ width: "fit-content" }}>{error}</div>}

      <section className="studio-card" style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 560 }}>
        <div style={{ display: "flex", gap: 12 }}>
          <div style={{ flex: 1 }}>
            <label className="studio-label">From</label>
            <input type="date" className="studio-input" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div style={{ flex: 1 }}>
            <label className="studio-label">To</label>
            <input type="date" className="studio-input" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </div>
        </div>

        <div>
          <label className="studio-label">Who (leave all unchecked for everyone)</label>
          {!people ? (
            <p style={{ fontSize: 14, color: "var(--soft)", margin: 0 }}>Loading…</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 280, overflowY: "auto", border: "1px solid var(--line)", borderRadius: 10, padding: 10 }}>
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 600, paddingBottom: 6, borderBottom: "1px solid var(--line)" }}>
                <input type="checkbox" checked={allSelected} onChange={toggleAll} />
                Select all
              </label>
              {people.map((p) => (
                <label key={p.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14 }}>
                  <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggleOne(p.id)} />
                  {p.name} <span style={{ color: "var(--soft)" }}>({p.email})</span>
                </label>
              ))}
            </div>
          )}
        </div>

        <button type="button" className="btn" disabled={pending} onClick={download}>
          {pending ? "Preparing…" : "Download .xlsx"}
        </button>
      </section>
    </div>
  );
}

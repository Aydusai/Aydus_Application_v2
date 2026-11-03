"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import {
  listExportablePeopleAction,
  exportAttendanceAction,
  browseAttendanceAction,
  uploadOfficeAttendanceAction,
  type ExportablePerson,
  type AttendanceBrowseRow,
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
function fmtDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
}
function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true }) + "(IST)";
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

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string; // "data:...;base64,XXXX"
      resolve(result.slice(result.indexOf(",") + 1));
    };
    reader.onerror = () => reject(new Error("Couldn't read that file."));
    reader.readAsDataURL(file);
  });
}

export function AttendanceExportClient() {
  const [people, setPeople] = useState<ExportablePerson[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [startDate, setStartDate] = useState(monthStartISO());
  const [endDate, setEndDate] = useState(todayISO());
  const [error, setError] = useState<string | null>(null);
  const [uploadMsg, setUploadMsg] = useState<string | null>(null);
  const [rows, setRows] = useState<AttendanceBrowseRow[] | null>(null);
  const [pending, startTransition] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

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
  const userIds = () => (selected.size === 0 ? ("ALL" as const) : Array.from(selected));

  function view() {
    setError(null);
    startTransition(async () => {
      const res = await browseAttendanceAction({ userIds: userIds(), startDate, endDate });
      if (!res.ok) { setError(res.message); return; }
      setRows(res.rows);
    });
  }

  function download() {
    setError(null);
    startTransition(async () => {
      const res = await exportAttendanceAction({ userIds: userIds(), startDate, endDate });
      if (!res.ok) { setError(res.message); return; }
      downloadBase64(res.base64, res.fileName);
    });
  }

  function upload(file: File) {
    setError(null); setUploadMsg(null);
    startTransition(async () => {
      try {
        const base64 = await fileToBase64(file);
        const res = await uploadOfficeAttendanceAction(base64);
        if (!res.ok) { setError(res.message); return; }
        const bits = [`${res.inserted} event(s) added`];
        if (res.duplicates > 0) bits.push(`${res.duplicates} already there`);
        if (res.unmatched.length > 0) bits.push(`${res.unmatched.length} name(s)/email(s) didn't match anyone: ${res.unmatched.slice(0, 5).map((u) => u.name || u.email).join(", ")}${res.unmatched.length > 5 ? "…" : ""}`);
        setUploadMsg(bits.join(" — "));
        if (fileRef.current) fileRef.current.value = "";
        if (rows) view(); // refresh the on-screen table if it's open
      } catch (e) {
        setError(e instanceof Error ? e.message : "Upload failed.");
      }
    });
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {error && <div className="badge badge-err" style={{ width: "fit-content" }}>{error}</div>}

      <section className="studio-card" style={{ display: "flex", flexDirection: "column", gap: 10, maxWidth: 560 }}>
        <h2 className="studio-card-title">Upload office attendance</h2>
        <p style={{ fontSize: 13.5, color: "var(--soft)", margin: 0 }}>
          The .xlsx exported from the office badge-access system. It merges straight into the same data as everyone's online clock events — safe to re-upload, repeats are skipped.
        </p>
        {uploadMsg && <div className="badge badge-ok" style={{ width: "fit-content" }}>{uploadMsg}</div>}
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx"
          disabled={pending}
          onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); }}
        />
      </section>

      <section className="studio-card" style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 560 }}>
        <div style={{ display: "flex", gap: 12 }}>
          <div style={{ flex: 1 }}>
            <label className="studio-label">From</label>
            <input type="date" className="studio-input" value={startDate} onChange={(e) => { setStartDate(e.target.value); if (endDate < e.target.value) setEndDate(e.target.value); }} />
          </div>
          <div style={{ flex: 1 }}>
            <label className="studio-label">To</label>
            <input type="date" className="studio-input" value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value < startDate ? startDate : e.target.value)} />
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

        <div style={{ display: "flex", gap: 10 }}>
          <button type="button" className="btn btn-ghost" disabled={pending} onClick={view}>View</button>
          <button type="button" className="btn" disabled={pending} onClick={download}>
            {pending ? "Preparing…" : "Download .xlsx"}
          </button>
        </div>
      </section>

      {rows && (
        <section className="studio-card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <h2 className="studio-card-title">Attendance</h2>
            <span className="studio-count">{rows.length}</span>
          </div>
          {rows.length === 0 ? (
            <p style={{ fontSize: 15, color: "var(--soft)", margin: 0 }}>Nothing in that range.</p>
          ) : (
            <div style={{ overflowX: "auto", maxHeight: 480, overflowY: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
                <thead>
                  <tr style={{ textAlign: "left", color: "var(--soft)" }}>
                    <th style={{ padding: "6px 10px" }}>Name</th>
                    <th style={{ padding: "6px 10px" }}>Date</th>
                    <th style={{ padding: "6px 10px" }}>Time</th>
                    <th style={{ padding: "6px 10px" }}>Source</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} style={{ borderTop: "1px solid var(--line)" }}>
                      <td style={{ padding: "8px 10px" }}>{r.name}</td>
                      <td style={{ padding: "8px 10px" }}>{fmtDay(r.date)}</td>
                      <td style={{ padding: "8px 10px" }}>{fmtTime(r.time)}</td>
                      <td style={{ padding: "8px 10px" }}>{r.source === "ONLINE" ? "Online" : "Office"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

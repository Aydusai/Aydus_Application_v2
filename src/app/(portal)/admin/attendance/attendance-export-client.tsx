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
        setUploadMsg(bits.join(" - "));
        if (fileRef.current) fileRef.current.value = "";
        if (rows) view(); // refresh the on-screen table if it's open
      } catch (e) {
        setError(e instanceof Error ? e.message : "Upload failed.");
      }
    });
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
      {error && <div className="ops-alert" role="alert" style={{ margin: 0 }}>{error}</div>}

      <div className="fl-grid2" style={{ alignItems: "start" }}>
        <section aria-labelledby="exp-h" style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
          <h2 id="exp-h" className="fl-h" style={{ margin: 0 }}>Export</h2>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <label style={{ flex: "1 1 140px", minWidth: 0 }}>
              <span className="ops-label">From</span>
              <input type="date" className="fl-input" value={startDate} onChange={(e) => { setStartDate(e.target.value); if (endDate < e.target.value) setEndDate(e.target.value); }} />
            </label>
            <label style={{ flex: "1 1 140px", minWidth: 0 }}>
              <span className="ops-label">To</span>
              <input type="date" className="fl-input" value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value < startDate ? startDate : e.target.value)} />
            </label>
          </div>

          <div>
            <span className="ops-label">Who <span className="opt">(leave all unchecked for everyone)</span></span>
            {!people ? (
              <p className="fl-muted" style={{ fontSize: 14, margin: 0 }}>Loading…</p>
            ) : (
              <div className="ops-check-list">
                <label className="all">
                  <input type="checkbox" checked={allSelected} onChange={toggleAll} />
                  Select all
                </label>
                {people.map((p) => (
                  <label key={p.id}>
                    <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggleOne(p.id)} />
                    <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {p.name} <span className="fl-muted">({p.email})</span>
                    </span>
                  </label>
                ))}
              </div>
            )}
          </div>

          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="fl-btn ghost" disabled={pending} onClick={view}>View</button>
            <button type="button" className="fl-btn" disabled={pending} onClick={download}>
              {pending ? "Preparing…" : "Download .xlsx"}
            </button>
          </div>
        </section>

        <section aria-labelledby="up-h" style={{ display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }}>
          <h2 id="up-h" className="fl-h" style={{ margin: 0 }}>Upload office attendance</h2>
          <p className="ops-note" style={{ margin: 0 }}>
            The .xlsx exported from the office badge-access system. It merges straight into the same data as everyone&apos;s online clock events. Safe to re-upload: repeats are skipped.
          </p>
          {uploadMsg && <div className="ops-alert ok" role="status" style={{ margin: 0 }}>{uploadMsg}</div>}
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx"
            aria-label="Office attendance file"
            className="ops-file"
            disabled={pending}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); }}
          />
        </section>
      </div>

      {rows && (
        <section aria-labelledby="att-h">
          <div className="ops-sec-head">
            <h2 id="att-h" className="fl-h">Attendance</h2>
            <span className="n">{rows.length}</span>
          </div>
          {rows.length === 0 ? (
            <p className="fl-empty" style={{ margin: 0 }}>Nothing in that range.</p>
          ) : (
            <div className="ops-scroll" style={{ maxHeight: 480, overflowY: "auto" }}>
              <table className="ops-table auto">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Date</th>
                    <th>Time</th>
                    <th>Source</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td style={{ fontWeight: 500 }}>{r.name}</td>
                      <td>{fmtDay(r.date)}</td>
                      <td>{fmtTime(r.time)}</td>
                      <td>{r.source === "ONLINE" ? "Online" : "Office"}</td>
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

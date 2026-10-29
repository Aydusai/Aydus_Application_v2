"use client";

import { useEffect, useState, useTransition } from "react";
import {
  myAttendanceAction,
  clockInAction,
  clockOutAction,
  setTodayDayTypeAction,
  type AttendanceRow,
} from "@/app/leave-attendance-actions";
import { DAY_TYPE_LABEL, DAY_TYPES, type DayType } from "@/lib/attendance-leave";

function pad2(n: number) {
  return String(n).padStart(2, "0");
}
function monthStartISO(d = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-01`;
}
function fmtTime(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true });
}
function fmtDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
}

export function AttendanceClient() {
  const [rows, setRows] = useState<AttendanceRow[] | null>(null);
  const [todayRow, setTodayRow] = useState<AttendanceRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function load() {
    startTransition(async () => {
      const res = await myAttendanceAction(monthStartISO());
      if (res.ok) { setRows(res.rows); setTodayRow(res.todayRow); setError(null); }
      else setError(res.message);
    });
  }
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps

  function clockIn() {
    startTransition(async () => {
      const res = await clockInAction();
      if (!res.ok) setError(res.message); else load();
    });
  }
  function clockOut() {
    startTransition(async () => {
      const res = await clockOutAction();
      if (!res.ok) setError(res.message); else load();
    });
  }
  function setDayType(dayType: DayType) {
    startTransition(async () => {
      const res = await setTodayDayTypeAction(dayType);
      if (!res.ok) setError(res.message); else load();
    });
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {error && <div className="badge badge-err" style={{ width: "fit-content" }}>{error}</div>}

      <section className="studio-card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <h2 className="studio-card-title">Today</h2>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
          <button type="button" className="btn" disabled={pending || !!todayRow?.clockIn} onClick={clockIn}>
            Clock in
          </button>
          <button type="button" className="btn btn-ghost" disabled={pending || !todayRow?.clockIn || !!todayRow?.clockOut} onClick={clockOut}>
            Clock out
          </button>
          <span style={{ fontSize: 14, color: "var(--soft)" }}>
            In: <strong>{fmtTime(todayRow?.clockIn ?? null)}</strong> · Out: <strong>{fmtTime(todayRow?.clockOut ?? null)}</strong>
          </span>
        </div>
        <div>
          <label className="studio-label">Day type</label>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {DAY_TYPES.map((dt) => (
              <button
                key={dt}
                type="button"
                className={`badge ${todayRow?.dayType === dt ? "badge-ok" : ""}`}
                style={{ cursor: "pointer", border: "1px solid var(--line)" }}
                disabled={pending}
                onClick={() => setDayType(dt)}
              >
                {DAY_TYPE_LABEL[dt]}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="studio-card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <h2 className="studio-card-title">This month</h2>
          <span className="studio-count">{rows?.length ?? 0}</span>
        </div>
        {!rows ? (
          <p style={{ fontSize: 15, color: "var(--soft)", margin: 0 }}>Loading…</p>
        ) : rows.length === 0 ? (
          <p style={{ fontSize: 15, color: "var(--soft)", margin: 0 }}>Nothing recorded yet this month.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
              <thead>
                <tr style={{ textAlign: "left", color: "var(--soft)" }}>
                  <th style={{ padding: "6px 10px" }}>Date</th>
                  <th style={{ padding: "6px 10px" }}>Clock in</th>
                  <th style={{ padding: "6px 10px" }}>Clock out</th>
                  <th style={{ padding: "6px 10px" }}>Type</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} style={{ borderTop: "1px solid var(--line)" }}>
                    <td style={{ padding: "8px 10px" }}>{fmtDay(r.date)}</td>
                    <td style={{ padding: "8px 10px" }}>{fmtTime(r.clockIn)}</td>
                    <td style={{ padding: "8px 10px" }}>{fmtTime(r.clockOut)}</td>
                    <td style={{ padding: "8px 10px" }}>{DAY_TYPE_LABEL[r.dayType]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

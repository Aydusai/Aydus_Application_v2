"use client";

import { useEffect, useState, useTransition } from "react";
import {
  myAttendanceAction,
  clockInAction,
  clockOutAction,
  type AttendanceEventRow,
} from "@/app/leave-attendance-actions";

function pad2(n: number) {
  return String(n).padStart(2, "0");
}
function monthStartISO(d = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-01`;
}
function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true }) + "(IST)";
}
function fmtDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
}

export function AttendanceClient() {
  const [rows, setRows] = useState<AttendanceEventRow[] | null>(null);
  // Starts unknown (not "true") so the buttons never flash visible for an
  // in-office employee before the real check comes back.
  const [canClockIn, setCanClockIn] = useState<boolean | null>(null);
  const [blockedReason, setBlockedReason] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function load() {
    startTransition(async () => {
      const res = await myAttendanceAction(monthStartISO());
      if (res.ok) { setRows(res.rows); setCanClockIn(res.canClockIn); setBlockedReason(res.blockedReason); setError(null); }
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

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {error && <div className="badge badge-err" style={{ width: "fit-content" }}>{error}</div>}

      {canClockIn !== null && (
        <section className="studio-card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <h2 className="studio-card-title">Today</h2>
          {canClockIn ? (
            <>
              <p style={{ fontSize: 14, color: "var(--soft)", margin: 0 }}>
                Each tap records one timestamped event — same as a badge swipe.
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
                <button type="button" className="btn" disabled={pending} onClick={clockIn}>Clock in</button>
                <button type="button" className="btn btn-ghost" disabled={pending} onClick={clockOut}>Clock out</button>
              </div>
            </>
          ) : (
            // In-office with no approved WFH today: no clock-in/out at all,
            // not even disabled buttons — they badge in at the office.
            <div className="badge badge-warn" style={{ width: "fit-content" }}>{blockedReason}</div>
          )}
        </section>
      )}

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
                  <th style={{ padding: "6px 10px" }}>Time</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} style={{ borderTop: "1px solid var(--line)" }}>
                    <td style={{ padding: "8px 10px" }}>{fmtDay(r.date)}</td>
                    <td style={{ padding: "8px 10px" }}>{fmtTime(r.time)}</td>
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

"use client";

import { useEffect, useState, useTransition } from "react";
import { listHolidaysAction, addHolidayAction, removeHolidayAction, type HolidayRow } from "@/app/leave-attendance-actions";

function fmtDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

export function HolidaysClient() {
  const [rows, setRows] = useState<HolidayRow[] | null>(null);
  const [date, setDate] = useState("");
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function load() {
    startTransition(async () => {
      const res = await listHolidaysAction();
      if (res.ok) setRows(res.rows); else setError(res.message);
    });
  }
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps

  function add() {
    setError(null);
    startTransition(async () => {
      const res = await addHolidayAction(date, label);
      if (!res.ok) { setError(res.message); return; }
      setDate(""); setLabel(""); load();
    });
  }
  function remove(id: string) {
    startTransition(async () => {
      const res = await removeHolidayAction(id);
      if (!res.ok) setError(res.message); else load();
    });
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {error && <div className="badge badge-err" style={{ width: "fit-content" }}>{error}</div>}

      <section className="studio-card" style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 480 }}>
        <h2 className="studio-card-title">Add a holiday</h2>
        <div style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
          <div>
            <label className="studio-label">Date</label>
            <input type="date" className="studio-input" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div style={{ flex: 1, minWidth: 160 }}>
            <label className="studio-label">Name</label>
            <input className="studio-input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Diwali" />
          </div>
          <button type="button" className="btn" disabled={pending} onClick={add}>Add</button>
        </div>
      </section>

      <section className="studio-card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <h2 className="studio-card-title">Calendar</h2>
          <span className="studio-count">{rows?.length ?? 0}</span>
        </div>
        {!rows ? (
          <p style={{ fontSize: 15, color: "var(--soft)", margin: 0 }}>Loading…</p>
        ) : rows.length === 0 ? (
          <p style={{ fontSize: 15, color: "var(--soft)", margin: 0 }}>No holidays added yet.</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {rows.map((r) => (
              <div key={r.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", borderRadius: 10, background: "var(--studio-ground)" }}>
                <strong>{r.label}</strong>
                <span style={{ color: "var(--soft)" }}>{fmtDay(r.date)}</span>
                <button type="button" className="btn btn-ghost" style={{ marginLeft: "auto", padding: "4px 12px" }} onClick={() => remove(r.id)}>Remove</button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

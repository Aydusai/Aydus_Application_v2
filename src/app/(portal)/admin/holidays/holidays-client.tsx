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
    <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
      {error && <div className="ops-alert" role="alert" style={{ margin: 0 }}>{error}</div>}

      <section aria-labelledby="hol-add-h" style={{ maxWidth: 560 }}>
        <h2 id="hol-add-h" className="fl-h" style={{ marginBottom: 10 }}>Add a holiday</h2>
        <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
          <label style={{ flex: "0 1 180px", minWidth: 150 }}>
            <span className="ops-label">Date</span>
            <input type="date" className="fl-input" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label style={{ flex: "1 1 180px", minWidth: 0 }}>
            <span className="ops-label">Name</span>
            <input className="fl-input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Diwali" />
          </label>
          <button type="button" className="fl-btn" style={{ height: 40 }} disabled={pending} onClick={add}>Add</button>
        </div>
      </section>

      <section aria-labelledby="hol-h">
        <div className="ops-sec-head">
          <h2 id="hol-h" className="fl-h">Calendar</h2>
          <span className="n">{rows?.length ?? 0}</span>
        </div>
        {!rows ? (
          <p className="fl-empty" style={{ margin: 0 }}>Loading…</p>
        ) : rows.length === 0 ? (
          <p className="fl-empty" style={{ margin: 0 }}>No holidays added yet.</p>
        ) : (
          <div className="fl-list">
            {rows.map((r) => (
              <div key={r.id} className="fl-row">
                <span className="fl-grow">
                  <span className="fl-name">{r.label}</span>
                  <span className="fl-meta">{fmtDay(r.date)}</span>
                </span>
                <button type="button" className="ops-small-btn" onClick={() => remove(r.id)}>Remove</button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

"use client";

import { useEffect, useState, useTransition } from "react";
import {
  listLeaveBalancesAction,
  adjustLeaveBalanceAction,
  listLeaveAdjustmentsAction,
  type LeaveBalanceRow,
  type LeaveAdjustmentRow,
} from "@/app/leave-attendance-actions";

const TYPE_LABEL = { EL: "Earned Leave", SL: "Sick Leave" } as const;

function fmtWhen(iso: string): string {
  return new Date(iso).toLocaleString("en-US", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
}

/** "4.5 left" with the accrued / used split underneath. */
function Cell({ left, accrued, used }: { left: number; accrued: number; used: number }) {
  return (
    <div style={{ lineHeight: 1.35 }}>
      <span style={{ fontSize: 15, fontWeight: 600 }}>{left}</span> <span style={{ color: "#8A867F", fontSize: 12.5 }}>left</span>
      <div style={{ color: "#8A867F", fontSize: 12.5 }}>{accrued} accrued · {used} used</div>
    </div>
  );
}

export function LeaveBalancesClient() {
  const [rows, setRows] = useState<LeaveBalanceRow[] | null>(null);
  const [skipped, setSkipped] = useState(0);
  const [history, setHistory] = useState<LeaveAdjustmentRow[]>([]);
  const [target, setTarget] = useState<LeaveBalanceRow | null>(null);
  const [type, setType] = useState<"EL" | "SL">("EL");
  const [days, setDays] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [pending, startTransition] = useTransition();

  function load() {
    startTransition(async () => {
      const [a, b] = await Promise.all([listLeaveBalancesAction(), listLeaveAdjustmentsAction()]);
      if (a.ok) { setRows(a.rows); setSkipped(a.skipped); } else setError(a.message);
      if (b.ok) setHistory(b.rows);
    });
  }
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps

  function open(r: LeaveBalanceRow) {
    setTarget(r); setType("EL"); setDays(""); setReason(""); setError(null); setOk(null);
  }

  function save() {
    if (!target) return;
    setError(null); setOk(null);
    startTransition(async () => {
      const res = await adjustLeaveBalanceAction({ userId: target.id, type, days: Number(days), reason });
      if (!res.ok) { setError(res.message); return; }
      setOk(res.message ?? "Saved.");
      setTarget(null);
      load();
    });
  }

  const shown = (rows ?? []).filter((r) => !q.trim() || `${r.name} ${r.email}`.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
      {error && <div className="ops-alert" role="alert" style={{ margin: 0 }}>{error}</div>}
      {ok && <div className="ops-alert ok" role="status" style={{ margin: 0 }}>{ok}</div>}

      {target && (
        <section aria-labelledby="adj-h" className="fl-box" style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 520 }}>
          <div>
            <h2 id="adj-h" style={{ margin: 0, fontSize: 16, fontWeight: 600, letterSpacing: 0 }}>Adjust {target.name}</h2>
            <p className="ops-note" style={{ marginTop: 4 }}>
              Earned {target.summary.el.available} left · Sick {target.summary.sl.available} left. Use a negative number to take days off. Menstrual Leave can&apos;t be adjusted - it resets to 1 each month.
            </p>
          </div>
          <div>
            <span className="ops-label">Leave type</span>
            <div role="group" aria-label="Leave type" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {(["EL", "SL"] as const).map((t) => (
                <button key={t} type="button" aria-pressed={type === t} className={`fl-chip${type === t ? " on" : ""}`} onClick={() => setType(t)}>
                  {TYPE_LABEL[t]}
                </button>
              ))}
            </div>
          </div>
          <label>
            <span className="ops-label">Days to add <span className="opt">(negative to remove)</span></span>
            <input type="number" step="0.5" className="fl-input" value={days} onChange={(e) => setDays(e.target.value)} placeholder="e.g. 2" />
          </label>
          <label>
            <span className="ops-label">Reason</span>
            <textarea className="fl-input" rows={2} style={{ minHeight: 64 }} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Shown to the employee and kept in the record" />
          </label>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <button type="button" className="fl-btn ghost" disabled={pending} onClick={() => setTarget(null)}>Cancel</button>
            <button type="button" className="fl-btn" disabled={pending} onClick={save}>Save</button>
          </div>
        </section>
      )}

      <section aria-labelledby="lb-h">
        <div className="ops-bar">
          <h2 id="lb-h" className="fl-h">Employees</h2>
          <span className="n">{rows?.length ?? 0}</span>
          <label className="ops-search">
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input type="search" className="fl-input" placeholder="Search people" aria-label="Search people" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
        </div>
        {skipped > 0 && (
          <p className="ops-note" style={{ margin: "0 0 8px" }}>{skipped} interns/freelancers aren&apos;t listed - leave accounts are for full-time employees only.</p>
        )}
        {!rows ? (
          <p className="fl-empty" style={{ margin: 0 }}>Loading…</p>
        ) : shown.length === 0 ? (
          <p className="fl-empty" style={{ margin: 0 }}>No one to show.</p>
        ) : (
          <div className="ops-scroll">
            <table className="ops-table auto" style={{ minWidth: 720 }}>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Earned</th>
                  <th>Sick</th>
                  <th>Menstrual</th>
                  <th>Unpaid (LOP)</th>
                  <th><span className="sr-only">Adjust</span></th>
                </tr>
              </thead>
              <tbody className="top">
                {shown.map((r) => (
                  <tr key={r.id} className="top">
                    <td>
                      <div style={{ fontWeight: 500 }}>{r.name}</div>
                      <div className="soft" style={{ fontSize: 12.5 }}>{r.email}</div>
                    </td>
                    <td><Cell left={r.summary.el.available} accrued={r.summary.el.accrued} used={r.summary.el.used} /></td>
                    <td><Cell left={r.summary.sl.available} accrued={r.summary.sl.accrued} used={r.summary.sl.used} /></td>
                    <td>
                      {r.summary.mlEligible
                        ? <Cell left={r.summary.ml.available} accrued={r.summary.ml.accrued} used={r.summary.ml.used} />
                        : <span className="soft">-</span>}
                    </td>
                    <td>{r.summary.lopYear}</td>
                    <td className="r">
                      <button type="button" className="ops-small-btn" onClick={() => open(r)}>Adjust</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="hist-h">
        <div className="ops-sec-head">
          <h2 id="hist-h" className="fl-h">Recent adjustments</h2>
        </div>
        {history.length === 0 ? (
          <p className="fl-empty" style={{ margin: 0 }}>None yet.</p>
        ) : (
          <div className="fl-list">
            {history.map((h) => (
              <div key={h.id} className="fl-row" style={{ flexWrap: "wrap", alignItems: "baseline", gap: "4px 10px" }}>
                <span style={{ fontWeight: 500 }}>{h.person}</span>
                <span>{h.days > 0 ? "+" : ""}{h.days} {TYPE_LABEL[h.type]}</span>
                <span className="fl-muted" style={{ minWidth: 0, overflowWrap: "anywhere" }}>&ldquo;{h.reason}&rdquo;</span>
                <span className="fl-muted" style={{ marginLeft: "auto", fontSize: 12.5 }}>{h.by} · {fmtWhen(h.at)}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

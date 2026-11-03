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
      <strong style={{ fontSize: 16 }}>{left}</strong> <span style={{ color: "var(--soft)", fontSize: 12.5 }}>left</span>
      <div style={{ color: "var(--soft)", fontSize: 12 }}>{accrued} accrued · {used} used</div>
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
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {error && <div className="badge badge-err" style={{ width: "fit-content" }}>{error}</div>}
      {ok && <div className="badge badge-ok" style={{ width: "fit-content" }}>{ok}</div>}

      {target && (
        <section className="studio-card" style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 520 }}>
          <h2 className="studio-card-title">Adjust {target.name}</h2>
          <p style={{ fontSize: 13.5, color: "var(--soft)", margin: 0 }}>
            Earned {target.summary.el.available} left · Sick {target.summary.sl.available} left. Use a negative number to take days off. Menstrual Leave can't be adjusted — it resets to 1 each month.
          </p>
          <div>
            <label className="studio-label">Leave type</label>
            <div style={{ display: "flex", gap: 8 }}>
              {(["EL", "SL"] as const).map((t) => (
                <button key={t} type="button" className={`badge ${type === t ? "badge-ok" : ""}`} style={{ cursor: "pointer", border: "1px solid var(--line)" }} onClick={() => setType(t)}>
                  {TYPE_LABEL[t]}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="studio-label">Days to add (negative to remove)</label>
            <input type="number" step="0.5" className="studio-input" value={days} onChange={(e) => setDays(e.target.value)} placeholder="e.g. 2" />
          </div>
          <div>
            <label className="studio-label">Reason</label>
            <textarea className="studio-input" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Shown to the employee and kept in the record" style={{ resize: "vertical" }} />
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="btn" disabled={pending} onClick={save}>Save</button>
            <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => setTarget(null)}>Cancel</button>
          </div>
        </section>
      )}

      <section className="studio-card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <h2 className="studio-card-title">Employees</h2>
          <span className="studio-count">{rows?.length ?? 0}</span>
          <input className="studio-input" style={{ marginLeft: "auto", maxWidth: 240 }} placeholder="Search people" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {skipped > 0 && (
          <p style={{ fontSize: 13, color: "var(--soft)", margin: 0 }}>{skipped} interns/freelancers aren't listed — leave accounts are for full-time employees only.</p>
        )}
        {!rows ? (
          <p style={{ fontSize: 15, color: "var(--soft)", margin: 0 }}>Loading…</p>
        ) : shown.length === 0 ? (
          <p style={{ fontSize: 15, color: "var(--soft)", margin: 0 }}>No one to show.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
              <thead>
                <tr style={{ textAlign: "left", color: "var(--soft)" }}>
                  <th style={{ padding: "6px 10px" }}>Name</th>
                  <th style={{ padding: "6px 10px" }}>Earned</th>
                  <th style={{ padding: "6px 10px" }}>Sick</th>
                  <th style={{ padding: "6px 10px" }}>Menstrual</th>
                  <th style={{ padding: "6px 10px" }}>Unpaid (LOP)</th>
                  <th style={{ padding: "6px 10px" }}><span className="sr-only">Adjust</span></th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id} style={{ borderTop: "1px solid var(--line)", verticalAlign: "top" }}>
                    <td style={{ padding: "8px 10px" }}>
                      <strong>{r.name}</strong>
                      <div style={{ color: "var(--soft)", fontSize: 12 }}>{r.email}</div>
                    </td>
                    <td style={{ padding: "8px 10px" }}><Cell left={r.summary.el.available} accrued={r.summary.el.accrued} used={r.summary.el.used} /></td>
                    <td style={{ padding: "8px 10px" }}><Cell left={r.summary.sl.available} accrued={r.summary.sl.accrued} used={r.summary.sl.used} /></td>
                    <td style={{ padding: "8px 10px" }}>
                      {r.summary.mlEligible
                        ? <Cell left={r.summary.ml.available} accrued={r.summary.ml.accrued} used={r.summary.ml.used} />
                        : <span style={{ color: "var(--soft)" }}>—</span>}
                    </td>
                    <td style={{ padding: "8px 10px" }}>{r.summary.lopYear}</td>
                    <td style={{ padding: "8px 10px", textAlign: "right" }}>
                      <button type="button" className="btn btn-ghost" style={{ padding: "4px 12px" }} onClick={() => open(r)}>Adjust</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="studio-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <h2 className="studio-card-title">Recent adjustments</h2>
        {history.length === 0 ? (
          <p style={{ fontSize: 15, color: "var(--soft)", margin: 0 }}>None yet.</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {history.map((h) => (
              <div key={h.id} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "baseline", padding: "8px 12px", borderRadius: 10, background: "var(--studio-ground)", fontSize: 14 }}>
                <strong>{h.person}</strong>
                <span>{h.days > 0 ? "+" : ""}{h.days} {TYPE_LABEL[h.type]}</span>
                <span style={{ color: "var(--soft)" }}>“{h.reason}”</span>
                <span style={{ marginLeft: "auto", color: "var(--soft)", fontSize: 12.5 }}>{h.by} · {fmtWhen(h.at)}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

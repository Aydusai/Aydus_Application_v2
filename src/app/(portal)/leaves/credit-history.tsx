"use client";

import type { CreditHistoryRow } from "@/app/leave-attendance-actions";
import { fmtInstantDay } from "./leave-format";

const signed = (n: number) => (n === 0 ? "–" : `${n > 0 ? "+" : "−"}${Math.abs(n)}`);

/** How the balance got where it is: each credit, admin change and leave taken, newest first, with the balance after each. */
export function CreditHistoryTable({ rows, error }: { rows: CreditHistoryRow[] | null; error?: string | null }) {
  if (error) return <div className="fp-error" role="alert">{error}</div>;
  if (!rows) return <p className="fl-empty" style={{ margin: 0 }}>Loading…</p>;
  if (rows.length === 0) return <p className="fl-empty" style={{ margin: 0 }}>No leave account yet.</p>;
  return (
    <div className="fp-card fp-table-box">
      <table className="fp-table">
        <thead>
          <tr>
            <th>Date</th>
            <th>What</th>
            <th style={{ textAlign: "right" }}>Earned</th>
            <th style={{ textAlign: "right" }}>Sick</th>
            <th style={{ textAlign: "right" }}>Balance after</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${r.at}-${i}`}>
              <td className="num" style={{ whiteSpace: "nowrap" }}>{fmtInstantDay(r.at)}</td>
              <td>
                <div style={{ fontWeight: 500 }}>{r.title}</div>
                {r.detail && <div className="fp-row-meta">{r.detail}</div>}
              </td>
              <td className="num" style={{ textAlign: "right" }}>{signed(r.el)}</td>
              <td className="num" style={{ textAlign: "right" }}>{signed(r.sl)}</td>
              <td className="num" style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                <span className="fl-muted">Earned </span>{r.elAfter}<span className="fl-muted"> · Sick </span>{r.slAfter}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

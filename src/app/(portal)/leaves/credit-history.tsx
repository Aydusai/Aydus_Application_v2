"use client";

import type { CreditHistoryRow } from "@/app/leave-attendance-actions";
import { fmtInstantDay } from "./leave-format";

const signed = (n: number) => (n === 0 ? "-" : `${n > 0 ? "+" : "-"}${Math.abs(n)}`);

/** How the balance got where it is: each credit, admin change and leave taken, newest first, with the balance after each. */
export function CreditHistoryTable({ rows, error }: { rows: CreditHistoryRow[] | null; error?: string | null }) {
  if (error) return <p className="pg-empty rda-err-text" role="alert">{error}</p>;
  if (!rows) return <p className="pg-empty">Loading…</p>;
  if (rows.length === 0) return <p className="pg-empty">No leave account yet.</p>;
  return (
    <div className="sb-scroll">
      <table className="sb-t rda-ch-t">
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">What</th>
            <th scope="col" className="num">Earned</th>
            <th scope="col" className="num">Sick</th>
            <th scope="col" className="num">Balance after</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${r.at}-${i}`}>
              <td style={{ whiteSpace: "nowrap" }}>{fmtInstantDay(r.at)}</td>
              <td>
                <div style={{ fontWeight: 500 }}>{r.title}</div>
                {r.detail && <div className="rda-row-sub">{r.detail}</div>}
              </td>
              <td className="num">{signed(r.el)}</td>
              <td className="num">{signed(r.sl)}</td>
              <td className="num">
                <span className="soft">Earned </span>{r.elAfter}<span className="soft"> · Sick </span>{r.slAfter}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

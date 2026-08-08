"use client";

import { useState } from "react";
import { StatusBadge, DeleteRecordButton } from "../timeoff-client";
import { MultiPicker } from "../../sheets/goals-client";
import type { LeaveStatus } from "@/lib/core";

export type RecordRow = {
  id: string;
  userId: string;
  name: string;
  reason: string | null;
  dates: string;
  paidDays: number;
  unpaidDays: number;
  workingDays: number;
  status: string;
};

/**
 * The record of leave taken, filterable by person.
 *
 * Filtering happens here rather than on the server: the page already has every
 * row, so narrowing it is instant and doesn't cost a round trip per tick.
 */
export function LeaveRecordsTable({
  rows,
  people,
  canDecide,
}: {
  rows: RecordRow[];
  people: { id: string; label: string }[];
  canDecide: boolean;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const shown = selected.length === 0 ? rows : rows.filter((r) => selected.includes(r.userId));

  return (
    <div>
      {/* The filter sits with the heading rather than above the table — it acts
          on the whole page, so it belongs in the page's own header line. */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap", marginBottom: 26 }}>
        <h1 style={{ fontSize: "clamp(30px,5vw,42px)", margin: 0 }}>Leave records.</h1>

        {rows.length > 0 && (
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {selected.length > 0 && (
              <button
                type="button"
                onClick={() => setSelected([])}
                style={{ background: "none", border: "none", cursor: "pointer", color: "var(--soft)", fontFamily: "var(--font-sans)", fontSize: 12.5, padding: 0, whiteSpace: "nowrap" }}
              >
                Clear filter
              </button>
            )}
            <div style={{ width: 260, maxWidth: "60vw" }}>
              <MultiPicker
                options={people}
                selected={selected}
                onChange={setSelected}
                empty="Nobody has taken leave yet."
                placeholder="All employees"
              />
            </div>
          </div>
        )}
      </div>

      {shown.length === 0 ? (
        <p className="muted serif" style={{ fontSize: 16 }}>
          {rows.length === 0 ? "No leave records yet." : "No leave for the people selected."}
        </p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 820 }}>
            <thead>
              <tr style={{ fontSize: 11, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--soft)" }}>
                <Th>Employee</Th><Th>Dates</Th><Th>Paid leaves</Th><Th>Unpaid leaves</Th><Th>Days</Th><Th>Status</Th>{canDecide && <Th />}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} style={{ borderTop: "1px solid var(--line)" }}>
                  <td style={td}>
                    <div style={{ fontSize: 14, fontWeight: 500 }}>{r.name}</div>
                    {r.reason && <div className="faint" style={{ fontSize: 12 }}>{r.reason}</div>}
                  </td>
                  <td style={td}>{r.dates}</td>
                  {/* The split as it stood when the request was made. */}
                  <td style={td}>{r.paidDays}</td>
                  <td style={td}>
                    {r.unpaidDays > 0 ? r.unpaidDays : <span className="faint">—</span>}
                  </td>
                  <td style={td}>{r.workingDays}</td>
                  <td style={td}><StatusBadge status={r.status as LeaveStatus} /></td>
                  {canDecide && (
                    <td style={{ ...td, textAlign: "right" }}>
                      <DeleteRecordButton id={r.id} label={r.name} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Th({ children }: { children?: React.ReactNode }) {
  return <th style={{ textAlign: "left", padding: "0 12px 12px 0", fontWeight: 600 }}>{children}</th>;
}
const td: React.CSSProperties = { padding: "13px 12px 13px 0", fontSize: 14, verticalAlign: "top" };

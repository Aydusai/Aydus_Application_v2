"use client";

import { useEffect, useRef, useState } from "react";
import { StatusBadge, DeleteRecordButton } from "../timeoff-client";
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

export type Person = {
  id: string;
  label: string;
  /** "02-03-2026 – 01-03-2027", or null when no join date is recorded. */
  cycle: string | null;
  entitlement: number;
  remaining: number;
  accrued: number;
};

/**
 * The record of leave taken, narrowed to one person at a time.
 *
 * Filtering happens here rather than on the server: the page already has every
 * row and every balance, so picking a name is instant.
 */
export function LeaveRecordsTable({
  rows,
  people,
  canDecide,
}: {
  rows: RecordRow[];
  people: Person[];
  canDecide: boolean;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = people.find((p) => p.id === selectedId) ?? null;
  const shown = selected ? rows.filter((r) => r.userId === selected.id) : rows;

  return (
    <div>
      {/* The filter sits with the heading rather than above the table — it acts
          on the whole page, so it belongs in the page's own header line. */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap", marginBottom: 26 }}>
        <div>
          <h1 style={{ fontSize: "clamp(30px,5vw,42px)", margin: "0 0 6px" }}>Leave records.</h1>
          <p className="serif muted" style={{ fontSize: 17, margin: 0 }}>
            Select specific employee for more details
          </p>
        </div>
        <PersonFilter people={people} selected={selected} onChange={setSelectedId} />
      </div>

      {selected && <BalanceSummary person={selected} />}

      {shown.length === 0 ? (
        <p className="muted serif" style={{ fontSize: 16 }}>
          {selected ? `No leave records for ${selected.label}.` : "No leave records yet."}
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

/** Where the selected person stands, above their history. */
function BalanceSummary({ person }: { person: Person }) {
  return (
    <div className="card" style={{ padding: "16px 20px", marginBottom: 22, display: "flex", gap: 28, flexWrap: "wrap" }}>
      <Stat label="Leave cycle" value={person.cycle ?? "No join date recorded"} />
      <Stat
        label={`Paid day(s) left this cycle out of ${person.entitlement}`}
        value={`${person.remaining} days`}
      />
      <Stat label="Paid day(s) accrued till date" value={`${person.accrued} days`} />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="faint" style={{ fontSize: 10.5, letterSpacing: ".12em", textTransform: "uppercase", fontWeight: 700, marginBottom: 4 }}>
        {label}
      </div>
      <div className="serif" style={{ fontSize: 16 }}>{value}</div>
    </div>
  );
}

/**
 * One name at a time, with a search box — the point is to look at a single
 * person's record, and several at once would just be the unfiltered table.
 */
function PersonFilter({
  people,
  selected,
  onChange,
}: {
  people: Person[];
  selected: Person | null;
  onChange: (id: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  // Reset the search each time it opens — a stale query would hide people.
  useEffect(() => { if (!open) setQuery(""); }, [open]);

  if (people.length === 0) return null;

  const q = query.trim().toLowerCase();
  const shown = q ? people.filter((p) => p.label.toLowerCase().includes(q)) : people;
  const pick = (id: string | null) => { onChange(id); setOpen(false); };

  return (
    <div ref={wrapRef} style={{ position: "relative", width: 260, maxWidth: "60vw" }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        style={{
          width: "100%", fontFamily: "var(--font-sans)", fontSize: 14, textAlign: "left", cursor: "pointer",
          color: selected ? "var(--ink)" : "var(--faint)",
          background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 8,
          padding: "10px 12px", outline: "none",
          display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center",
        }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {selected ? selected.label : "All employees"}
        </span>
        <span style={{ color: "var(--soft)", fontSize: 11 }}>{open ? "▲" : "▼"}</span>
      </button>

      {open && (
        <div
          style={{
            position: "absolute", zIndex: 40, top: "calc(100% + 6px)", left: 0, right: 0,
            background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 10,
            boxShadow: "0 18px 44px rgba(23,21,15,.12)", padding: 6,
          }}
        >
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search names…"
            style={{
              width: "100%", fontFamily: "var(--font-sans)", fontSize: 13.5, color: "var(--ink)",
              background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 7,
              padding: "7px 9px", outline: "none", marginBottom: 6,
            }}
          />

          <div style={{ maxHeight: 220, overflowY: "auto" }}>
            <Option label="All employees" active={!selected} onClick={() => pick(null)} />
            {shown.length === 0 && (
              <div className="faint" style={{ fontSize: 13, padding: "10px" }}>No one matches “{query}”.</div>
            )}
            {shown.map((p) => (
              <Option key={p.id} label={p.label} active={selected?.id === p.id} onClick={() => pick(p.id)} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Option({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        display: "block", width: "100%", textAlign: "left", cursor: "pointer",
        background: active ? "var(--panel)" : "none", border: "none", borderRadius: 7,
        padding: "8px 10px", fontFamily: "var(--font-sans)", fontSize: 14,
        color: "var(--ink)", fontWeight: active ? 600 : 400,
      }}
    >
      {label}
    </button>
  );
}

function Th({ children }: { children?: React.ReactNode }) {
  return <th style={{ textAlign: "left", padding: "0 12px 12px 0", fontWeight: 600 }}>{children}</th>;
}
const td: React.CSSProperties = { padding: "13px 12px 13px 0", fontSize: 14, verticalAlign: "top" };

"use client";

import { useEffect, useRef, useState } from "react";
import { StatusBadge, DeleteRecordButton, LeaveBalancePanel, DatePicker, type Balance } from "../timeoff-client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { updateLeaveRecordAction, addLeaveRecordAction, suggestLeaveSplitAction } from "@/app/actions";
import type { LeaveStatus } from "@/lib/core";

export type RecordRow = {
  id: string;
  userId: string;
  name: string;
  reason: string | null;
  dates: string;
  /** The raw dates, for the editor. */
  startISO: string;
  endISO: string;
  paidDays: number;
  unpaidDays: number;
  workingDays: number;
  status: string;
};

export type Person = {
  id: string;
  label: string;
  /** The same figures the person sees on their own Request leave screen. */
  balance: Balance;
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
  const [editing, setEditing] = useState<RecordRow | null>(null);
  const [adding, setAdding] = useState(false);
  const selected = people.find((p) => p.id === selectedId) ?? null;
  const shown = selected ? rows.filter((r) => r.userId === selected.id) : rows;

  return (
    <div>
      {/* The filter sits with the heading rather than above the table - it acts
          on the whole page, so it belongs in the page's own header line. */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap", marginBottom: 26 }}>
        <div>
          <h1 style={{ fontSize: "clamp(30px,5vw,42px)", margin: "0 0 6px" }}>Leave records</h1>
          <p className="serif muted" style={{ fontSize: 17, margin: 0 }}>
            Select specific employee for more details
          </p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          {canDecide && (
            <button type="button" className="btn btn-ghost" style={{ padding: "9px 16px", fontSize: 12.5, whiteSpace: "nowrap" }} onClick={() => setAdding(true)}>
              + Add leave
            </button>
          )}
          <PersonFilter people={people} selected={selected} onChange={setSelectedId} />
        </div>
      </div>

      {selected && <LeaveBalancePanel balance={selected.balance} />}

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
                    {r.unpaidDays > 0 ? r.unpaidDays : <span className="faint">-</span>}
                  </td>
                  <td style={td}>{r.workingDays}</td>
                  <td style={td}><StatusBadge status={r.status as LeaveStatus} /></td>
                  {canDecide && (
                    <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                      <button
                        type="button"
                        onClick={() => setEditing(r)}
                        title="Edit record"
                        style={{
                          background: "none", border: "none", cursor: "pointer", fontFamily: "var(--font-sans)",
                          fontSize: 12.5, fontWeight: 600, color: "var(--soft)", padding: "4px 10px 4px 2px",
                        }}
                      >
                        Edit
                      </button>
                      <DeleteRecordButton id={r.id} label={r.name} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && <EditRecordModal record={editing} onClose={() => setEditing(null)} />}
      {adding && (
        <AddLeaveModal
          people={people.map((p) => ({ id: p.id, label: p.label }))}
          preselect={selected?.id ?? ""}
          onClose={() => setAdding(false)}
        />
      )}
    </div>
  );
}

/**
 * Recording leave somebody took without filing it - historical absences, or one
 * that was agreed verbally.
 *
 * The split is suggested from the balance as it stood on the first day off, which
 * is how a request raised at the time would have been treated, and can be
 * overridden. Nothing is emailed: these are usually months old.
 */
function AddLeaveModal({
  people,
  preselect,
  onClose,
}: {
  people: { id: string; label: string }[];
  preselect: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [userId, setUserId] = useState(preselect);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [paid, setPaid] = useState("");
  const [unpaid, setUnpaid] = useState("");
  const [hint, setHint] = useState("");
  const [err, setErr] = useState("");
  const [reason, setReason] = useState("");
  const [pending, startT] = useTransition();

  // Suggest the split as soon as there's a person and a range to judge.
  useEffect(() => {
    if (!userId || !start || !end) { setHint(""); return; }
    let live = true;
    (async () => {
      const res = await suggestLeaveSplitAction(userId, start, end);
      if (!live) return;
      if (!res.ok) { setHint(res.message); return; }
      setPaid(String(res.paidDays));
      setUnpaid(String(res.unpaidDays));
      setHint(`${res.workingDays} working day(s) - the policy gives ${res.paidDays} paid, ${res.unpaidDays} unpaid.`);
    })();
    return () => { live = false; };
  }, [userId, start, end]);

  function save() {
    setErr("");
    startT(async () => {
      const res = await addLeaveRecordAction({
        userId,
        startDate: start,
        endDate: end,
        paidDays: Number(paid) || 0,
        unpaidDays: Number(unpaid) || 0,
        reason,
      });
      if (!res.ok) { setErr(res.message || "Couldn’t add the record."); return; }
      onClose();
      router.refresh();
    });
  }

  return (
    <div onClick={onClose} style={overlay}>
      <div onClick={(e) => e.stopPropagation()} style={modal}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 6 }}>
          <h3 style={{ fontSize: 19, margin: 0 }}>Add leave record</h3>
          <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", fontSize: 15, color: "var(--soft)" }} aria-label="Close">✕</button>
        </div>
        <p className="muted serif" style={{ fontSize: 15, margin: "0 0 18px" }}>
          Recorded as approved. The employee isn’t emailed.
        </p>

        {err && (
          <div className="badge-err" style={{ display: "block", padding: "9px 12px", borderRadius: 8, fontSize: 13, marginBottom: 14, textTransform: "none", letterSpacing: 0, fontWeight: 400 }}>
            {err}
          </div>
        )}

        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <Field label="Employee">
            <SearchSelect
              options={people}
              value={userId}
              onChange={setUserId}
              placeholder="Choose someone"
            />
          </Field>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 14 }}>
            <Field label="First day off">
              <DatePicker value={start} onChange={(v) => { setStart(v); if (!end || end < v) setEnd(v); }} />
            </Field>
            <Field label="Last day off">
              <DatePicker value={end} min={start || undefined} onChange={setEnd} align="right" />
            </Field>
          </div>

          {hint && <p className="faint" style={{ fontSize: 12.5, margin: 0, lineHeight: 1.5 }}>{hint}</p>}

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 14 }}>
            <Field label="Paid days">
              <input style={fInp} type="number" step="0.5" min="0" value={paid} onChange={(e) => setPaid(e.target.value)} />
            </Field>
            <Field label="Unpaid days">
              <input style={fInp} type="number" step="0.5" min="0" value={unpaid} onChange={(e) => setUnpaid(e.target.value)} />
            </Field>
          </div>

          <Field label="Reason (optional)">
            <input style={fInp} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="A short note" />
          </Field>

          <p className="faint" style={{ fontSize: 12, margin: 0, lineHeight: 1.5 }}>
            Entering someone’s history? Add it <strong>oldest first</strong>. The split is
            judged against their balance at the time, so a May absence recorded after an
            August one would be charged against days August had already taken.
          </p>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 22 }}>
          <button className="btn btn-ghost" onClick={onClose} disabled={pending}>Cancel</button>
          <button className="btn" onClick={save} disabled={pending}>{pending ? "Adding…" : "Add record"}</button>
        </div>
      </div>
    </div>
  );
}

/**
 * Correcting a record after the fact. Working days aren't asked for - they come
 * from the dates, and a typed total that disagreed with them would be worse
 * than no total at all.
 */
function EditRecordModal({ record, onClose }: { record: RecordRow; onClose: () => void }) {
  const router = useRouter();
  const [start, setStart] = useState(record.startISO);
  const [end, setEnd] = useState(record.endISO);
  const [paid, setPaid] = useState(String(record.paidDays));
  const [unpaid, setUnpaid] = useState(String(record.unpaidDays));
  const [reason, setReason] = useState(record.reason ?? "");
  const [err, setErr] = useState("");
  const [pending, startT] = useTransition();

  function save() {
    setErr("");
    startT(async () => {
      const res = await updateLeaveRecordAction(record.id, {
        startDate: start,
        endDate: end,
        paidDays: Number(paid) || 0,
        unpaidDays: Number(unpaid) || 0,
        reason,
      });
      if (!res.ok) { setErr(res.message || "Couldn’t save the record."); return; }
      onClose();
      router.refresh();
    });
  }

  return (
    <div onClick={onClose} style={overlay}>
      <div onClick={(e) => e.stopPropagation()} style={modal}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 4 }}>
          <h3 style={{ fontSize: 19, margin: 0 }}>Edit leave record</h3>
          <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", fontSize: 15, color: "var(--soft)" }} aria-label="Close">✕</button>
        </div>
        <p className="muted serif" style={{ fontSize: 15, margin: "0 0 18px" }}>{record.name}</p>

        {err && (
          <div className="badge-err" style={{ display: "block", padding: "9px 12px", borderRadius: 8, fontSize: 13, marginBottom: 14, textTransform: "none", letterSpacing: 0, fontWeight: 400 }}>
            {err}
          </div>
        )}

        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 14 }}>
            <Field label="First day off">
              <DatePicker value={start} onChange={(v) => { setStart(v); if (!end || end < v) setEnd(v); }} />
            </Field>
            <Field label="Last day off">
              <DatePicker value={end} min={start || undefined} onChange={setEnd} align="right" />
            </Field>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 14 }}>
            <Field label="Paid days">
              <input style={fInp} type="number" step="0.5" min="0" value={paid} onChange={(e) => setPaid(e.target.value)} />
            </Field>
            <Field label="Unpaid days">
              <input style={fInp} type="number" step="0.5" min="0" value={unpaid} onChange={(e) => setUnpaid(e.target.value)} />
            </Field>
          </div>

          <Field label="Reason (optional)">
            <input style={fInp} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="A short note" />
          </Field>

          <p className="faint" style={{ fontSize: 12, margin: 0, lineHeight: 1.5 }}>
            Working days are counted from the dates, Sunday excluded. Paid and unpaid
            together can’t exceed them - half days are why the two are set separately.
          </p>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 22 }}>
          <button className="btn btn-ghost" onClick={onClose} disabled={pending}>Cancel</button>
          <button className="btn" onClick={save} disabled={pending}>{pending ? "Saving…" : "Save changes"}</button>
        </div>
      </div>
    </div>
  );
}

/**
 * A single-choice dropdown with a filter box. A bare <select> is unsearchable,
 * which is fine for four options and useless for forty.
 */
function SearchSelect({
  options,
  value,
  onChange,
  placeholder,
}: {
  options: { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
  placeholder: string;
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

  // Reset the filter each time it opens - a stale query would hide people.
  useEffect(() => { if (!open) setQuery(""); }, [open]);

  const chosen = options.find((o) => o.id === value) ?? null;
  const q = query.trim().toLowerCase();
  const shown = q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options;

  return (
    <div ref={wrapRef} style={{ position: "relative" }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        style={{
          ...fInp, textAlign: "left", cursor: "pointer",
          color: chosen ? "var(--ink)" : "var(--faint)",
          display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center",
        }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {chosen ? chosen.label : placeholder}
        </span>
        <span style={{ color: "var(--soft)", fontSize: 11 }}>{open ? "▲" : "▼"}</span>
      </button>

      {open && (
        <div
          style={{
            position: "absolute", zIndex: 40, top: "calc(100% + 6px)", left: 0, right: 0,
            background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 10,
            boxShadow: "0 18px 44px rgba(23,21,15,.12)", animation: "ui-pop-in .18s var(--ease-out)", transformOrigin: "top center", padding: 6,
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
          <div style={{ maxHeight: 200, overflowY: "auto" }}>
            {shown.length === 0 && (
              <div className="faint" style={{ fontSize: 13, padding: "10px" }}>No one matches “{query}”.</div>
            )}
            {shown.map((o) => (
              <Option
                key={o.id}
                label={o.label}
                active={o.id === value}
                onClick={() => { onChange(o.id); setOpen(false); }}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div style={{ fontSize: 11, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--soft)", fontWeight: 600, marginBottom: 7 }}>
        {label}
      </div>
      {children}
    </div>
  );
}

const overlay: React.CSSProperties = {
  position: "fixed", inset: 0, background: "rgba(23,21,15,.4)", animation: "ui-scrim-in .2s ease", zIndex: 70,
  display: "flex", alignItems: "center", justifyContent: "center", padding: 24,
};
const modal: React.CSSProperties = {
  animation: "ui-sheet-in .3s var(--ease-out)",
  background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 16,
  padding: "24px 24px", width: "100%", maxWidth: 480, maxHeight: "88vh", overflowY: "auto",
};
const fInp: React.CSSProperties = {
  width: "100%", fontFamily: "var(--font-sans)", fontSize: 14.5, color: "var(--ink)",
  background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 8, padding: "10px 12px", outline: "none",
};

/**
 * One name at a time, with a search box - the point is to look at a single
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

  // Reset the search each time it opens - a stale query would hide people.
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
            boxShadow: "0 18px 44px rgba(23,21,15,.12)", animation: "ui-pop-in .18s var(--ease-out)", transformOrigin: "top center", padding: 6,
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

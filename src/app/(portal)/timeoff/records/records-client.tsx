"use client";

import { useEffect, useRef, useState } from "react";
import { StatusBadge, LeaveBalancePanel, DatePicker, type Balance } from "../timeoff-client";
import { RowMenu } from "../../row-menu";
import { ConfirmDialog } from "../../confirm";
import { deleteLeaveRecordAction } from "@/app/actions";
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
  nav,
}: {
  rows: RecordRow[];
  people: Person[];
  canDecide: boolean;
  /** The Time Off tabs, shown in the header. */
  nav?: React.ReactNode;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<RecordRow | null>(null);
  const [deleteFor, setDeleteFor] = useState<RecordRow | null>(null);
  const router = useRouter();
  const [deletingRec, startDelete] = useTransition();
  const [adding, setAdding] = useState(false);
  const selected = people.find((p) => p.id === selectedId) ?? null;
  const shown = selected ? rows.filter((r) => r.userId === selected.id) : rows;

  return (
    <div className="fl-page fp-page">
      <header>
        <h1 className="fl-title">Leave records</h1>
        <p className="fl-sub">Approved leave for everyone. Pick a person to see their balance.</p>
        {nav}
      </header>

      {/* The filter and Add leave act on the whole page, so they sit together above it. */}
      <div className="fp-toolbar">
        <PersonFilter people={people} selected={selected} onChange={setSelectedId} />
        {canDecide && (
          <button type="button" className="fl-btn" onClick={() => setAdding(true)}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            Add leave
          </button>
        )}
      </div>

      {selected && <LeaveBalancePanel balance={selected.balance} />}

      <section aria-labelledby="fp-rec-h">
        <div className="fp-sec-head">
          <h2 id="fp-rec-h" className="fl-h">{selected ? selected.label : "All employees"}</h2>
          <span className="fl-count">{shown.length}</span>
          <span className="fp-sec-note">Most recent leave first</span>
        </div>
        {shown.length === 0 ? (
          <p className="fl-empty" style={{ margin: 0 }}>
            {selected ? `No leave records for ${selected.label}.` : "No leave records yet."}
          </p>
        ) : (
          <div className="fp-card fp-table-box">
            <table className="fp-table">
              <thead>
                <tr>
                  <th>Employee</th><th>Dates</th><th>Paid leaves</th><th>Unpaid leaves</th><th>Days</th><th>Status</th>{canDecide && <th aria-label="Options" />}
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <div style={{ fontWeight: 500 }}>{r.name}</div>
                      {r.reason && <div className="fl-muted" style={{ fontSize: 12.5 }}>{r.reason}</div>}
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>{r.dates}</td>
                    {/* The split as it stood when the request was made. */}
                    <td className="num">{r.paidDays}</td>
                    <td className="num">
                      {r.unpaidDays > 0 ? r.unpaidDays : <span className="fl-muted">-</span>}
                    </td>
                    <td className="num">{r.workingDays}</td>
                    <td><StatusBadge status={r.status as LeaveStatus} /></td>
                    {canDecide && (
                      <td className="end">
                        <RowMenu label={`Options for ${r.name}'s leave`} items={[
                          { label: "Edit", onClick: () => setEditing(r) },
                          { label: "Delete", danger: true, onClick: () => setDeleteFor(r) },
                        ]} />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editing && <EditRecordModal record={editing} onClose={() => setEditing(null)} />}
      {deleteFor && (
        <ConfirmDialog
          title="Delete this leave record?"
          body={<>{deleteFor.name}&rsquo;s leave on {deleteFor.dates} will be removed. This can&rsquo;t be undone.</>}
          confirmLabel="Delete record"
          pending={deletingRec}
          onCancel={() => setDeleteFor(null)}
          onConfirm={() => startDelete(async () => {
            const res = await deleteLeaveRecordAction(deleteFor.id);
            if (!res.ok) { alert(res.message || "Couldn't delete the record."); return; }
            setDeleteFor(null);
            router.refresh();
          })}
        />
      )}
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
    <div onClick={onClose} className="fp-scrim">
      <div onClick={(e) => e.stopPropagation()} className="fp-modal" role="dialog" aria-modal="true">
        <div className="fp-modal-head">
          <div>
            <h3>Add leave record</h3>
            <p className="fl-sub">Recorded as approved. The employee isn’t emailed.</p>
          </div>
          <CloseBtn onClick={onClose} />
        </div>

        {err && (
          <div className="fp-error" role="alert">{err}</div>
        )}

        <div className="fp-stack">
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
              <DatePicker flow quick={false} value={start} onChange={(v) => { setStart(v); if (!end || end < v) setEnd(v); }} />
            </Field>
            <Field label="Last day off">
              <DatePicker flow quick={false} value={end} min={start || undefined} onChange={setEnd} align="right" />
            </Field>
          </div>

          {hint && <p className="fp-hint">{hint}</p>}

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 14 }}>
            <Field label="Paid days">
              <input className="fl-input" type="number" step="0.5" min="0" value={paid} onChange={(e) => setPaid(e.target.value)} />
            </Field>
            <Field label="Unpaid days">
              <input className="fl-input" type="number" step="0.5" min="0" value={unpaid} onChange={(e) => setUnpaid(e.target.value)} />
            </Field>
          </div>

          <Field label="Reason (optional)">
            <input className="fl-input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="A short note" />
          </Field>

          <p className="fp-hint">
            Entering someone’s history? Add it <strong>oldest first</strong>. The split is
            judged against their balance at the time, so a May absence recorded after an
            August one would be charged against days August had already taken.
          </p>
        </div>

        <div className="fp-modal-foot">
          <button type="button" className="fl-btn ghost" onClick={onClose} disabled={pending}>Cancel</button>
          <button type="button" className="fl-btn" onClick={save} disabled={pending}>{pending ? "Adding…" : "Add record"}</button>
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
    <div onClick={onClose} className="fp-scrim">
      <div onClick={(e) => e.stopPropagation()} className="fp-modal" role="dialog" aria-modal="true">
        <div className="fp-modal-head">
          <div>
            <h3>Edit leave record</h3>
            <p className="fl-sub">{record.name}</p>
          </div>
          <CloseBtn onClick={onClose} />
        </div>

        {err && (
          <div className="fp-error" role="alert">{err}</div>
        )}

        <div className="fp-stack">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 14 }}>
            <Field label="First day off">
              <DatePicker flow quick={false} value={start} onChange={(v) => { setStart(v); if (!end || end < v) setEnd(v); }} />
            </Field>
            <Field label="Last day off">
              <DatePicker flow quick={false} value={end} min={start || undefined} onChange={setEnd} align="right" />
            </Field>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 14 }}>
            <Field label="Paid days">
              <input className="fl-input" type="number" step="0.5" min="0" value={paid} onChange={(e) => setPaid(e.target.value)} />
            </Field>
            <Field label="Unpaid days">
              <input className="fl-input" type="number" step="0.5" min="0" value={unpaid} onChange={(e) => setUnpaid(e.target.value)} />
            </Field>
          </div>

          <Field label="Reason (optional)">
            <input className="fl-input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="A short note" />
          </Field>

          <p className="fp-hint">
            Working days are counted from the dates, Sunday excluded. Paid and unpaid
            together can’t exceed them - half days are why the two are set separately.
          </p>
        </div>

        <div className="fp-modal-foot">
          <button type="button" className="fl-btn ghost" onClick={onClose} disabled={pending}>Cancel</button>
          <button type="button" className="fl-btn" onClick={save} disabled={pending}>{pending ? "Saving…" : "Save changes"}</button>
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
        aria-expanded={open}
        className={`fl-input fp-select${chosen ? "" : " is-empty"}`}
      >
        <span>{chosen ? chosen.label : placeholder}</span>
        <Chevron open={open} />
      </button>

      {open && (
        <div className="fp-menu">
          <input autoComplete="off" autoCorrect="off" spellCheck={false} data-1p-ignore data-lpignore="true"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search names…"
            className="fl-input"
          />
          <div className="fp-menu-list" role="listbox">
            {shown.length === 0 && (
              <div className="fp-hint" style={{ padding: 10 }}>No one matches “{query}”.</div>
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
      <div className="fp-label">{label}</div>
      {children}
    </div>
  );
}

function CloseBtn({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="fl-icon-btn" aria-label="Close">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg>
    </button>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <path d={open ? "M18 15l-6-6-6 6" : "M6 9l6 6 6-6"} />
    </svg>
  );
}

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
    <div ref={wrapRef} className="fp-filter">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Filter by employee"
        className="fl-input fp-select"
        style={{ fontWeight: 500 }}
      >
        <span>{selected ? selected.label : "All employees"}</span>
        <Chevron open={open} />
      </button>

      {open && (
        <div className="fp-menu">
          <input autoComplete="off" autoCorrect="off" spellCheck={false} data-1p-ignore data-lpignore="true"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search names…"
            className="fl-input"
          />

          <div className="fp-menu-list" role="listbox">
            <Option label="All employees" active={!selected} onClick={() => pick(null)} />
            {shown.length === 0 && (
              <div className="fp-hint" style={{ padding: 10 }}>No one matches “{query}”.</div>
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
    <button type="button" role="option" aria-selected={active} onClick={onClick} className="fp-option">
      {label}
    </button>
  );
}

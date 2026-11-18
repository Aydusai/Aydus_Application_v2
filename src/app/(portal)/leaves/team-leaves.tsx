"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import {
  listLeaveBalancesAction,
  fixLeaveBalancesAction,
  adjustLeaveBalanceAction,
  listLeaveAdjustmentsAction,
  creditHistoryForAction,
  listLeaveRecordsAction,
  listManagerAssignmentsAction,
  previewLegacyLeaveAction,
  importLegacyLeaveAction,
  deleteLeaveRecordAction,
  emailManagersAboutPendingAction,
  type LegacyPreview,
  type LeaveBalanceRow,
  type LeaveAdjustmentRow,
  type LeaveRecordRow,
  type CreditHistoryRow,
} from "@/app/leave-attendance-actions";
import { Modal, PersonSelect, type PersonOption } from "../people-ui";
import { CreditHistoryTable } from "./credit-history";
import { ConfirmDialog } from "../confirm";
import { TYPE_LABEL, STATUS_LABEL, typeLabelOf, fmtDay, fmtInstantDay, splitLabel, type LeaveType, type LeaveStatus } from "./leave-format";

const ADJUST_LABEL = { EL: "Earned Leave", SL: "Sick Leave" } as const;

function Cell({ left, accrued, used }: { left: number; accrued: number; used: number }) {
  return (
    <div>
      <b style={{ fontWeight: 600, fontSize: 15 }}>{left}</b> <span className="fl-muted" style={{ fontSize: 12.5 }}>left</span>
      <div className="fp-row-meta">{accrued} accrued · {used} used</div>
    </div>
  );
}

/** Admin: every full-time employee's leave position, with add/remove days and each person's credit history. */
export function TeamBalances() {
  const [rows, setRows] = useState<LeaveBalanceRow[] | null>(null);
  const [skipped, setSkipped] = useState(0);
  const [recent, setRecent] = useState<LeaveAdjustmentRow[]>([]);
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [adjust, setAdjust] = useState<LeaveBalanceRow | null>(null);
  const [history, setHistory] = useState<{ person: string; rows: CreditHistoryRow[] | null } | null>(null);
  const [pending, startTransition] = useTransition();

  function load() {
    startTransition(async () => {
      const [a, b] = await Promise.all([listLeaveBalancesAction(), listLeaveAdjustmentsAction()]);
      if (a.ok) { setRows(a.rows); setSkipped(a.skipped); } else setError(a.message);
      if (b.ok) setRecent(b.rows);
    });
  }
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps

  function openHistory(r: LeaveBalanceRow) {
    setHistory({ person: r.name, rows: null });
    startTransition(async () => {
      const res = await creditHistoryForAction(r.id);
      setHistory({ person: r.name, rows: res.ok ? res.rows : [] });
      if (!res.ok) setError(res.message);
    });
  }

  const offRows = (rows ?? []).filter((r) => r.off.el !== 0 || r.off.sl !== 0);
  function fixAll() {
    setError(null); setOk(null);
    startTransition(async () => {
      const res = await fixLeaveBalancesAction(offRows.map((r) => r.id));
      if (res.ok) { setOk(res.message ?? "Fixed."); load(); } else setError(res.message);
    });
  }

  const shown = (rows ?? []).filter((r) => !q.trim() || `${r.name} ${r.email}`.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <>
      {error && <div className="fp-error" role="alert">{error}</div>}
      {ok && <div className="fp-ok" role="status">{ok}</div>}

      <section aria-labelledby="fp-tb-h">
        <div className="fp-sec-head">
          <h2 id="fp-tb-h" className="fl-h">Team balances</h2>
          <span className="fl-count">{rows?.length ?? 0}</span>
          {skipped > 0 && <span className="fp-sec-note">{skipped} intern/freelancer{skipped === 1 ? "" : "s"} not listed: no leave account</span>}
        </div>
        {rows && (
          offRows.length === 0
            ? <div className="fp-note" role="status" style={{ marginBottom: 10 }}>Every balance adds up: left = accrued - used, for everyone.</div>
            : <div className="fp-error" role="alert" style={{ marginBottom: 10, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
                <span style={{ flex: "1 1 260px" }}>{offRows.length} balance{offRows.length === 1 ? " doesn't" : "s don't"} add up ({offRows.map((r) => r.name).join(", ")}). Fix sets left to accrued - used and is logged.</span>
                <button type="button" className="fl-btn sm" disabled={pending} onClick={fixAll}>Fix</button>
              </div>
        )}
        <div className="fp-toolbar" style={{ marginBottom: 10 }}>
          <input className="fl-input" style={{ maxWidth: 260 }} placeholder="Search people" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search people" />
        </div>
        {!rows ? (
          <p className="fl-empty" style={{ margin: 0 }}>Loading…</p>
        ) : shown.length === 0 ? (
          <p className="fl-empty" style={{ margin: 0 }}>No one to show.</p>
        ) : (
          <div className="fp-card fp-table-box">
            <table className="fp-table" style={{ minWidth: 820 }}>
              <thead>
                <tr><th>Name</th><th>Earned</th><th>Sick</th><th>Menstrual</th><th>Unpaid</th><th /></tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id}>
                    <td><b style={{ fontWeight: 600 }}>{r.name}</b><div className="fp-row-meta">{r.email}</div>{(r.off.el !== 0 || r.off.sl !== 0) && <div className="fp-row-meta" style={{ color: "#C2392F" }}>Doesn&rsquo;t add up</div>}</td>
                    <td><Cell left={r.summary.el.available} accrued={r.summary.el.accrued} used={r.summary.el.used} /></td>
                    <td><Cell left={r.summary.sl.available} accrued={r.summary.sl.accrued} used={r.summary.sl.used} /></td>
                    <td>{r.summary.mlEligible ? <Cell left={r.summary.ml.available} accrued={r.summary.ml.accrued} used={r.summary.ml.used} /> : <span className="fl-muted">-</span>}</td>
                    <td className="num">{r.summary.lopYear}</td>
                    <td className="end">
                      <button type="button" className="fp-link-btn" onClick={() => openHistory(r)}>History</button>{" "}
                      <button type="button" className="fl-btn ghost" style={{ height: 30, fontSize: 13 }} onClick={() => { setAdjust(r); setError(null); setOk(null); }}>Adjust</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="fp-adj-h">
        <div className="fp-sec-head">
          <h2 id="fp-adj-h" className="fl-h">Recent adjustments</h2>
          <span className="fl-count">{recent.length}</span>
        </div>
        {recent.length === 0 ? (
          <p className="fl-empty" style={{ margin: 0 }}>No adjustments yet.</p>
        ) : (
          <div>
            {recent.map((h) => (
              <div key={h.id} className="fp-row top wrap">
                <div className="fp-row-main">
                  <span className="fp-row-title"><b>{h.person}</b> <span className="fl-muted">·</span> {h.days > 0 ? "+" : "−"}{Math.abs(h.days)} {ADJUST_LABEL[h.type]}</span>
                  <span className="fp-row-quote">“{h.reason}”</span>
                </div>
                <span className="fp-row-meta">{h.by} · {fmtInstantDay(h.at)}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {adjust && (
        <AdjustModal
          target={adjust}
          pending={pending}
          onClose={() => setAdjust(null)}
          onSave={(input) => {
            startTransition(async () => {
              const res = await adjustLeaveBalanceAction({ userId: adjust.id, ...input });
              if (!res.ok) { setError(res.message); return; }
              setOk(res.message ?? "Saved."); setAdjust(null); load();
            });
          }}
        />
      )}
      {history && (
        <Modal title={`${history.person}: credit history`} onClose={() => setHistory(null)} wide>
          <CreditHistoryTable rows={history.rows} />
        </Modal>
      )}
    </>
  );
}

function AdjustModal({
  target,
  pending,
  onClose,
  onSave,
}: {
  target: LeaveBalanceRow;
  pending: boolean;
  onClose: () => void;
  onSave: (v: { type: "EL" | "SL"; days: number; reason: string }) => void;
}) {
  const [type, setType] = useState<"EL" | "SL">("EL");
  const [days, setDays] = useState("");
  const [reason, setReason] = useState("");
  return (
    <Modal
      title={`Adjust ${target.name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="fl-btn ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="fl-btn" disabled={pending} onClick={() => onSave({ type, days: Number(days), reason })}>Save</button>
        </>
      }
    >
      <p className="fp-hint" style={{ margin: 0 }}>
        Earned {target.summary.el.available} left · Sick {target.summary.sl.available} left. Use a negative number to take days off. Menstrual Leave can&rsquo;t be adjusted: it resets to 1 each month.
      </p>
      <div>
        <span className="fp-label">Leave type</span>
        <div className="fp-seg">
          {(["EL", "SL"] as const).map((t) => (
            <button key={t} type="button" aria-pressed={type === t} onClick={() => setType(t)}>{ADJUST_LABEL[t]}</button>
          ))}
        </div>
      </div>
      <div>
        <label className="fp-label" htmlFor="adj-days">Days to add (negative to remove)</label>
        <input id="adj-days" type="number" step="0.5" className="fl-input" value={days} onChange={(e) => setDays(e.target.value)} placeholder="e.g. 2" />
      </div>
      <div>
        <label className="fp-label" htmlFor="adj-reason">Reason</label>
        <textarea id="adj-reason" className="fl-input" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Shown to the employee and kept in the record" style={{ minHeight: 70 }} />
      </div>
    </Modal>
  );
}

/** Brings leave taken under the old Time Off into this history. Shown only while there is something left to bring. */
function LegacyImport({ onDone }: { onDone: () => void }) {
  const [p, setP] = useState<LegacyPreview | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();
  const check = () => startTransition(async () => { const r = await previewLegacyLeaveAction(); if (r.ok) setP(r.preview); });
  useEffect(check, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!p || (p.importable === 0 && !msg)) return null;
  return (
    <div className="fp-note" role="status" style={{ marginBottom: 14, justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
      <span>
        {msg ?? `${p.importable} earlier Time Off leave record${p.importable === 1 ? "" : "s"} from ${p.people} ${p.people === 1 ? "person" : "people"} (${p.from} to ${p.to}) can be added to this history.`}
      </span>
      {!msg && (
        <button type="button" className="fl-btn" style={{ height: 36 }} disabled={busy} onClick={() => startTransition(async () => {
          const r = await importLegacyLeaveAction();
          setMsg(r.message ?? "Done."); onDone(); check();
        })}>Add to history</button>
      )}
    </div>
  );
}

const TYPE_FILTERS: (LeaveType | "ALL")[] = ["ALL", "EL", "SL", "ML", "COMPOFF", "WFH", "LEAVE"];
const ALL_TYPES = TYPE_FILTERS.filter((t): t is LeaveType => t !== "ALL");
const STATUS_FILTERS: (LeaveStatus | "ALL")[] = ["ALL", "PENDING", "APPROVED", "DENIED", "CANCELLED"];

/** Admin: everyone's leave and WFH requests, past and present, filterable by person, type and status. */
export function TeamRecords() {
  const [people, setPeople] = useState<PersonOption[]>([]);
  const [personId, setPersonId] = useState<string | null>(null);
  const [types, setTypes] = useState<LeaveType[]>(ALL_TYPES); // every type ticked to start; untick to narrow
  const [status, setStatus] = useState<LeaveStatus | "ALL">("ALL");
  const [rows, setRows] = useState<LeaveRecordRow[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const [reload, setReload] = useState(0);
  const [deleting, setDeleting] = useState<LeaveRecordRow | null>(null);
  const [deletePending, startDelete] = useTransition();
  const [notice, setNotice] = useState<string | null>(null);
  const [mailing, startMail] = useTransition();
  function emailManagers(ids: string[]) {
    setError(null); setNotice(null);
    startMail(async () => {
      const res = await emailManagersAboutPendingAction(ids);
      if (res.ok) setNotice(res.message ?? "Sent."); else setError(res.message);
    });
  }
  function confirmDelete() {
    if (!deleting) return;
    const id = deleting.id;
    startDelete(async () => {
      const res = await deleteLeaveRecordAction(id);
      setDeleting(null);
      if (res.ok) { setNotice(res.message ?? "Deleted."); setReload((n) => n + 1); } else setError(res.message);
    });
  }

  useEffect(() => {
    startTransition(async () => {
      const res = await listManagerAssignmentsAction();
      if (res.ok) setPeople(res.rows.map((p) => ({ id: p.id, label: p.name })));
    });
  }, []);

  useEffect(() => {
    setError(null);
    startTransition(async () => {
      // Nothing ticked: nothing to show.
      if (types.length === 0) { setRows([]); setTruncated(false); return; }
      const res = await listLeaveRecordsAction({
        userId: personId, types: types.length === ALL_TYPES.length ? null : types, status: status === "ALL" ? null : status,
        from: null, to: null,
      });
      if (res.ok) { setRows(res.rows); setTruncated(res.truncated); } else setError(res.message);
    });
  }, [personId, types, status, reload]);

  return (
    <section aria-labelledby="fp-tr-h">
      <div className="fp-sec-head">
        <h2 id="fp-tr-h" className="fl-h">Team leave records</h2>
        <span className="fl-count">{rows?.length ?? 0}</span>
        <span className="fp-sec-note">Past and present, newest first</span>
      </div>

      <LegacyImport onDone={() => setReload((n) => n + 1)} />

      <div className="fp-stack" style={{ marginBottom: 14 }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
          <div style={{ flex: "0 1 260px", minWidth: 200 }}><PersonSelect people={people} value={personId} onChange={setPersonId} allLabel="All employees" ariaLabel="Filter by employee" /></div>
          <div style={{ flex: "0 1 240px", minWidth: 180 }}>
<TypeChecklist value={types} onChange={setTypes} />
          </div>
        </div>
        <div className="fp-seg" role="group" aria-label="Status">
          {STATUS_FILTERS.map((s) => (
            <button key={s} type="button" aria-pressed={status === s} onClick={() => setStatus(s)}>{s === "ALL" ? "Any status" : STATUS_LABEL[s]}</button>
          ))}
        </div>
      </div>

      {error && <div className="fp-error" role="alert" style={{ marginBottom: 8 }}>{error}</div>}
      {notice && <div className="fp-ok" role="status" style={{ marginBottom: 8 }}>{notice}</div>}
      {(() => {
        const waiting = (rows ?? []).filter((x) => x.status === "PENDING");
        return waiting.length > 0 && (
          <div className="fp-note" style={{ marginBottom: 10, flexWrap: "wrap" }}>
            <span style={{ flex: "1 1 260px" }}>{waiting.length} request{waiting.length === 1 ? " is" : "s are"} waiting. Email their managers, with Approve / Deny buttons in the email.</span>
            <button type="button" className="fl-btn sm" disabled={mailing} onClick={() => emailManagers(waiting.map((x) => x.id))}>{mailing ? "Sending…" : "Email managers"}</button>
          </div>
        );
      })()}
      {deleting && (
        <ConfirmDialog
          title="Delete this leave record?"
          body={`${deleting.person} · ${TYPE_LABEL[deleting.type]} · ${deleting.startDate === deleting.endDate ? fmtDay(deleting.startDate) : `${fmtDay(deleting.startDate)} – ${fmtDay(deleting.endDate)}`}${deleting.status === "APPROVED" ? ". Any days it used go back on their balance." : "."}`}
          pending={deletePending}
          onConfirm={confirmDelete}
          onCancel={() => setDeleting(null)}
        />
      )}
      {!rows ? (
        <p className="fl-empty" style={{ margin: 0 }}>Loading…</p>
      ) : rows.length === 0 ? (
        <p className="fl-empty" style={{ margin: 0 }}>No leave records match.</p>
      ) : (
        <>
          <div className="fp-card fp-table-box">
            <table className="fp-table" style={{ minWidth: 860 }}>
              <thead>
                <tr><th>Person</th><th>Type</th><th>Dates</th><th>Days</th><th>Status</th><th>Decision</th><th /></tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const split = splitLabel(r);
                  return (
                    <tr key={r.id}>
                      <td><b style={{ fontWeight: 600 }}>{r.person}</b></td>
                      <td>{typeLabelOf(r)}</td>
                      <td className="num" style={{ whiteSpace: "nowrap" }}>
                        {r.startDate === r.endDate ? fmtDay(r.startDate) : `${fmtDay(r.startDate)} – ${fmtDay(r.endDate)}`}
                        {r.reason && <div className="fp-row-quote" style={{ whiteSpace: "normal" }}>“{r.reason}”</div>}
                      </td>
                      <td className="num">
                        {r.workingDays > 0 ? r.workingDays : "-"}
                        {split && <div className="fp-row-meta">{split}</div>}
                      </td>
                      <td><span className="fp-status" data-status={r.status}>{STATUS_LABEL[r.status]}</span></td>
                      <td>
                        {r.status === "PENDING" ? <span className="fl-muted">Waiting on {r.approverName ?? "a manager"}</span> : (
                          <>
                            <div>{r.decisionNote?.startsWith("Auto-approved") ? "Auto-approved" : r.approverName ?? "-"}</div>
                            {r.decidedAt && <div className="fp-row-meta">{fmtInstantDay(r.decidedAt)}</div>}
                            {r.decisionNote && <div className="fp-row-meta">“{r.decisionNote}”</div>}
                          </>
                        )}
                      </td>
                      <td className="end" style={{ whiteSpace: "nowrap" }}>
                        {r.status === "PENDING" && <button type="button" className="fp-link-btn" disabled={mailing} onClick={() => emailManagers([r.id])}>Email manager</button>}{" "}
                        <button type="button" className="fl-btn quiet sm" onClick={() => setDeleting(r)}>Delete</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {truncated && <p className="fp-hint" style={{ marginTop: 8 }}>Showing the newest 500. Pick a person or a type to see the rest.</p>}
        </>
      )}
    </section>
  );
}

/** Types as a dropdown of checkboxes: tick any number; none ticked means every type. */
function TypeChecklist({ value, onChange }: { value: LeaveType[]; onChange: (v: LeaveType[]) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const all = ALL_TYPES;
  const everything = value.length === all.length;
  const label = everything ? "All types" : value.length === 0 ? "No types" : value.length <= 2 ? value.map((t) => TYPE_LABEL[t]).join(", ") : `${value.length} types`;
  const toggle = (t: LeaveType) => onChange(value.includes(t) ? value.filter((x) => x !== t) : [...value, t]);
  return (
    <div ref={ref} className="tl-check">
      <button type="button" className="fl-input tl-check-btn" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span>{label}</span>
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8A867F" strokeWidth="2.2" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <div className="tl-check-menu" role="group" aria-label="Types">
          <label className="tl-check-row"><input type="checkbox" checked={everything} onChange={() => onChange(everything ? [] : all)} />All types</label>
          {all.map((t) => (
            <label key={t} className="tl-check-row"><input type="checkbox" checked={value.includes(t)} onChange={() => toggle(t)} />{TYPE_LABEL[t]}</label>
          ))}
        </div>
      )}
    </div>
  );
}

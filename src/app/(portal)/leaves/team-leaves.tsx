"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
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
  adminCancelLeaveRecordAction,
  emailManagerAboutRequestAction,
  type LegacyPreview,
  type LeaveBalanceRow,
  type LeaveAdjustmentRow,
  type LeaveRecordRow,
  type CreditHistoryRow,
} from "@/app/leave-attendance-actions";
import { Modal, type PersonOption } from "../people-ui";
import { Floating } from "../floating";
import { CreditHistoryTable } from "./credit-history";
import { ConfirmDialog } from "../confirm";
import { PersonAvatar } from "../avatar";
import { MonthPicker, monthLabel } from "../ui";
import { TYPE_LABEL, STATUS_LABEL, typeLabelOf, fmtDay, fmtInstantDay, type LeaveType, type LeaveStatus } from "./leave-format";

const ADJUST_LABEL = { EL: "Earned Leave", SL: "Sick Leave", ML: "Menstrual Leave" } as const;
type AdjustType = keyof typeof ADJUST_LABEL;

const SEARCH_ICON = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>;

/** One balance: what's left, with what was credited and used on hover. */
function Cell({ left, accrued, used }: { left: number; accrued: number; used: number }) {
  return <span title={`${accrued} credited · ${used} used`}>{left}</span>;
}

/** Admin: every full-time employee's leave position, with add/remove days and each person's credit history. */
/** Everyone's leave balances. `canEdit` (Administration too) adds Fix and Adjust; the server checks both. */
export function TeamBalances({ canEdit = false }: { canEdit?: boolean }) {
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
  const n = rows?.length ?? 0;

  return (
    <>
      {error && <div className="rda-note is-err" role="alert">{error}</div>}
      {ok && <div className="rda-note is-ok" role="status">{ok}</div>}

      <section className="pg-card rda-card" aria-labelledby="rda-tb-h">
        <div className="pg-card-head">
          <span className="pg-ico" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.5 3.4-5 6.5-5s5.7 1.5 6.5 5M16 4.5a3.5 3.5 0 0 1 0 7M18 15c2 .6 3.2 2.2 3.5 5" /></svg>
          </span>
          <div className="pg-card-titles">
            <h2 id="rda-tb-h" className="pg-card-title">Team balances</h2>
            <div className="pg-card-sub">
              {n} {n === 1 ? "person" : "people"}
              {skipped > 0 && <> · {skipped} intern/freelancer{skipped === 1 ? "" : "s"} not listed: no leave account</>}
            </div>
          </div>
          <label className="rda-search">
            {SEARCH_ICON}
            <input placeholder="Search people" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search people" />
          </label>
        </div>
        {/* Only shown when something's off; nothing to say when every balance adds up. */}
        {canEdit && rows && offRows.length > 0 && (
          <div className="rda-strip is-err" role="alert">
            <span>{offRows.length} balance{offRows.length === 1 ? " doesn't" : "s don't"} add up ({offRows.map((r) => r.name).join(", ")}). Fix sets left to accrued - used and is logged.</span>
            <button type="button" className="pg-btn" disabled={pending} onClick={fixAll}>Fix</button>
          </div>
        )}
        {!rows ? (
          <p className="pg-empty">Loading…</p>
        ) : shown.length === 0 ? (
          <p className="pg-empty">No one to show.</p>
        ) : (
          <div className="sb-scroll">
            <table className="sb-t rda-tb-t">
              <thead>
                <tr><th scope="col">Name</th><th scope="col">Earned</th><th scope="col">Sick</th><th scope="col">Menstrual</th><th scope="col">Unpaid</th><th scope="col" aria-label="Actions" /></tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <span className="rda-person">
                        <PersonAvatar name={r.name} userId={r.id} size={28} />
                        <span className="rda-person-text">
                          <span className="rda-person-name">{r.name}</span>
                          <span className="rda-row-sub">Full time</span>
                          {(r.off.el !== 0 || r.off.sl !== 0) && <span className="rda-row-sub rda-err-text">Doesn&rsquo;t add up</span>}
                        </span>
                      </span>
                    </td>
                    <td><Cell left={r.summary.el.available} accrued={r.summary.el.accrued} used={r.summary.el.used} /></td>
                    <td><Cell left={r.summary.sl.available} accrued={r.summary.sl.accrued} used={r.summary.sl.used} /></td>
                    <td>{r.summary.mlEligible ? <Cell left={r.summary.ml.available} accrued={r.summary.ml.accrued} used={r.summary.ml.used} /> : "-"}</td>
                    <td>{r.summary.lopYear}</td>
                    <td>
                      <div className="rda-acts">
                        <button type="button" className="rda-lnk" onClick={() => openHistory(r)}>History</button>
                        {canEdit && <button type="button" className="rda-lnk" onClick={() => { setAdjust(r); setError(null); setOk(null); }}>Adjust</button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="pg-card" aria-labelledby="rda-adj-h">
        <div className="pg-card-head">
          <span className="pg-ico" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" /></svg>
          </span>
          <div className="pg-card-titles">
            <h2 id="rda-adj-h" className="pg-card-title">Recent adjustments</h2>
            <div className="pg-card-sub">{recent.length} adjustment{recent.length === 1 ? "" : "s"}</div>
          </div>
        </div>
        {recent.length === 0 ? (
          <p className="pg-empty">No adjustments yet.</p>
        ) : recent.map((h) => (
          <div key={h.id} className="rda-row-item">
            <PersonAvatar name={h.person} userId={h.userId} size={26} />
            <span className="rda-adj-text">
              <b>{h.person}</b> <span className="rda-soft">· {h.days > 0 ? "+" : "-"}{Math.abs(h.days)} {ADJUST_LABEL[h.type]} · &ldquo;{h.reason}&rdquo;</span>
            </span>
            <span className="rda-row-sub rda-nowrap" title={`By ${h.by}`}>{shortInstant(h.at)}</span>
          </div>
        ))}
      </section>

      {canEdit && adjust && (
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
          <div className="rda-mod rda-mod-table"><CreditHistoryTable rows={history.rows} /></div>
        </Modal>
      )}
    </>
  );
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "12 Nov" (with the year when it isn't this year) for a stored instant, in IST. */
function shortInstant(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "numeric", year: "numeric" }).formatToParts(new Date(iso));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const y = get("year");
  return `${get("day")} ${MON[get("month") - 1]}${y !== new Date().getFullYear() ? ` ${y}` : ""}`;
}
/** "22 Dec" (with the year when it isn't this year) from YYYY-MM-DD. */
function shortDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MON[m - 1]}${y !== new Date().getFullYear() ? ` ${y}` : ""}`;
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
  onSave: (v: { type: AdjustType; days: number; reason: string }) => void;
}) {
  const [type, setType] = useState<AdjustType>("EL");
  const [days, setDays] = useState("");
  const [reason, setReason] = useState("");
  // Menstrual Leave only for people eligible for it (same rule as the balances table; the server checks too).
  const types: AdjustType[] = target.summary.mlEligible ? ["EL", "SL", "ML"] : ["EL", "SL"];
  const left = [
    { label: "Earned", n: target.summary.el.available },
    { label: "Sick", n: target.summary.sl.available },
    ...(target.summary.mlEligible ? [{ label: "Menstrual", n: target.summary.ml.available }] : []),
  ];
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
      <div className="rda-mod rdr-mod rdr-left" aria-label="Balance now">
        {left.map((x) => <span key={x.label} className="rdr-chip">{x.label} <b>{x.n}</b></span>)}
        <span className="rdr-left-word">left</span>
      </div>
      <div>
        <span className="fp-label" id="adj-type-l">Leave type</span>
        <div className="fp-seg" role="group" aria-labelledby="adj-type-l">
          {types.map((t) => (
            <button key={t} type="button" aria-pressed={type === t} onClick={() => setType(t)}>{ADJUST_LABEL[t]}</button>
          ))}
        </div>
        {type === "ML" && <p className="rdr-help">Applies to this month only. Menstrual Leave goes back to 1 on the 1st.</p>}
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
    <div className="rda-strip is-info" role="status">
      <span>
        {msg ?? `${p.importable} earlier Time Off leave record${p.importable === 1 ? "" : "s"} from ${p.people} ${p.people === 1 ? "person" : "people"} (${p.from} to ${p.to}) can be added to this history.`}
      </span>
      {!msg && (
        <button type="button" className="pg-btn primary" disabled={busy} onClick={() => startTransition(async () => {
          const r = await importLegacyLeaveAction();
          setMsg(r.message ?? "Done."); onDone(); check();
        })}>Add to history</button>
      )}
    </div>
  );
}

function currentMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
/** "2026-12" -> its first and last day, YYYY-MM-DD. */
function monthBounds(ym: string): { from: string; to: string } {
  const [y, m] = ym.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${ym}-01`, to: `${ym}-${String(last).padStart(2, "0")}` };
}

const TYPE_FILTERS: (LeaveType | "ALL")[] = ["ALL", "EL", "SL", "ML", "COMPOFF", "WFH", "LEAVE"];
const ALL_TYPES = TYPE_FILTERS.filter((t): t is LeaveType => t !== "ALL");
const STATUS_FILTERS: (LeaveStatus | "ALL")[] = ["ALL", "PENDING", "APPROVED", "DENIED", "CANCELLED"];

/** Admin: everyone's leave and WFH requests, past and present, filterable by person, type and status. */
/** Everyone's leave records. `canEdit` (Administration too) adds Email manager, Cancel and Delete; the server checks both. */
export function TeamRecords({ canEdit = false }: { canEdit?: boolean }) {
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
  const [cancelling, setCancelling] = useState<LeaveRecordRow | null>(null);
  // The month shown: records whose dates overlap it (a leave across two months shows in both).
  const [month, setMonth] = useState(currentMonth);
  const [notice, setNotice] = useState<string | null>(null);
  const [mailing, startMail] = useTransition();
  function emailManager(id: string) {
    setError(null); setNotice(null);
    startMail(async () => {
      const res = await emailManagerAboutRequestAction(id);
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

  function confirmCancel() {
    if (!cancelling) return;
    const id = cancelling.id;
    setError(null); setNotice(null);
    startDelete(async () => {
      const res = await adminCancelLeaveRecordAction(id);
      setCancelling(null);
      if (res.ok) { setNotice(res.message ?? "Cancelled."); setReload((n) => n + 1); } else setError(res.message);
    });
  }

  useEffect(() => {
    setError(null);
    startTransition(async () => {
      // Nothing ticked: nothing to show.
      if (types.length === 0) { setRows([]); setTruncated(false); return; }
      const res = await listLeaveRecordsAction({
        userId: personId, types: types.length === ALL_TYPES.length ? null : types, status: status === "ALL" ? null : status,
        ...monthBounds(month),
      });
      if (res.ok) { setRows(res.rows); setTruncated(res.truncated); } else setError(res.message);
    });
  }, [personId, types, status, reload, month]);

  const n = rows?.length ?? 0;
  const monthName = monthLabel(month).split(" ")[0];
  return (
    <section className="pg-card rda-card" aria-labelledby="rda-tr-h">
      <div className="pg-card-head">
        <span className="pg-ico" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6M8 13h8M8 17h5" /></svg>
        </span>
        <div className="pg-card-titles">
          <h2 id="rda-tr-h" className="pg-card-title">Leave records</h2>
          {rows && <div className="pg-card-sub">{n} record{n === 1 ? "" : "s"} in {monthName}</div>}
        </div>
        <div className="rdr-rec-tools">
          <MonthPicker value={month} onChange={setMonth} showArrows aria-label="Month" />
          <RecordFilters
          people={people}
          personId={personId} onPerson={setPersonId}
          types={types} onTypes={setTypes}
          status={status} onStatus={setStatus}
          />
        </div>
      </div>

      {canEdit && <LegacyImport onDone={() => setReload((x) => x + 1)} />}
      {error && <p className="pg-empty rda-err-text" role="alert">{error}</p>}
      {notice && <div className="rda-strip is-info" role="status"><span>{notice}</span></div>}
      {deleting && (
        <ConfirmDialog
          title="Delete this leave record?"
          body={`${deleting.person} · ${TYPE_LABEL[deleting.type]} · ${deleting.startDate === deleting.endDate ? fmtDay(deleting.startDate) : `${fmtDay(deleting.startDate)} - ${fmtDay(deleting.endDate)}`}${deleting.status === "APPROVED" ? ". Any days it used go back on their balance." : "."}`}
          pending={deletePending}
          onConfirm={confirmDelete}
          onCancel={() => setDeleting(null)}
        />
      )}
      {cancelling && (
        <ConfirmDialog
          title="Cancel this request?"
          body={`${cancelling.person} · ${typeLabelOf(cancelling)} · ${cancelling.startDate === cancelling.endDate ? fmtDay(cancelling.startDate) : `${fmtDay(cancelling.startDate)} - ${fmtDay(cancelling.endDate)}`}. It stays on record as cancelled by you. They get a notification.`}
          confirmLabel="Cancel request"
          cancelLabel="Keep it"
          pendingLabel="Cancelling…"
          pending={deletePending}
          onConfirm={confirmCancel}
          onCancel={() => setCancelling(null)}
        />
      )}
      {!rows ? (
        <p className="pg-empty">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="pg-empty">No leave records in {monthLabel(month)}{personId || status !== "ALL" || types.length !== ALL_TYPES.length ? " for these filters" : ""}.</p>
      ) : (
        <>
          <div className="sb-scroll">
            <table className="sb-t rda-rec-t">
              <thead>
                <tr><th scope="col">Person</th><th scope="col">Type</th><th scope="col">Dates</th><th scope="col">Days</th><th scope="col">Status</th><th scope="col">Decision</th><th scope="col" aria-label="Actions" /></tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  // A note someone wrote; system notes (imports, auto-approval) are left out.
                  const note = r.decisionNote && !/^(Earlier Time Off record|Auto-approved)/.test(r.decisionNote) ? r.decisionNote : null;
                  return (
                    <tr key={r.id}>
                      <td>
                        <span className="rda-person">
                          <PersonAvatar name={r.person} userId={r.userId} size={28} />
                          <span className="rda-person-name">{r.person}</span>
                        </span>
                      </td>
                      <td className="rda-nowrap">{typeLabelOf(r)}</td>
                      <td>
                        <span className="rda-nowrap">{r.startDate === r.endDate ? shortDay(r.startDate) : `${shortDay(r.startDate)} - ${shortDay(r.endDate)}`}</span>
                        {r.reason && <div className="rda-row-sub">&ldquo;{r.reason}&rdquo;</div>}
                      </td>
                      <td>{r.days > 0 ? r.days : "-"}</td>
                      <td><span className={`rda-pill s-${r.status}`}>{STATUS_LABEL[r.status]}</span></td>
                      <td>
                        {r.status === "PENDING" ? <span className="rda-soft">Waiting on {r.approverName ?? "a manager"}</span> : r.status === "CANCELLED" ? (
                          <>
                            {/* Who cancelled it, never the manager. Older cancellations didn't record who. */}
                            <div>{r.cancelledByName ? `Cancelled by ${r.cancelledBySelf ? r.person : r.cancelledByName}` : "Cancelled"}</div>
                            {r.cancelledAt && <div className="rda-row-sub">{shortInstant(r.cancelledAt)}</div>}
                          </>
                        ) : (
                          <>
                            <div>{r.decisionNote?.startsWith("Auto-approved") ? "Auto-approved" : r.approverName ?? "-"}</div>
                            {r.decidedAt && <div className="rda-row-sub">{shortInstant(r.decidedAt)}</div>}
                            {note && <div className="rda-row-sub">&ldquo;{note}&rdquo;</div>}
                          </>
                        )}
                      </td>
                      <td>
                        <div className="rda-acts">
                          {canEdit && r.status === "PENDING" && <button type="button" className="rda-lnk" disabled={mailing} onClick={() => emailManager(r.id)}>Email manager</button>}
                          {/* Cancel only while pending: an approved request can't be cancelled by anyone. */}
                          {canEdit && <RecordMenu name={r.person} canCancel={r.status === "PENDING"} onCancel={() => setCancelling(r)} onDelete={() => setDeleting(r)} />}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {truncated && <div className="pg-empty">Showing the newest 500. Pick a person or a type to see the rest.</div>}
        </>
      )}
    </section>
  );
}

const DOTS = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="5" cy="12" r="1.3" /><circle cx="12" cy="12" r="1.3" /><circle cx="19" cy="12" r="1.3" /></svg>;
const X16 = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="m15 9-6 6M9 9l6 6" /></svg>;
const TRASH16 = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></svg>;

/** ⋯ on a leave record: Cancel request (pending only) and Delete. Same look as the people list's row menu. */
function RecordMenu({ name, canCancel, onCancel, onDelete }: { name: string; canCancel: boolean; onCancel: () => void; onDelete: () => void }) {
  const [menu, setMenu] = useState<{ top: number; left: number } | null>(null);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    document.addEventListener("keydown", esc);
    return () => { window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); document.removeEventListener("keydown", esc); };
  }, [menu]);
  const n = canCancel ? 2 : 1;
  const h = n * 36 + 8 + (n - 1) * 2;
  const pick = (fn: () => void) => () => { setMenu(null); fn(); };
  return (
    <>
      <button type="button" className="adm2-more" aria-label={`Options for ${name}'s record`} title="Options" aria-haspopup="menu" aria-expanded={!!menu}
        onClick={(e) => {
          if (menu) { setMenu(null); return; }
          const r = e.currentTarget.getBoundingClientRect();
          setMenu({ top: r.bottom + h + 6 > window.innerHeight ? r.top - h - 6 : r.bottom + 6, left: Math.max(8, r.right - 200) });
        }}>
        {DOTS}
      </button>
      {menu && createPortal(
        <>
          <div onClick={() => setMenu(null)} style={{ position: "fixed", inset: 0, zIndex: 79 }} />
          <div role="menu" aria-label={`Options for ${name}'s record`} className="adm2-menu" style={{ top: menu.top, left: menu.left, width: 200 }}>
            {canCancel && (
              <button type="button" role="menuitem" onClick={pick(onCancel)}>
                <span className="adm2-menu-ico">{X16}</span>
                <span className="adm2-menu-txt"><span>Cancel request</span></span>
              </button>
            )}
            <button type="button" role="menuitem" className="rda-menu-danger" onClick={pick(onDelete)}>
              <span className="adm2-menu-ico">{TRASH16}</span>
              <span className="adm2-menu-txt"><span>Delete</span></span>
            </button>
          </div>
        </>,
        document.body
      )}
    </>
  );
}

const FILTER_ICON = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 5h18l-7 8.5V19l-4 2v-7.5z" /></svg>;

/**
 * One filter button in the card header. It opens a floating panel (a bottom
 * sheet on a phone) with Employee, Type and Status; a count on the button
 * says how many filters are on.
 */
function RecordFilters({ people, personId, onPerson, types, onTypes, status, onStatus }: {
  people: PersonOption[];
  personId: string | null; onPerson: (id: string | null) => void;
  types: LeaveType[]; onTypes: (v: LeaveType[]) => void;
  status: LeaveStatus | "ALL"; onStatus: (s: LeaveStatus | "ALL") => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const btnRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (!open) setQ(""); }, [open]);
  const everyType = types.length === ALL_TYPES.length;
  const active = (personId ? 1 : 0) + (everyType ? 0 : 1) + (status === "ALL" ? 0 : 1);
  const query = q.trim().toLowerCase();
  const shown = query ? people.filter((p) => p.label.toLowerCase().includes(query)) : people;
  const toggleType = (t: LeaveType) => onTypes(types.includes(t) ? types.filter((x) => x !== t) : [...types, t]);
  const clear = () => { onPerson(null); onTypes(ALL_TYPES); onStatus("ALL"); };
  return (
    <>
      <button ref={btnRef} type="button" className={`pg-btn rda-sq rda-filter-btn${open ? " is-on" : ""}`} aria-haspopup="dialog" aria-expanded={open}
        aria-label={active ? `Filters (${active} on)` : "Filters"} title="Filters" onClick={() => setOpen((o) => !o)}>
        {FILTER_ICON}
        {active > 0 && <span className="rda-filter-count" aria-hidden="true">{active}</span>}
      </button>
      <Floating anchor={btnRef} open={open} onClose={() => setOpen(false)} align="right" width={360} sheet className="rda-filters" role="dialog" ariaLabel="Filters">
        <div className="rda-filters-head">
          <span className="rda-filters-title">Filters</span>
          <button type="button" className="rda-lnk" disabled={active === 0} onClick={clear}>Clear filters</button>
        </div>

        <div className="rda-filters-sec">
          <div className="rda-filters-label">Employee</div>
          <label className="rda-search rda-filters-search">
            {SEARCH_ICON}
            <input autoComplete="off" spellCheck={false} data-1p-ignore data-lpignore="true" placeholder="Search names" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search employees" />
          </label>
          <div className="rda-filters-list" role="listbox" aria-label="Employee">
            {!query && (
              <button type="button" role="option" aria-selected={personId === null} className={`rda-filters-opt${personId === null ? " on" : ""}`} onClick={() => onPerson(null)}>All employees</button>
            )}
            {shown.length === 0 && <div className="rda-filters-none">No one matches &ldquo;{q}&rdquo;.</div>}
            {shown.map((p) => (
              <button key={p.id} type="button" role="option" aria-selected={personId === p.id} className={`rda-filters-opt${personId === p.id ? " on" : ""}`} onClick={() => onPerson(p.id)}>{p.label}</button>
            ))}
          </div>
        </div>

        <div className="rda-filters-sec">
          <div className="rda-filters-label">Type</div>
          <div className="rda-filters-checks" role="group" aria-label="Type">
            <label className="tl-check-row"><input type="checkbox" checked={everyType} onChange={() => onTypes(everyType ? [] : ALL_TYPES)} />All types</label>
            {ALL_TYPES.map((t) => (
              <label key={t} className="tl-check-row"><input type="checkbox" checked={types.includes(t)} onChange={() => toggleType(t)} />{TYPE_LABEL[t]}</label>
            ))}
          </div>
        </div>

        <div className="rda-filters-sec">
          <div className="rda-filters-label">Status</div>
          <div className="rda-seg" role="group" aria-label="Status">
            {STATUS_FILTERS.map((st) => (
              <button key={st} type="button" className={status === st ? "on" : ""} aria-pressed={status === st} onClick={() => onStatus(st)}>{st === "ALL" ? "Any" : STATUS_LABEL[st]}</button>
            ))}
          </div>
        </div>
      </Floating>
    </>
  );
}

"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import {
  applyLeaveWfhAction,
  myCreditHistoryAction,
  publicHolidayDatesAction,
  type LeaveWfhRow,
  type LeaveBalances,
  type CreditHistoryRow,
} from "@/app/leave-attendance-actions";
import { DatePicker } from "../timeoff/timeoff-client";
import { CreditHistoryTable } from "./credit-history";
import { Floating, CenteredPopup } from "../floating";
import { PersonPhoto } from "../avatar";
import { ConfirmDialog } from "../confirm";
import { Select } from "../ui";
import { TYPE_LABEL, STATUS_LABEL, fmtDay, typeLabelOf, type LeaveType } from "./leave-format";

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const INFO_ICON = (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></svg>
);

/** The rules behind the numbers, one click away. */
function PolicyInfo({ showMl }: { showMl: boolean }) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  return (
    <div className="rda-info">
      <button ref={btnRef} type="button" className={`pg-btn rda-sq${open ? " is-on" : ""}`} onClick={() => setOpen((o) => !o)} aria-label="How leave works" aria-expanded={open} title="How leave works">{INFO_ICON}</button>
      {/* Floats on <body>: the card's overflow used to cut it off. */}
      <Floating anchor={btnRef} open={open} onClose={() => setOpen(false)} align="right" width={340} className="rda-pop" role="dialog" ariaLabel="How leave works">
        <div className="rda-pop-title">How leave works</div>
        <ul>
          <li><b>Earned Leave:</b> 4.5 days credited every quarter (18 a year). It carries forward, but the balance can never go above 30.</li>
          <li><b>Sick Leave:</b> 3 days credited every quarter (12 a year). It resets to zero when a new leave year starts; nothing carries over. A sick leave can&rsquo;t be longer than your Sick Leave balance.</li>
          {showMl && <li><b>Menstrual Leave:</b> 1 day each month. It doesn&rsquo;t build up, and can&rsquo;t sit next to an Earned or Sick Leave day.</li>}
          <li>Your leave year starts on the 1st of the month you joined.</li>
          <li>Only working days count: Sundays and public holidays aren&rsquo;t deducted.</li>
        </ul>
      </Floating>
    </div>
  );
}

/** "Apr 1, 2026 – Mar 31, 2027" -> "Apr 2026 - Mar 2027". */
function yearLabel(s: string): string {
  const m = s.match(/^(\w{3}) \d+, (\d{4})\s*\S\s*(\w{3}) \d+, (\d{4})$/);
  return m ? `${m[1]} ${m[2]} - ${m[3]} ${m[4]}` : s.replace(/\s[–—]\s/g, " - ");
}
/** "Jan 1, 2027" -> "1 Jan". */
function creditDay(s: string): string {
  const m = s.match(/^(\w{3}) (\d+), \d{4}$/);
  return m ? `${m[2]} ${m[1]}` : s;
}

/** "Leave balance" card: what's left per type, how much of what was credited is used, and the next credit. */
export function BalanceCard({ b }: { b: LeaveBalances }) {
  // Credit history opens in a centred popup.
  const [histOpen, setHistOpen] = useState(false);
  const [history, setHistory] = useState<CreditHistoryRow[] | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  function openHistory() {
    setHistOpen(true);
    if (!history) myCreditHistoryAction().then((res) => { if (res.ok) setHistory(res.rows); else setHistoryError(res.message); });
  }
  const head = (sub: string | null, actions: React.ReactNode) => (
    <div className="pg-card-head rda-bal-head">
      <span className="pg-ico" aria-hidden="true">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
      </span>
      <div className="pg-card-titles">
        <h2 id="rda-bal-h" className="pg-card-title">Leave balance</h2>
        {sub && <div className="pg-card-sub">{sub}</div>}
      </div>
      {actions}
    </div>
  );
  if (!b.hasLeaveAccount) {
    return (
      <section className="pg-card" aria-labelledby="rda-bal-h">
        {head(null, null)}
        <p className="pg-empty">Leave accounts (Earned/Sick/Menstrual Leave) are for full-time employees only. You can still apply for Work From Home.</p>
      </section>
    );
  }
  const types = [
    { key: "el", label: "Earned Leaves", available: b.el.available, accrued: b.el.accrued, used: b.el.used },
    { key: "sl", label: "Sick Leaves", available: b.sl.available, accrued: b.sl.accrued, used: b.sl.used },
    ...(b.mlEligible ? [{ key: "ml", label: "Menstrual Leaves", available: b.ml.available, accrued: b.ml.accrued, used: b.ml.used }] : []),
  ];
  const next = b.nextCredit;
  return (
    <section className="pg-card" aria-labelledby="rda-bal-h">
      {head(`Leave year ${yearLabel(b.leaveYearLabel)}`, (
        <div className="rda-bal-acts">
          <button type="button" className={`pg-btn${histOpen ? " is-on" : ""}`} aria-haspopup="dialog" onClick={openHistory}>Credit history</button>
          <PolicyInfo showMl={b.mlEligible} />
        </div>
      ))}

      <div className="rda-types">
        {types.map((t) => {
          const pct = t.accrued > 0 ? Math.min(100, Math.round((t.used / t.accrued) * 100)) : 0;
          return (
            <div key={t.key} className="rda-type">
              <span className="rda-type-n">{t.available}</span>
              <span className="rda-type-label">{t.label} left</span>
              <span className="rda-meter" role="meter" aria-label={`${t.label} used of credited`} aria-valuemin={0} aria-valuemax={t.accrued} aria-valuenow={t.used}>
                <span style={{ width: `${pct}%` }} />
              </span>
              <span className="rda-type-used">{t.used} of {t.accrued} used</span>
            </div>
          );
        })}
      </div>

      {histOpen && (
        <CenteredPopup title="Credit history" wide onClose={() => setHistOpen(false)}>
          <CreditHistoryTable rows={history} error={historyError} />
        </CenteredPopup>
      )}

      {(next || b.lopYear > 0) && (
        <div className="rda-bal-foot">
          {next && <div>Next credit {creditDay(next.dateLabel)}, +{next.el} EL, {next.resetsSick ? "reset, +" : "+"}{next.sl} SL</div>}
          {b.lopYear > 0 && <div>{b.lopYear} unpaid (Loss of Pay) day{b.lopYear === 1 ? "" : "s"} this leave year, from sick leave beyond your Sick and Earned balance.</div>}
        </div>
      )}
    </section>
  );
}

/** Days between two dates (inclusive) that count: everything but Sundays and the given holidays. */
function countDays(from: string, to: string, holidays: string[]): number {
  if (!from || !to || to < from) return 0;
  let n = 0;
  const d = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  for (let i = 0; d <= end && i < 400; i++, d.setUTCDate(d.getUTCDate() + 1)) {
    const iso = d.toISOString().slice(0, 10);
    if (d.getUTCDay() !== 0 && !holidays.includes(iso)) n++;
  }
  return n;
}

const FORM_ICON = (
  <span className="pg-ico" aria-hidden="true">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /></svg>
  </span>
);

export function ApplyForm({ balances, onSubmitted }: { balances: LeaveBalances | null; onSubmitted: () => void }) {
  const [type, setType] = useState<LeaveType>("WFH");
  // Both dates start empty: nothing is assumed until they pick.
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (balances?.hasLeaveAccount) setType((t) => (t === "WFH" ? "EL" : t)); // the common case, once we know they have an account
  }, [balances]);

  // Someone who works from home every day has no Work From Home to ask for.
  const availableTypes: LeaveType[] = (balances?.hasLeaveAccount
    ? (["EL", "SL", ...(balances.mlEligible ? (["ML"] as const) : []), "COMPOFF", "WFH"] as LeaveType[])
    : (["WFH"] as LeaveType[])).filter((t) => !(t === "WFH" && balances?.remote));
  useEffect(() => {
    if (availableTypes.length && !availableTypes.includes(type)) setType(availableTypes[0]);
  }, [availableTypes.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  // Comp off is only for non-working days: Sundays and declared public holidays.
  const [holidays, setHolidays] = useState<string[]>([]);
  useEffect(() => {
    publicHolidayDatesAction().then((r) => { if (r.ok) setHolidays(r.dates); });
  }, []);
  const isNonWorking = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay() === 0 || holidays.includes(iso);
  const isComp = type === "COMPOFF";

  // Leave and WFH start and end on working days: if a date sits on a Sunday or
  // a holiday (today, or one left over from comp off), move it to the next working day.
  const nextWorking = (iso: string) => {
    const d = new Date(`${iso}T00:00:00Z`);
    for (let i = 0; i < 60 && isNonWorking(d.toISOString().slice(0, 10)); i++) d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
  };
  useEffect(() => {
    if (isComp || !startDate) return;
    const s = isNonWorking(startDate) ? nextWorking(startDate) : startDate;
    const e = !endDate ? "" : endDate < s ? s : isNonWorking(endDate) ? nextWorking(endDate) : endDate;
    if (s !== startDate) setStartDate(s);
    if (e !== endDate) setEndDate(e);
  }, [isComp, holidays, startDate, endDate]); // eslint-disable-line react-hooks/exhaustive-deps

  function pickType(t: LeaveType) {
    setType(t);
    setError(null); setOk(null);
    // A working day picked for leave can't be a comp off day: clear it so they pick one.
    if (t === "COMPOFF" && startDate && !isNonWorking(startDate)) { setStartDate(""); setEndDate(""); }
  }

  function submit() {
    setError(null); setOk(null);
    startTransition(async () => {
      const res = await applyLeaveWfhAction({ type, startDate, endDate: isComp ? startDate : endDate, reason });
      if (!res.ok) setError(res.message);
      else { setOk(res.message ?? "Sent."); setReason(""); setStartDate(""); setEndDate(""); onSubmitted(); }
    });
  }

  const head = (
    <div className="pg-card-head">
      {FORM_ICON}
      <div className="pg-card-titles"><h2 id="rda-apply-h" className="pg-card-title">New request</h2></div>
    </div>
  );

  if (balances && availableTypes.length === 0) {
    return (
      <section className="pg-card rda-col-form" aria-labelledby="rda-apply-h">
        {head}
        <p className="pg-empty">You work from home, and leave (Earned, Sick) is for full-time employees, so there&rsquo;s nothing to apply for here.</p>
      </section>
    );
  }

  // "3 days · 8.5 Earned Leaves left" under the dates.
  const datesPicked = !!startDate && (isComp || !!endDate);
  const days = datesPicked ? countDays(startDate, isComp ? startDate : endDate, holidays) : 0;
  const left = type === "EL" ? balances?.el.available : type === "SL" ? balances?.sl.available : type === "ML" ? balances?.ml.available : undefined;
  const leftLabel = type === "EL" ? "Earned Leaves" : type === "SL" ? "Sick Leaves" : "Menstrual Leaves";
  const hint = isComp
    ? "Only Sundays and public holidays can be picked. Once your manager approves, 1 day is added to your Earned Leave."
    // The day count only once both dates are picked.
    : [datesPicked ? `${days} day${days === 1 ? "" : "s"}` : null, left !== undefined ? `${left} ${leftLabel} left` : null].filter(Boolean).join(" · ");

  return (
    <section className="pg-card rda-col-form" aria-labelledby="rda-apply-h">
      {head}
      <div className="rda-form">
        {error && <div className="rda-note is-err" role="alert">{error}</div>}
        {ok && <div className="rda-note is-ok" role="status">{ok}</div>}
        <div className="rda-field">
          <span id="rda-lv-type-l">Type</span>
          <Select id="rda-lv-type" aria-labelledby="rda-lv-type-l" value={type} onChange={(v) => pickType(v as LeaveType)}
            options={availableTypes.map((t) => ({ value: t, label: TYPE_LABEL[t] }))} />
        </div>
        <div className="rda-row">
          <div className="rda-field">
            <label htmlFor="rda-lv-from">{isComp ? "Day you worked" : "From"}</label>
            <DatePicker
              flow quick={false} id="rda-lv-from" value={startDate}
              max={isComp ? todayISO() : undefined}
              isDisabled={isComp ? (iso) => !isNonWorking(iso) : isNonWorking}
              onChange={(v) => { setStartDate(v); if (!endDate || endDate < v) setEndDate(v); }}
            />
          </div>
          {!isComp && (
            <div className="rda-field">
              <label htmlFor="rda-lv-to">To</label>
              <DatePicker flow quick={false} id="rda-lv-to" value={endDate} min={startDate || undefined} align="right" isDisabled={isNonWorking} onChange={(v) => setEndDate(startDate && v < startDate ? startDate : v)} />
            </div>
          )}
        </div>
        {hint && <span className="rda-hint rda-hint-up">{hint}</span>}
        <label className="rda-field" htmlFor="rda-lv-reason">
          Reason (optional)
          <input id="rda-lv-reason" className="rda-input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="A short note for your manager" />
        </label>
        <div>
          <button type="button" className="pg-btn primary" disabled={pending || !datesPicked} onClick={submit}
            title={datesPicked ? undefined : isComp ? "Pick the day you worked first" : "Pick both dates first"}>Send to my manager</button>
        </div>
      </div>
    </section>
  );
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "22 Dec", with the year only when it isn't this year. */
function shortDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MON[m - 1]}${y !== new Date().getFullYear() ? ` ${y}` : ""}`;
}

/** How long after asking you can still cancel your own request (the server holds the same line). */
const SELF_CANCEL_MS = 24 * 60 * 60 * 1000;

/**
 * "My requests": your own requests, newest first. Cancel shows on a pending
 * request for 24 hours after you asked; after that only an admin can cancel
 * it. An approved request can't be cancelled by anyone. The card is as tall
 * as "New request" beside it; the list scrolls inside it under a fixed header.
 */
export function RequestList({ rows, error, onCancel }: { rows: LeaveWfhRow[] | null; error: string | null; onCancel: (id: string) => void }) {
  const n = rows?.length ?? 0;
  const [asking, setAsking] = useState<LeaveWfhRow | null>(null);
  const now = Date.now();
  return (
    <section className="pg-card rda-col-list" aria-labelledby="rda-mine-h">
      <div className="pg-card-head">
        <span className="pg-ico" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 13h5l1.5 3h5L16 13h5M5 5h14l2 8v6H3v-6z" /></svg>
        </span>
        <div className="pg-card-titles">
          <h2 id="rda-mine-h" className="pg-card-title">My requests</h2>
          {rows && <div className="pg-card-sub">{n} request{n === 1 ? "" : "s"}</div>}
        </div>
      </div>
      <div className="rda-mine-scroll">
      {error && <p className="pg-empty rda-err-text" role="alert">{error}</p>}
      {!rows ? (
        <p className="pg-empty">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="pg-empty">Nothing requested yet.</p>
      ) : rows.map((r) => {
        const off = r.status === "DENIED" || r.status === "CANCELLED";
        const dates = r.startDate === r.endDate ? shortDay(r.startDate) : `${shortDay(r.startDate)} - ${shortDay(r.endDate)}`;
        const days = r.days > 0 ? `${r.days} day${r.days === 1 ? "" : "s"}` : null;
        const canCancel = r.status === "PENDING" && now - new Date(r.createdAt).getTime() < SELF_CANCEL_MS;
        // Cancelled by an admin rather than by you: say who.
        const byOther = r.status === "CANCELLED" && !r.cancelledBySelf && r.cancelledByName;
        const meta = [dates, days, r.reason ? `“${r.reason}”` : null].filter(Boolean).join(" · ");
        // Only a note a manager actually wrote; system notes (imports, auto-approval) stay out of the way.
        const note = r.decisionNote && !/^(Earlier Time Off record|Auto-approved)/.test(r.decisionNote) ? r.decisionNote : null;
        return (
          <div key={r.id} className="rda-row-item">
            <span className="rda-row-main">
              <span className={`rda-row-title${off ? " is-off" : ""}`}>{typeLabelOf(r)}</span>
              <span className="rda-row-sub">{meta}</span>
              {note && <span className="rda-row-sub">Note: {note}</span>}
              {byOther && <span className="rda-row-sub">Cancelled by {byOther}</span>}
            </span>
            <span className="rda-row-end">
              {canCancel && (
                <button type="button" className="rda-lnk" onClick={() => setAsking(r)}>Cancel</button>
              )}
              <span className={`rda-pill s-${r.status}`} title={r.status === "PENDING" && !canCancel ? "Only an admin can cancel now" : undefined}>{STATUS_LABEL[r.status] ?? r.status}</span>
            </span>
          </div>
        );
      })}
      </div>
      {asking && (
        <ConfirmDialog
          title="Cancel this request?"
          body={`${typeLabelOf(asking)} · ${asking.startDate === asking.endDate ? shortDay(asking.startDate) : `${shortDay(asking.startDate)} - ${shortDay(asking.endDate)}`}.`}
          confirmLabel="Cancel request"
          cancelLabel="Keep it"
          pendingLabel="Cancelling…"
          onConfirm={() => { onCancel(asking.id); setAsking(null); }}
          onCancel={() => setAsking(null)}
        />
      )}
    </section>
  );
}

export function Approvals({ rows, error, onDecide }: { rows: LeaveWfhRow[] | null; error: string | null; onDecide: (id: string, action: "approve" | "deny") => void }) {
  return (
    <section aria-labelledby="fp-appr-h">
      <div className="fp-sec-head">
        <h2 id="fp-appr-h" className="fl-h">Waiting on you</h2>
        <span className="fl-count">{rows?.length ?? 0}</span>
      </div>
      {error && <div className="fp-error" role="alert" style={{ marginBottom: 8 }}>{error}</div>}
      {!rows ? (
        <p className="fl-empty" style={{ margin: 0 }}>Loading…</p>
      ) : rows.length === 0 ? (
        <p className="fl-empty" style={{ margin: 0 }}>Nothing pending.</p>
      ) : (
        <div>
          {rows.map((r) => {
            const who = r.requesterName || r.requesterEmail || "";
            return (
              <div key={r.id} className="fp-row wrap">
                <span aria-hidden="true" className="fp-avatar" style={{ position: "relative", overflow: "hidden" }}>{(who.trim().charAt(0) || "?").toUpperCase()}<PersonPhoto userId={r.requesterId} /></span>
                <div className="fp-row-main">
                  <span className="fp-row-title">
                    <b>{who}</b><span className="fl-muted"> · </span>{r.startDate === r.endDate ? fmtDay(r.startDate) : `${fmtDay(r.startDate)} - ${fmtDay(r.endDate)}`}
                  </span>
                  <span className="fp-row-meta">{typeLabelOf(r)}</span>
                  {r.reason && <span className="fp-row-quote">&ldquo;{r.reason}&rdquo;</span>}
                </div>
                <div className="fp-row-btns">
                  <button type="button" className="fl-btn ghost" style={{ height: 34, fontSize: 13.5 }} onClick={() => onDecide(r.id, "deny")}>Deny</button>
                  <button type="button" className="fl-btn" style={{ height: 34, fontSize: 13.5 }} onClick={() => onDecide(r.id, "approve")}>Approve</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

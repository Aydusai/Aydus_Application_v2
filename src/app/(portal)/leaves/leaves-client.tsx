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
import { TYPE_LABEL, STATUS_LABEL, fmtDay, typeLabelOf, type LeaveType } from "./leave-format";

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The rules behind the numbers, one click away, like the (i) on Time Off's balance. */
function PolicyInfo({ showMl }: { showMl: boolean }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false); };
    const onEsc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onEsc);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onEsc); };
  }, [open]);
  return (
    <div ref={wrapRef} className="fp-info">
      <button type="button" className="fp-info-btn" onClick={() => setOpen((o) => !o)} aria-label="How leave works" aria-expanded={open} title="How leave works">i</button>
      {open && (
        <div className="fp-pop">
          <div className="fl-h">How leave works</div>
          <ul>
            <li><b>Earned Leave:</b> 4.5 days credited every quarter (18 a year). It carries forward, but the balance can never go above 30.</li>
            <li><b>Sick Leave:</b> 3 days credited every quarter (12 a year). It resets to zero when a new leave year starts; nothing carries over. A sick leave can&rsquo;t be longer than your Sick Leave balance.</li>
            {showMl && <li><b>Menstrual Leave:</b> 1 day each month. It doesn&rsquo;t build up, and can&rsquo;t sit next to an Earned or Sick Leave day.</li>}
            <li>Your leave year starts on the 1st of the month you joined.</li>
            <li>Only working days count: Sundays and public holidays aren&rsquo;t deducted.</li>
          </ul>
        </div>
      )}
    </div>
  );
}

/** Per leave type: what's left, how much has been credited so far, how much is used - the same layout as Time Off's balance. */
export function BalanceCard({ b }: { b: LeaveBalances }) {
  // Credit history opens inside the card (it used to be its own tab).
  const [histOpen, setHistOpen] = useState(false);
  const [history, setHistory] = useState<CreditHistoryRow[] | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  function toggleHistory() {
    setHistOpen((v) => !v);
    if (!history) myCreditHistoryAction().then((res) => { if (res.ok) setHistory(res.rows); else setHistoryError(res.message); });
  }
  if (!b.hasLeaveAccount) {
    return (
      <section className="fp-card" aria-label="Your leave balance">
        <p className="fl-muted" style={{ margin: 0, fontSize: 14 }}>
          Leave accounts (Earned/Sick/Menstrual Leave) are for full-time employees only. You can still apply for Work From Home.
        </p>
      </section>
    );
  }
  const types = [
    {
      key: "el", label: "Earned Leave", available: b.el.available, accrued: b.el.accrued, used: b.el.used,
      extra: [
        ...(b.el.adjusted !== 0 ? ([["Added by admin", b.el.adjusted]] as [string, number][]) : []),
        ...(b.el.compOff > 0 ? ([["Comp off earned", b.el.compOff]] as [string, number][]) : []),
        ...(b.el.lapsed > 0 ? ([["Lapsed at the 30-day cap", b.el.lapsed]] as [string, number][]) : []),
      ],
      note: "Carries forward; never above 30.",
    },
    {
      key: "sl", label: "Sick Leave", available: b.sl.available, accrued: b.sl.accrued, used: b.sl.used,
      extra: b.sl.adjusted !== 0 ? ([["Added by admin", b.sl.adjusted]] as [string, number][]) : [],
      note: "Resets every leave year.",
    },
    ...(b.mlEligible
      ? [{ key: "ml", label: "Menstrual Leave", available: b.ml.available, accrued: b.ml.accrued, used: b.ml.used, extra: [] as [string, number][], note: "1 a month; resets every month." }]
      : []),
  ];
  const next = b.nextCredit;
  return (
    <section className="fp-card" aria-labelledby="fp-bal-h">
      <div className="fp-bal-head">
        <h2 id="fp-bal-h" className="fp-card-title">Leave balance</h2>
        <span className="fp-bal-meta">Leave year {b.leaveYearLabel}</span>
        <button type="button" className="fl-btn ghost sm fp-hist-btn" aria-expanded={histOpen} onClick={toggleHistory}>
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2" /></svg>
          {histOpen ? "Hide history" : "Credit history"}
        </button>
        <PolicyInfo showMl={b.mlEligible} />
      </div>

      <div className="fp-types">
        {types.map((t) => {
          const pct = t.accrued > 0 ? Math.min(100, Math.round((t.used / t.accrued) * 100)) : 0;
          return (
            <div key={t.key} className="fp-type">
              <div>
                <div className="fp-big-n">{t.available}</div>
                <div className="fp-type-label">{t.label} left</div>
              </div>
              <div>
                <div className="fp-meter-head"><span>{t.used} of {t.accrued} used</span><span>{pct}%</span></div>
                <div className="fp-meter" role="meter" aria-label={`${t.label} used of accrued`} aria-valuemin={0} aria-valuemax={t.accrued} aria-valuenow={t.used}>
                  <div style={{ width: `${pct}%` }} />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {next && (
        <p className="fp-next-credit">
          Next credit <b>{next.dateLabel}</b>, <b>+{next.el}</b> EL, <b>{next.resetsSick ? "reset, +" : "+"}{next.sl}</b> SL
        </p>
      )}

      {b.lopYear > 0 && (
        <p style={{ margin: 0, fontSize: 13, color: "#475569" }}>
          <b style={{ fontWeight: 600 }}>{b.lopYear}</b> unpaid (Loss of Pay) day(s) this leave year, from sick leave beyond your Sick and Earned balance.
        </p>
      )}

      {histOpen && (
        <div className="fp-hist" aria-label="Credit history">
          <CreditHistoryTable rows={history} error={historyError} />
        </div>
      )}
    </section>
  );
}

export function ApplyForm({ balances, onSubmitted }: { balances: LeaveBalances | null; onSubmitted: () => void }) {
  const [type, setType] = useState<LeaveType>("WFH");
  const [startDate, setStartDate] = useState(todayISO());
  const [endDate, setEndDate] = useState(todayISO());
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

  function pickType(t: LeaveType) {
    setType(t);
    setError(null); setOk(null);
    if (t === "COMPOFF" && !isNonWorking(startDate)) {
      // Jump to the most recent day they could have worked.
      const d = new Date(`${todayISO()}T00:00:00Z`);
      for (let i = 0; i < 60 && !isNonWorking(d.toISOString().slice(0, 10)); i++) d.setUTCDate(d.getUTCDate() - 1);
      const iso = d.toISOString().slice(0, 10);
      setStartDate(iso); setEndDate(iso);
    }
  }

  function submit() {
    setError(null); setOk(null);
    startTransition(async () => {
      const res = await applyLeaveWfhAction({ type, startDate, endDate: isComp ? startDate : endDate, reason });
      if (!res.ok) setError(res.message);
      else { setOk(res.message ?? "Sent."); setReason(""); onSubmitted(); }
    });
  }

  if (balances && availableTypes.length === 0) {
    return (
      <section className="fp-card" aria-label="New request">
        <p className="fl-muted" style={{ margin: 0, fontSize: 14 }}>You work from home, and leave (Earned, Sick) is for full-time employees, so there&rsquo;s nothing to apply for here.</p>
      </section>
    );
  }

  return (
    <section className="fp-card" aria-labelledby="fp-apply-h">
      <h2 id="fp-apply-h" className="fp-card-title">New request</h2>
      {error && <div className="fp-error" role="alert">{error}</div>}
      {ok && <div className="fp-ok" role="status">{ok}</div>}

      <div>
        <label className="fp-label" htmlFor="fp-lv-type">Type</label>
        <select id="fp-lv-type" className="fl-input" value={type} onChange={(e) => pickType(e.target.value as LeaveType)}>
          {availableTypes.map((t) => (<option key={t} value={t}>{TYPE_LABEL[t]}</option>))}
        </select>
      </div>
      <div className="fp-fields">
        <div>
          <label className="fp-label" htmlFor="fp-lv-from">{isComp ? "Day you worked" : "From"}</label>
          <DatePicker
            flow quick={false} id="fp-lv-from" value={startDate}
            max={isComp ? todayISO() : undefined}
            isDisabled={isComp ? (iso) => !isNonWorking(iso) : undefined}
            onChange={(v) => { setStartDate(v); if (endDate < v) setEndDate(v); }}
          />
        </div>
        {!isComp && (
          <div>
            <label className="fp-label" htmlFor="fp-lv-to">To</label>
            <DatePicker flow quick={false} id="fp-lv-to" value={endDate} min={startDate} align="right" onChange={(v) => setEndDate(v < startDate ? startDate : v)} />
          </div>
        )}
      </div>
      <div>
        <label className="fp-label" htmlFor="fp-lv-reason">Reason <span className="fp-opt">(optional)</span></label>
        <textarea id="fp-lv-reason" className="fl-input" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="A short note for your manager" style={{ minHeight: 84 }} />
      </div>
      <div className="fp-actions">
        <button type="button" className="fl-btn" disabled={pending} onClick={submit}>
          Send to my manager
        </button>
        {type === "SL" && <span className="fp-hint">Can&rsquo;t be longer than your Sick Leave balance.</span>}
        {isComp && <span className="fp-hint">Only Sundays and public holidays can be picked. Once your manager approves, 1 day is added to your Earned Leave.</span>}
      </div>
    </section>
  );
}

/** Your own requests, newest first, with Cancel on the ones still pending. */
export function RequestList({ rows, error, onCancel }: { rows: LeaveWfhRow[] | null; error: string | null; onCancel: (id: string) => void }) {
  return (
    <>
      {error && <div className="fp-error" role="alert" style={{ marginBottom: 8 }}>{error}</div>}
      {!rows ? (
        <p className="fl-empty" style={{ margin: 0 }}>Loading…</p>
      ) : rows.length === 0 ? (
        <p className="fl-empty" style={{ margin: 0 }}>Nothing requested yet.</p>
      ) : (
        <div>
          {rows.map((r) => {
            const off = r.status === "DENIED" || r.status === "CANCELLED";
            const dates = r.startDate === r.endDate ? fmtDay(r.startDate) : `${fmtDay(r.startDate)} – ${fmtDay(r.endDate)}`;
            const days = r.workingDays > 0 ? `${r.workingDays} day${r.workingDays === 1 ? "" : "s"}` : null;
            const meta = [dates, days, r.reason ? `“${r.reason}”` : null].filter(Boolean).join(" · ");
            // Only a note a manager actually wrote; system notes (imports, auto-approval) stay out of the way.
            const note = r.decisionNote && !/^(Earlier Time Off record|Auto-approved)/.test(r.decisionNote) ? r.decisionNote : null;
            return (
              <div key={r.id} className="fp-row fp-req">
                <div className="fp-row-main">
                  <span className={`fp-row-title${off ? " is-off" : ""}`}>{typeLabelOf(r)}</span>
                  <span className="fp-row-meta">{meta}</span>
                  {note && <span className="fp-row-meta">Note: {note}</span>}
                </div>
                <div className="fp-row-end">
                  {r.status === "PENDING" && (
                    <button type="button" className="fp-link-btn" onClick={() => onCancel(r.id)}>Cancel</button>
                  )}
                  <span className="fp-status" data-status={r.status}>{STATUS_LABEL[r.status] ?? r.status}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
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
                <span aria-hidden="true" className="fp-avatar">{(who.trim().charAt(0) || "?").toUpperCase()}</span>
                <div className="fp-row-main">
                  <span className="fp-row-title">
                    <b>{who}</b><span className="fl-muted"> · </span>{r.startDate === r.endDate ? fmtDay(r.startDate) : `${fmtDay(r.startDate)} – ${fmtDay(r.endDate)}`}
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

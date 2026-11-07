"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import {
  applyLeaveWfhAction,
  myLeaveWfhRequestsAction,
  requestsToApproveAction,
  decideLeaveWfhAction,
  cancelLeaveWfhAction,
  myLeaveBalancesAction,
  myCreditHistoryAction,
  publicHolidayDatesAction,
  type LeaveWfhRow,
  type LeaveBalances,
  type CreditHistoryRow,
} from "@/app/leave-attendance-actions";
import { DatePicker } from "../timeoff/timeoff-client";
import { CreditHistoryTable } from "./credit-history";
import { TeamBalances, TeamRecords } from "./team-leaves";
import { TYPE_LABEL, STATUS_LABEL, fmtDay, splitLabel, type LeaveType } from "./leave-format";

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export type LeavesTab = "apply" | "mine" | "history" | "approve" | "team-balances" | "team-records";

export function LeavesClient({ isApprover, isAdmin, initialTab = "apply" }: { isApprover: boolean; isAdmin: boolean; initialTab?: LeavesTab }) {
  const [tab, setTab] = useState<LeavesTab>(initialTab);
  const [balances, setBalances] = useState<LeaveBalances | null>(null);
  // Lists live here so the tabs can show their counts, and the Apply tab
  // its recent requests.
  const [mine, setMine] = useState<LeaveWfhRow[] | null>(null);
  const [mineError, setMineError] = useState<string | null>(null);
  const [toApprove, setToApprove] = useState<LeaveWfhRow[] | null>(null);
  const [approveError, setApproveError] = useState<string | null>(null);
  const [history, setHistory] = useState<CreditHistoryRow[] | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function loadBalances() {
    startTransition(async () => {
      const res = await myLeaveBalancesAction();
      if (res.ok) setBalances(res.balances);
    });
  }
  function loadMine() {
    startTransition(async () => {
      const res = await myLeaveWfhRequestsAction();
      if (res.ok) setMine(res.rows); else setMineError(res.message);
    });
  }
  function loadApprovals() {
    if (!isApprover) return;
    startTransition(async () => {
      const res = await requestsToApproveAction();
      if (res.ok) setToApprove(res.rows); else setApproveError(res.message);
    });
  }
  function loadHistory() {
    startTransition(async () => {
      const res = await myCreditHistoryAction();
      if (res.ok) setHistory(res.rows); else setHistoryError(res.message);
    });
  }
  useEffect(loadBalances, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Fresh lists each time a tab opens.
  useEffect(() => { loadMine(); loadApprovals(); if (tab === "history") loadHistory(); }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps

  function cancel(id: string) {
    startTransition(async () => {
      const res = await cancelLeaveWfhAction(id);
      if (!res.ok) setMineError(res.message); else loadMine();
    });
  }
  function decide(id: string, action: "approve" | "deny") {
    startTransition(async () => {
      const res = await decideLeaveWfhAction(id, action);
      if (!res.ok) setApproveError(res.message); else loadApprovals();
    });
  }

  const tabs: { key: LeavesTab; label: string; count?: number }[] = [
    { key: "apply", label: "Apply" },
    { key: "mine", label: "My requests", count: mine?.length },
    ...(balances?.hasLeaveAccount ? [{ key: "history" as const, label: "Credit history" }] : []),
    ...(isApprover ? [{ key: "approve" as const, label: "Approvals", count: toApprove?.length }] : []),
    // Admin-only. Not rendered for anyone else, and every action behind
    // them refuses non-admins on the server too.
    ...(isAdmin ? [{ key: "team-balances" as const, label: "Team" }] : []),
  ];
  const inTeam = tab === "team-balances" || tab === "team-records";

  return (
    <>
      {balances && <BalanceCard b={balances} />}
      <div className="fl-tabs" role="tablist" aria-label="Leaves and WFH" style={{ marginTop: -6 }}>
        {tabs.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={t.key === "team-balances" ? inTeam : tab === t.key} onClick={() => setTab(t.key === "team-balances" && inTeam ? tab : t.key)}>
            {t.label}
            {!!t.count && <span className="fl-count">{t.count}</span>}
          </button>
        ))}
      </div>
      {tab === "apply" && (
        <ApplyForm balances={balances} onSubmitted={() => { setTab("mine"); loadBalances(); loadMine(); }} />
      )}
      {tab === "mine" && (
        <section aria-labelledby="fp-mine-h">
          <div className="fp-sec-head">
            <h2 id="fp-mine-h" className="fl-h">My requests</h2>
            <span className="fl-count">{mine?.length ?? 0}</span>
            <span className="fp-sec-note">Most recent first</span>
          </div>
          <RequestList rows={mine} error={mineError} onCancel={cancel} />
        </section>
      )}
      {tab === "history" && balances?.hasLeaveAccount && (
        <section aria-labelledby="fp-hist-h">
          <div className="fp-sec-head">
            <h2 id="fp-hist-h" className="fl-h">Credit history</h2>
            <span className="fl-count">{history?.length ?? 0}</span>
            <span className="fp-sec-note">Credits, admin changes and leave taken, newest first</span>
          </div>
          <CreditHistoryTable rows={history} error={historyError} />
        </section>
      )}
      {tab === "approve" && isApprover && (
        <Approvals rows={toApprove} error={approveError} onDecide={decide} />
      )}
      {inTeam && isAdmin && (
        <>
          <div className="fp-seg" role="group" aria-label="Team view" style={{ alignSelf: "flex-start" }}>
            <button type="button" aria-pressed={tab === "team-balances"} onClick={() => setTab("team-balances")}>Balances</button>
            <button type="button" aria-pressed={tab === "team-records"} onClick={() => setTab("team-records")}>Records</button>
          </div>
          {tab === "team-balances" ? <TeamBalances /> : <TeamRecords />}
        </>
      )}
    </>
  );
}

/** The rules behind the numbers, one click away, like the (i) on Time Off's balance. */
function PolicyInfo() {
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
            <li><b>Menstrual Leave:</b> 1 day each month. It doesn&rsquo;t build up, and can&rsquo;t sit next to an Earned or Sick Leave day.</li>
            <li>Your leave year starts on the 1st of the month you joined.</li>
            <li>Only working days count: Sundays and public holidays aren&rsquo;t deducted.</li>
          </ul>
        </div>
      )}
    </div>
  );
}

/** Per leave type: what's left, how much has been credited so far, how much is used - the same layout as Time Off's balance. */
function BalanceCard({ b }: { b: LeaveBalances }) {
  const [open, setOpen] = useState(false);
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
        <button type="button" className="fp-link-btn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? "Hide details" : "Details"}</button>
        <PolicyInfo />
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
              {open && (
                <>
                  <div className="fp-type-rows">
                    <div><span>Accrued till date</span><span>{t.accrued}</span></div>
                    <div><span>Used</span><span>{t.used}</span></div>
                    {t.extra.map(([k, v]) => (<div key={k}><span>{k}</span><span>{v}</span></div>))}
                  </div>
                  <div className="fp-hint">{t.note}</div>
                </>
              )}
            </div>
          );
        })}
      </div>

      {open && <div className="fp-facts">
        <div><div className="fp-fact-n">{next ? next.dateLabel : "-"}</div><div className="fp-fact-l">next quarterly credit</div></div>
        {next && <div><div className="fp-fact-n">+{next.el}</div><div className="fp-fact-l">Earned Leave then</div></div>}
        {next && <div><div className="fp-fact-n">{next.resetsSick ? "reset, +" : "+"}{next.sl}</div><div className="fp-fact-l">Sick Leave then</div></div>}
        <div><div className="fp-fact-n">{b.monthsWorked}</div><div className="fp-fact-l">month{b.monthsWorked === 1 ? "" : "s"} worked</div></div>
      </div>}

      {b.lopYear > 0 && (
        <p style={{ margin: 0, fontSize: 13, color: "#3B3936" }}>
          <b style={{ fontWeight: 600 }}>{b.lopYear}</b> unpaid (Loss of Pay) day(s) this leave year, from sick leave beyond your Sick and Earned balance.
        </p>
      )}
    </section>
  );
}

function ApplyForm({ balances, onSubmitted }: { balances: LeaveBalances | null; onSubmitted: () => void }) {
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

  const availableTypes: LeaveType[] = balances?.hasLeaveAccount
    ? (["EL", "SL", ...(balances.mlEligible ? (["ML"] as const) : []), "COMPOFF", "WFH"] as LeaveType[])
    : ["WFH"];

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
            flow id="fp-lv-from" value={startDate}
            max={isComp ? todayISO() : undefined}
            isDisabled={isComp ? (iso) => !isNonWorking(iso) : undefined}
            onChange={(v) => { setStartDate(v); if (endDate < v) setEndDate(v); }}
          />
        </div>
        {!isComp && (
          <div>
            <label className="fp-label" htmlFor="fp-lv-to">To</label>
            <DatePicker flow id="fp-lv-to" value={endDate} min={startDate} align="right" onChange={(v) => setEndDate(v < startDate ? startDate : v)} />
          </div>
        )}
      </div>
      <div>
        <label className="fp-label" htmlFor="fp-lv-reason">Reason <span className="fp-opt">(optional)</span></label>
        <textarea id="fp-lv-reason" className="fl-input" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="A short note for your manager" style={{ minHeight: 84 }} />
      </div>
      <div className="fp-actions">
        <button type="button" className="fl-btn" disabled={pending} onClick={submit}>
          {type === "ML" ? "Record it" : "Send to my manager"}
        </button>
        {type === "SL" && <span className="fp-hint">Can&rsquo;t be longer than your Sick Leave balance.</span>}
        {isComp && <span className="fp-hint">Only Sundays and public holidays can be picked. Once your manager approves, 1 day is added to your Earned Leave.</span>}
        {type === "ML" && <span className="fp-hint">Menstrual Leave is granted at once; your manager is only notified.</span>}
      </div>
    </section>
  );
}

/** Your own requests, newest first, with Cancel on the ones still pending. */
function RequestList({ rows, error, onCancel }: { rows: LeaveWfhRow[] | null; error: string | null; onCancel: (id: string) => void }) {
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
            const split = splitLabel(r);
            const off = r.status === "DENIED" || r.status === "CANCELLED";
            const desc = [split, r.reason ? `“${r.reason}”` : null].filter(Boolean).join(" · ");
            return (
              <div key={r.id} className="fp-row top">
                <div className="fp-row-main">
                  <span className={`fp-row-title${off ? " is-off" : ""}`}>{TYPE_LABEL[r.type]}</span>
                  <span className="fp-row-quote">{fmtDay(r.startDate)} – {fmtDay(r.endDate)}</span>
                  {desc && <span className="fp-row-meta">{desc}</span>}
                  {r.decisionNote && <span className="fp-row-meta">Manager&rsquo;s note: {r.decisionNote}</span>}
                </div>
                <div className="fp-row-end">
                  <span className="fp-status" data-status={r.status}>{STATUS_LABEL[r.status] ?? r.status}</span>
                  {r.status === "PENDING" && (
                    <button type="button" className="fp-link-btn" onClick={() => onCancel(r.id)}>Cancel request</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

function Approvals({ rows, error, onDecide }: { rows: LeaveWfhRow[] | null; error: string | null; onDecide: (id: string, action: "approve" | "deny") => void }) {
  return (
    <section aria-labelledby="fp-appr-h">
      <div className="fp-sec-head">
        <h2 id="fp-appr-h" className="fl-h">Waiting on you</h2>
        <span className="fl-count">{rows?.length ?? 0}</span>
        <span className="fp-sec-note">Menstrual Leave isn&rsquo;t here: it&rsquo;s granted at once and you&rsquo;re only notified.</span>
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
                    <b>{who}</b><span className="fl-muted"> · </span>{fmtDay(r.startDate)} – {fmtDay(r.endDate)}
                  </span>
                  <span className="fp-row-meta">{TYPE_LABEL[r.type]}</span>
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

"use client";

import { useEffect, useState, useTransition } from "react";
import {
  applyLeaveWfhAction,
  myLeaveWfhRequestsAction,
  requestsToApproveAction,
  decideLeaveWfhAction,
  cancelLeaveWfhAction,
  myLeaveBalancesAction,
  type LeaveWfhRow,
  type LeaveBalances,
} from "@/app/leave-attendance-actions";
import { DatePicker } from "../timeoff/timeoff-client";

type LeaveType = "EL" | "SL" | "ML" | "WFH";
const TYPE_LABEL: Record<LeaveType, string> = { EL: "Earned Leave", SL: "Sick Leave", ML: "Menstrual Leave", WFH: "Work from home" };

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function fmtDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
}

const STATUS_LABEL: Record<LeaveWfhRow["status"], string> = {
  PENDING: "Pending",
  APPROVED: "Approved",
  DENIED: "Denied",
  CANCELLED: "Cancelled",
};

/** The EL/SL/lopDays breakdown, once a request has been decided - blank before then. */
function splitLabel(r: LeaveWfhRow): string | null {
  const parts = [
    r.elDays > 0 ? `${r.elDays} EL` : null,
    r.slDays > 0 ? `${r.slDays} SL` : null,
    r.mlDays > 0 ? `${r.mlDays} ML` : null,
    r.lopDays > 0 ? `${r.lopDays} unpaid (LOP)` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" + ") : null;
}

type Tab = "apply" | "mine" | "approve";

export function LeavesClient({ isApprover }: { isApprover: boolean }) {
  const [tab, setTab] = useState<Tab>("apply");
  const [balances, setBalances] = useState<LeaveBalances | null>(null);
  // Both lists live here so the tabs can show their counts, and the Apply tab
  // its recent requests.
  const [mine, setMine] = useState<LeaveWfhRow[] | null>(null);
  const [mineError, setMineError] = useState<string | null>(null);
  const [toApprove, setToApprove] = useState<LeaveWfhRow[] | null>(null);
  const [approveError, setApproveError] = useState<string | null>(null);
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
  useEffect(loadBalances, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Fresh lists each time a tab opens, as when each tab loaded its own.
  useEffect(() => { loadMine(); loadApprovals(); }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps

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

  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: "apply", label: "Apply" },
    { key: "mine", label: "My requests", count: mine?.length },
    ...(isApprover ? [{ key: "approve" as const, label: "Approvals", count: toApprove?.length }] : []),
  ];

  return (
    <>
      {balances && <BalanceCard b={balances} />}
      <div className="fl-tabs" role="tablist" aria-label="Leaves and WFH" style={{ marginTop: -6 }}>
        {tabs.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}>
            {t.label}
            {!!t.count && <span className="fl-count">{t.count}</span>}
          </button>
        ))}
      </div>
      {tab === "apply" && (
        <div className="fp-split">
          <ApplyForm balances={balances} onSubmitted={() => { setTab("mine"); loadBalances(); }} />
          <section aria-labelledby="fp-recent-h">
            <div className="fp-sec-head">
              <h2 id="fp-recent-h" className="fl-h">Recent requests</h2>
              {!!mine?.length && (
                <button type="button" className="fp-sec-note" onClick={() => setTab("mine")}>See all</button>
              )}
            </div>
            <RequestList rows={mine?.slice(0, 4) ?? null} error={mineError} onCancel={cancel} />
          </section>
        </div>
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
      {tab === "approve" && isApprover && (
        <Approvals rows={toApprove} error={approveError} onDecide={decide} />
      )}
    </>
  );
}

/** Per leave type: what's left, what's been credited so far, and what's been used. */
function BalanceCard({ b }: { b: LeaveBalances }) {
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
      label: "Earned Leave",
      available: b.el.available,
      rows: [
        ["Accrued till date", b.el.accrued],
        ["Used", b.el.used],
        ...(b.el.adjusted !== 0 ? ([["Included: added by admin", b.el.adjusted]] as [string, number][]) : []),
        ...(b.el.lapsed > 0 ? ([["Lapsed (30-day cap)", b.el.lapsed]] as [string, number][]) : []),
      ] as [string, number][],
      note: "Carries forward; capped at 30.",
    },
    {
      label: "Sick Leave",
      available: b.sl.available,
      rows: [["Accrued this leave year", b.sl.accrued], ["Used this leave year", b.sl.used], ...(b.sl.adjusted !== 0 ? ([["Included: added by admin", b.sl.adjusted]] as [string, number][]) : [])] as [string, number][],
      note: "Resets every leave year.",
    },
    ...(b.mlEligible
      ? [{
          label: "Menstrual Leave",
          available: b.ml.available,
          rows: [["Credited this month", b.ml.accrued], ["Used this month", b.ml.used]] as [string, number][],
          note: "Resets every month.",
        }]
      : []),
  ];
  return (
    <section className="fp-card" aria-labelledby="fp-bal-h">
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: 10 }}>
        <h2 id="fp-bal-h" className="fp-card-title" style={{ flex: 1 }}>Your leave balance</h2>
        <span className="fp-hint">Leave year {b.leaveYearLabel}</span>
      </div>
      <div className="fp-types">
        {types.map((t) => (
          <div key={t.label} className="fp-type">
            <div>
              <div className="fp-big-n">{t.available}</div>
              <div className="fp-type-label">{t.label} left</div>
            </div>
            <div className="fp-type-rows">
              {t.rows.map(([k, v]) => (
                <div key={k}><span>{k}</span><span>{v}</span></div>
              ))}
            </div>
            <div className="fp-hint">{t.note}</div>
          </div>
        ))}
      </div>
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
    ? (["EL", "SL", ...(balances.mlEligible ? (["ML"] as const) : []), "WFH"] as LeaveType[])
    : ["WFH"];

  function submit() {
    setError(null); setOk(null);
    startTransition(async () => {
      const res = await applyLeaveWfhAction({ type, startDate, endDate, reason });
      if (!res.ok) setError(res.message);
      else { setOk(res.message ?? "Sent."); setReason(""); onSubmitted(); }
    });
  }

  return (
    <section className="fp-card" aria-labelledby="fp-apply-h">
      <h2 id="fp-apply-h" className="fp-card-title">New request</h2>
      {error && <div className="fp-error" role="alert">{error}</div>}
      {ok && <div className="fp-ok" role="status">{ok}</div>}

      <div role="group" aria-labelledby="fp-type-l">
        <span id="fp-type-l" className="fp-label">Type</span>
        <div className="fp-seg">
          {availableTypes.map((t) => (
            <button key={t} type="button" aria-pressed={type === t} onClick={() => setType(t)}>
              {TYPE_LABEL[t]}
            </button>
          ))}
        </div>
      </div>
      <div className="fp-fields">
        <div>
          <label className="fp-label" htmlFor="fp-lv-from">From</label>
          <DatePicker flow id="fp-lv-from" value={startDate} onChange={(v) => { setStartDate(v); if (endDate < v) setEndDate(v); }} />
        </div>
        <div>
          <label className="fp-label" htmlFor="fp-lv-to">To</label>
          <DatePicker flow id="fp-lv-to" value={endDate} min={startDate} align="right" onChange={(v) => setEndDate(v < startDate ? startDate : v)} />
        </div>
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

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

const STATUS_BADGE: Record<LeaveWfhRow["status"], string> = {
  PENDING: "badge-warn",
  APPROVED: "badge-ok",
  DENIED: "badge-err",
  CANCELLED: "",
};

/** The EL/SL/lopDays breakdown, once a request has been decided — blank before then. */
function splitLabel(r: LeaveWfhRow): string | null {
  const parts = [
    r.elDays > 0 ? `${r.elDays} EL` : null,
    r.slDays > 0 ? `${r.slDays} SL` : null,
    r.mlDays > 0 ? `${r.mlDays} ML` : null,
    r.lopDays > 0 ? `${r.lopDays} unpaid (LOP)` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" + ") : null;
}

export function LeavesClient({ isApprover }: { isApprover: boolean }) {
  const [tab, setTab] = useState<"apply" | "mine" | "approve">("apply");
  const [balances, setBalances] = useState<LeaveBalances | null>(null);
  const [, startTransition] = useTransition();

  function loadBalances() {
    startTransition(async () => {
      const res = await myLeaveBalancesAction();
      if (res.ok) setBalances(res.balances);
    });
  }
  useEffect(loadBalances, []); // eslint-disable-line react-hooks/exhaustive-deps

  const tabs = [
    { key: "apply" as const, label: "Apply" },
    { key: "mine" as const, label: "My requests" },
    ...(isApprover ? [{ key: "approve" as const, label: "Approvals" }] : []),
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {balances && <BalanceCard b={balances} />}
      <nav className="studio-tabs" aria-label="Leaves & WFH" style={{ width: "fit-content" }}>
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            className={`studio-tab${tab === t.key ? " is-active" : ""}`}
            style={{ border: "none", cursor: "pointer", font: "inherit" }}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </nav>
      {tab === "apply" && <ApplyForm balances={balances} onSubmitted={() => { setTab("mine"); loadBalances(); }} />}
      {tab === "mine" && <MyRequests />}
      {tab === "approve" && isApprover && <Approvals />}
    </div>
  );
}

/** Same visual language as the old Time Off module's "Leave balance" panel — a tinted card with big headline numbers — but per leave type: what's left, what's been credited so far, and what's been used. */
function BalanceCard({ b }: { b: LeaveBalances }) {
  if (!b.hasLeaveAccount) {
    return (
      <div style={{ background: "var(--studio-blue-tint)", borderRadius: 22, padding: "18px 24px", boxSizing: "border-box" }}>
        <p style={{ margin: 0, fontSize: 14, color: "#3A3F4F" }}>
          Leave accounts (Earned/Sick/Menstrual Leave) are for full-time employees only — you can still apply for Work From Home.
        </p>
      </div>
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
    <div style={{ background: "var(--studio-blue-tint)", borderRadius: 22, padding: "22px 24px", boxSizing: "border-box" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
        <h2 style={{ margin: 0, fontFamily: "var(--font-studio-display)", fontWeight: 700, fontSize: 21, letterSpacing: "-0.01em" }}>
          Your leave balance
        </h2>
        <span style={{ fontSize: 12.5, color: "#3A3F4F", fontWeight: 500, textAlign: "right", lineHeight: 1.45 }}>
          Leave year {b.leaveYearLabel}
        </span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 12 }}>
        {types.map((t) => (
          <div key={t.label} style={{ background: "rgba(255,255,255,.75)", borderRadius: 16, padding: "14px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
            <div>
              <div style={{ fontFamily: "var(--font-studio-display)", fontSize: 40, fontWeight: 800, lineHeight: 1, letterSpacing: "-.02em" }}>
                {t.available}
              </div>
              <div style={{ fontSize: 13, color: "#3A3F4F", marginTop: 6 }}>{t.label} left</div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4, borderTop: "1px solid rgba(20,22,31,.08)", paddingTop: 8 }}>
              {t.rows.map(([k, v]) => (
                <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 13 }}>
                  <span style={{ color: "#3A3F4F" }}>{k}</span>
                  <strong>{v}</strong>
                </div>
              ))}
            </div>
            <div style={{ fontSize: 12, color: "#555B6E" }}>{t.note}</div>
          </div>
        ))}
      </div>
      {b.lopYear > 0 && (
        <p style={{ margin: "12px 0 0", fontSize: 13, color: "#8A3A0E" }}>
          {b.lopYear} unpaid (Loss of Pay) day(s) this leave year, from sick leave beyond your Sick and Earned balance.
        </p>
      )}
    </div>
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
    <section className="studio-card" style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 520 }}>
      <h2 className="studio-card-title">Apply</h2>
      {error && <div className="badge badge-err" style={{ width: "fit-content" }}>{error}</div>}
      {ok && <div className="badge badge-ok" style={{ width: "fit-content" }}>{ok}</div>}

      <div>
        <label className="studio-label">Type</label>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {availableTypes.map((t) => (
            <button key={t} type="button" className={`badge ${type === t ? "badge-ok" : ""}`} style={{ cursor: "pointer", border: "1px solid var(--line)" }} onClick={() => setType(t)}>
              {TYPE_LABEL[t]}
            </button>
          ))}
        </div>
        {type === "EL" && <p style={{ fontSize: 12.5, color: "var(--soft)", margin: "6px 0 0" }}>Needs at least 14 days' notice.</p>}
        {type === "SL" && <p style={{ fontSize: 12.5, color: "var(--soft)", margin: "6px 0 0" }}>If it's longer than your Sick Leave balance, the rest comes out of Earned Leave, then counts as unpaid.</p>}
        {type === "ML" && <p style={{ fontSize: 12.5, color: "var(--soft)", margin: "6px 0 0" }}>Granted instantly — your manager is just notified, no approval needed.</p>}
      </div>
      <div style={{ display: "flex", gap: 12 }}>
        <div style={{ flex: 1 }}>
          <label className="studio-label">From</label>
          <input type="date" className="studio-input" value={startDate} onChange={(e) => { setStartDate(e.target.value); if (endDate < e.target.value) setEndDate(e.target.value); }} />
        </div>
        <div style={{ flex: 1 }}>
          <label className="studio-label">To</label>
          <input type="date" className="studio-input" value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value < startDate ? startDate : e.target.value)} />
        </div>
      </div>
      <div>
        <label className="studio-label">Reason (optional)</label>
        <textarea className="studio-input" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} style={{ resize: "vertical" }} />
      </div>
      <button type="button" className="btn" disabled={pending} onClick={submit}>
        {type === "ML" ? "Record it" : "Send to my manager"}
      </button>
    </section>
  );
}

function MyRequests() {
  const [rows, setRows] = useState<LeaveWfhRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function load() {
    startTransition(async () => {
      const res = await myLeaveWfhRequestsAction();
      if (res.ok) setRows(res.rows); else setError(res.message);
    });
  }
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps

  function cancel(id: string) {
    startTransition(async () => {
      const res = await cancelLeaveWfhAction(id);
      if (!res.ok) setError(res.message); else load();
    });
  }

  return (
    <section className="studio-card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <h2 className="studio-card-title">My requests</h2>
        <span className="studio-count">{rows?.length ?? 0}</span>
      </div>
      {error && <div className="badge badge-err" style={{ width: "fit-content" }}>{error}</div>}
      {!rows ? (
        <p style={{ fontSize: 15, color: "var(--soft)", margin: 0 }}>Loading…</p>
      ) : rows.length === 0 ? (
        <p style={{ fontSize: 15, color: "var(--soft)", margin: 0 }}>Nothing requested yet.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {rows.map((r) => (
            <div key={r.id} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, padding: "10px 12px", borderRadius: 12, background: "var(--studio-ground)" }}>
              <strong>{TYPE_LABEL[r.type]}</strong>
              <span>{fmtDay(r.startDate)} – {fmtDay(r.endDate)}</span>
              {r.reason && <span style={{ color: "var(--soft)" }}>“{r.reason}”</span>}
              {splitLabel(r) && <span style={{ color: "var(--soft)", fontSize: 13 }}>({splitLabel(r)})</span>}
              <span className={`badge ${STATUS_BADGE[r.status]}`} style={{ marginLeft: "auto" }}>{r.status}</span>
              {r.status === "PENDING" && (
                <button type="button" className="btn btn-ghost" onClick={() => cancel(r.id)}>Cancel</button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Approvals() {
  const [rows, setRows] = useState<LeaveWfhRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function load() {
    startTransition(async () => {
      const res = await requestsToApproveAction();
      if (res.ok) setRows(res.rows); else setError(res.message);
    });
  }
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps

  function decide(id: string, action: "approve" | "deny") {
    startTransition(async () => {
      const res = await decideLeaveWfhAction(id, action);
      if (!res.ok) setError(res.message); else load();
    });
  }

  return (
    <section className="studio-card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <h2 className="studio-card-title">Waiting on you</h2>
        <span className="studio-count">{rows?.length ?? 0}</span>
      </div>
      <p style={{ fontSize: 13, color: "var(--soft)", margin: 0 }}>Menstrual Leave doesn't appear here — it's auto-approved, you're only notified.</p>
      {error && <div className="badge badge-err" style={{ width: "fit-content" }}>{error}</div>}
      {!rows ? (
        <p style={{ fontSize: 15, color: "var(--soft)", margin: 0 }}>Loading…</p>
      ) : rows.length === 0 ? (
        <p style={{ fontSize: 15, color: "var(--soft)", margin: 0 }}>Nothing pending.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {rows.map((r) => (
            <div key={r.id} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, padding: "10px 12px", borderRadius: 12, background: "var(--studio-ground)" }}>
              <strong>{r.requesterName}</strong>
              <span>{TYPE_LABEL[r.type]}</span>
              <span>{fmtDay(r.startDate)} – {fmtDay(r.endDate)}</span>
              {r.reason && <span style={{ color: "var(--soft)" }}>“{r.reason}”</span>}
              <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
                <button type="button" className="btn" onClick={() => decide(r.id, "approve")}>Approve</button>
                <button type="button" className="btn btn-ghost" onClick={() => decide(r.id, "deny")}>Deny</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

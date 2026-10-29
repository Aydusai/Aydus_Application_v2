"use client";

import { useEffect, useState, useTransition } from "react";
import {
  applyLeaveWfhAction,
  myLeaveWfhRequestsAction,
  requestsToApproveAction,
  decideLeaveWfhAction,
  cancelLeaveWfhAction,
  type LeaveWfhRow,
} from "@/app/leave-attendance-actions";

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

export function LeavesClient({ isApprover }: { isApprover: boolean }) {
  const [tab, setTab] = useState<"apply" | "mine" | "approve">("apply");
  const tabs = [
    { key: "apply" as const, label: "Apply" },
    { key: "mine" as const, label: "My requests" },
    ...(isApprover ? [{ key: "approve" as const, label: "Approvals" }] : []),
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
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
      {tab === "apply" && <ApplyForm onSubmitted={() => setTab("mine")} />}
      {tab === "mine" && <MyRequests />}
      {tab === "approve" && isApprover && <Approvals />}
    </div>
  );
}

function ApplyForm({ onSubmitted }: { onSubmitted: () => void }) {
  const [type, setType] = useState<"LEAVE" | "WFH">("LEAVE");
  const [startDate, setStartDate] = useState(todayISO());
  const [endDate, setEndDate] = useState(todayISO());
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit() {
    setError(null); setOk(null);
    startTransition(async () => {
      const res = await applyLeaveWfhAction({ type, startDate, endDate, reason });
      if (!res.ok) setError(res.message);
      else { setOk(res.message ?? "Sent."); setReason(""); onSubmitted(); }
    });
  }

  return (
    <section className="studio-card" style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 480 }}>
      <h2 className="studio-card-title">Apply</h2>
      {error && <div className="badge badge-err" style={{ width: "fit-content" }}>{error}</div>}
      {ok && <div className="badge badge-ok" style={{ width: "fit-content" }}>{ok}</div>}

      <div>
        <label className="studio-label">Type</label>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className={`badge ${type === "LEAVE" ? "badge-ok" : ""}`} style={{ cursor: "pointer", border: "1px solid var(--line)" }} onClick={() => setType("LEAVE")}>Leave</button>
          <button type="button" className={`badge ${type === "WFH" ? "badge-ok" : ""}`} style={{ cursor: "pointer", border: "1px solid var(--line)" }} onClick={() => setType("WFH")}>Work from home</button>
        </div>
      </div>
      <div style={{ display: "flex", gap: 12 }}>
        <div style={{ flex: 1 }}>
          <label className="studio-label">From</label>
          <input type="date" className="studio-input" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </div>
        <div style={{ flex: 1 }}>
          <label className="studio-label">To</label>
          <input type="date" className="studio-input" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </div>
      </div>
      <div>
        <label className="studio-label">Reason (optional)</label>
        <textarea className="studio-input" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} style={{ resize: "vertical" }} />
      </div>
      <button type="button" className="btn" disabled={pending} onClick={submit}>Send to my manager</button>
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
              <strong>{r.type === "WFH" ? "WFH" : "Leave"}</strong>
              <span>{fmtDay(r.startDate)} – {fmtDay(r.endDate)}</span>
              {r.reason && <span style={{ color: "var(--soft)" }}>“{r.reason}”</span>}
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
              <span>{r.type === "WFH" ? "WFH" : "Leave"}</span>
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

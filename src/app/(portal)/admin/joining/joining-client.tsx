"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { SendJoiningLinkButton } from "../admin-client";
import { setNotJoiningAction, setJoinerStartAction } from "./actions";

export type JoinerRow = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  jobTitle: string | null;
  department: string | null;
  startDate: string | null; // YYYY-MM-DD (T)
  dueBy: string | null; // T−7: agreement signed by
  daysToStart: number | null;
  status: "OFFER_ACCEPTED" | "LINK_SENT" | "SUBMITTED" | "CANCELLED";
  linkSentAt: string | null;
  userId: string | null;
  signed: boolean;
  onboarded: boolean;
  note: string | null;
  acceptedAt: string;
};

const fmt = (iso: string | null) => (iso ? new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: iso.length === 10 ? "UTC" : "Asia/Kolkata" }) : "Not set");

/** The step the person is on, in plain words, and how urgent it is. */
function stepOf(r: JoinerRow): { label: string; tone: "grey" | "amber" | "red" | "green" } {
  if (r.status === "CANCELLED") return { label: "Not joining", tone: "grey" };
  if (r.onboarded) return { label: "Onboarded", tone: "green" };
  if (r.status === "SUBMITTED") return { label: r.signed ? "Form filled and signed: onboard them" : "Form filled: onboard them", tone: "green" };
  const late = r.daysToStart !== null && r.daysToStart <= 7;
  if (r.status === "LINK_SENT") return { label: late ? "Link sent, not signed yet (due date passed)" : "Link sent, waiting for them", tone: late ? "red" : "amber" };
  return { label: late ? "Offer accepted: send the link now" : "Offer accepted: send their joining link", tone: late ? "red" : "amber" };
}

const TONE: Record<string, React.CSSProperties> = {
  grey: { background: "#F1F5F9", color: "#475569" },
  amber: { background: "#FEF3C7", color: "#92400E" },
  red: { background: "#FEE2E2", color: "#991B1B" },
  green: { background: "#DCFCE7", color: "#166534" },
};

export function JoiningList({ rows, setup, webhookUrl }: { rows: JoinerRow[]; setup: { webhook: boolean; api: boolean }; webhookUrl: string }) {
  const [showDone, setShowDone] = useState(false);
  const open = rows.filter((r) => r.status !== "CANCELLED" && !r.onboarded);
  const done = rows.filter((r) => r.status === "CANCELLED" || r.onboarded);
  return (
    <div className="pg-body">
      {!setup.webhook && (
        <section className="pg-card" style={{ padding: "16px 20px" }}>
          <h2 className="pg-card-title" style={{ marginBottom: 6 }}>Ashby isn&rsquo;t connected yet</h2>
          <p style={{ fontSize: 13.5, color: "#475569", margin: 0 }}>
            New offers show up here once Ashby is set to tell us. In Ashby, go to Admin › Integrations › Webhooks and add webhooks for
            <b> Offer update</b>, <b>Candidate hire</b> and <b>Offer delete</b>, all to <code style={{ userSelect: "all" }}>{webhookUrl}</code>, with a secret token.
            The same secret then goes into AWS Secrets Manager as <code>ASHBY_WEBHOOK_SECRET</code>.
          </p>
        </section>
      )}
      <section className="pg-card" aria-labelledby="join-h">
        <div className="pg-card-head">
          <div className="pg-card-titles">
            <h2 id="join-h" className="pg-card-title">New joiners</h2>
            <div className="pg-card-sub">{open.length === 1 ? "1 person" : `${open.length} people`} · agreement due a week before they start; access goes out in their last week before joining</div>
          </div>
        </div>
        {open.length === 0 && <p style={{ padding: "16px 20px", fontSize: 13.5, color: "#64748B", margin: 0 }}>Nobody waiting. When someone accepts an offer in Ashby, they appear here.</p>}
        {open.map((r) => <JoinerCard key={r.id} r={r} />)}
      </section>
      {done.length > 0 && (
        <section className="pg-card">
          <div className="pg-card-head">
            <div className="pg-card-titles">
              <button type="button" className="adm2-lnk" onClick={() => setShowDone(!showDone)}>{showDone ? "Hide" : "Show"} onboarded and not joining ({done.length})</button>
            </div>
          </div>
          {showDone && done.map((r) => <JoinerCard key={r.id} r={r} />)}
        </section>
      )}
    </div>
  );
}

function JoinerCard({ r }: { r: JoinerRow }) {
  const router = useRouter();
  const [pending, startT] = useTransition();
  const [err, setErr] = useState("");
  const [editDate, setEditDate] = useState(false);
  const [date, setDate] = useState(r.startDate ?? "");
  const step = stepOf(r);
  const run = (fn: () => Promise<{ ok: boolean; message?: string }>) => startT(async () => {
    setErr("");
    const res = await fn().catch(() => ({ ok: false, message: "Something went wrong. Reload and try again." }));
    if (!res.ok) { setErr(res.message || "Couldn't save."); return; }
    setEditDate(false);
    router.refresh();
  });
  const when = r.daysToStart === null ? "" : r.daysToStart > 1 ? ` (in ${r.daysToStart} days)` : r.daysToStart === 1 ? " (tomorrow)" : r.daysToStart === 0 ? " (today)" : ` (${-r.daysToStart} days ago)`;

  return (
    <div className="adm2-wk" style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
      <span className="adm2-wk-main" style={{ gap: 4 }}>
        <span className="adm2-wk-title" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          {r.name}
          <span style={{ ...TONE[step.tone], fontSize: 12, fontWeight: 500, padding: "2px 8px", borderRadius: 99 }}>{step.label}</span>
        </span>
        <span className="adm2-wk-sub">{[r.jobTitle, r.department, r.email, r.phone].filter(Boolean).join(" · ")}</span>
        <span className="adm2-wk-sub">
          {editDate ? (
            <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
              Starts <input type="date" className="adm2-input" style={{ height: 28, width: 150 }} value={date} onChange={(e) => setDate(e.target.value)} />
              <button type="button" className="pg-btn" disabled={pending || !date} onClick={() => run(() => setJoinerStartAction(r.id, date))}>Save</button>
              <button type="button" className="adm2-lnk" onClick={() => { setEditDate(false); setDate(r.startDate ?? ""); }}>Cancel</button>
            </span>
          ) : (
            <>
              Starts <b>{fmt(r.startDate)}</b>{when}
              {r.dueBy && r.status !== "CANCELLED" && !r.onboarded && <> · agreement due by <b>{fmt(r.dueBy)}</b></>}
              {r.status !== "CANCELLED" && !r.onboarded && <> · <button type="button" className="adm2-lnk" onClick={() => setEditDate(true)}>Change</button></>}
            </>
          )}
        </span>
        <span className="adm2-wk-sub">
          Offer accepted {fmt(r.acceptedAt)}
          {r.linkSentAt && <> · link sent {fmt(r.linkSentAt)}</>}
          {r.note && <> · {r.note}</>}
        </span>
        {err && <span className="adm2-wk-sub" style={{ color: "#B42318" }} role="alert">{err}</span>}
      </span>
      <span style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
        {(r.status === "OFFER_ACCEPTED" || r.status === "LINK_SENT") && r.email && (
          <SendJoiningLinkButton again={r.status === "LINK_SENT"} prefill={{ hireId: r.id, name: r.name, designation: r.jobTitle ?? "", email: r.email }} />
        )}
        {(r.status === "OFFER_ACCEPTED" || r.status === "LINK_SENT") && !r.email && (
          <span className="adm2-wk-sub">Ashby didn&rsquo;t send an email. Use Add a person under Employees.</span>
        )}
        {r.status === "SUBMITTED" && r.userId && (
          <>
            <Link className="pg-btn primary" href="/admin/employees#invites">Onboard</Link>
            <Link className="pg-btn" href={`/admin/employees/${r.userId}`}>Open profile and agreement</Link>
          </>
        )}
        {(r.status === "OFFER_ACCEPTED" || r.status === "LINK_SENT") && (
          <button type="button" className="pg-btn" disabled={pending} onClick={() => run(() => setNotJoiningAction(r.id, true))}>Not joining</button>
        )}
        {r.status === "CANCELLED" && (
          <button type="button" className="pg-btn" disabled={pending} onClick={() => run(() => setNotJoiningAction(r.id, false))}>Joining after all</button>
        )}
      </span>
    </div>
  );
}

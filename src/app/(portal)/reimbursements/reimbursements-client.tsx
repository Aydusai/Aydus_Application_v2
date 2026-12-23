"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { DatePicker } from "../timeoff/timeoff-client";
import { Select, ConfirmDialog } from "../ui";
import { submitClaimAction, withdrawClaimAction, decideClaimAction, sendPayoutAction, markClaimPaidAction } from "./actions";
import { claimPreview, inr, money } from "@/lib/reimbursement";

export type ClaimKind = "REIMBURSEMENT" | "PAYMENT";
export type CategoryOption = { key: string; label: string; rate: number; budget: number | null; limitLabel: string };
export type ClaimRow = {
  id: string;
  kind: ClaimKind;
  person: string;
  personId: string;
  category: string;
  description: string;
  expenseDate: string;
  filedOn: string;
  spend: number;
  claimable: number;
  status: "PENDING" | "APPROVED" | "DENIED";
  statusLabel: string;
  payoutStatus: "READY" | "QUEUED" | "PROCESSING" | "PAID" | "FAILED" | "REVERSED" | null;
  payoutError: string | null;
  payoutUtr: string | null;
  paidOn: string | null;
  decisionNote: string | null;
  decidedBy: string | null;
  edited: boolean;
  files: { id: string; name: string }[];
  hasBank: boolean;
};

const MAX_FILES = 5;
const MAX_MB = 5;
const FILE_TYPES = "image/jpeg,image/png,image/webp,application/pdf";
const PLUS = <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>;
const X_ICON = <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18M6 6l12 12" /></svg>;
const UPLOAD = <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V4M7 9l5-5 5 5M4 20h16" /></svg>;
const CLIP = <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m21.4 11.6-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" /></svg>;

const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
/** "1234.5" → "1,234.5" as the person types; digits and one dot only. */
function groupAmount(raw: string): string {
  const clean = raw.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1");
  const [whole, frac] = clean.split(".");
  const w = whole ? Number(whole).toLocaleString("en-IN") : "";
  return frac !== undefined ? `${w || "0"}.${frac.slice(0, 2)}` : w;
}

function DialogHead({ id, title, onClose }: { id: string; title: string; onClose: () => void }) {
  return (
    <div className="ops-dialog-head" style={{ marginBottom: 18 }}>
      <h3 id={id}>{title}</h3>
      <button type="button" className="ops-x" onClick={onClose} aria-label="Close">{X_ICON}</button>
    </div>
  );
}

// ─── Filing a claim ──────────────────────────────────────────────────

export function NewClaimButton({ kind, categories, usage }: { kind: ClaimKind; categories: CategoryOption[]; usage: Record<string, number> }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="pg-btn primary" onClick={() => setOpen(true)}>
        {PLUS}{kind === "PAYMENT" ? "Request a payment" : "Claim a reimbursement"}
      </button>
      {open && <ClaimDialog kind={kind} categories={categories} usage={usage} onClose={() => setOpen(false)} />}
    </>
  );
}

function ClaimDialog({ kind, categories, usage, onClose }: { kind: ClaimKind; categories: CategoryOption[]; usage: Record<string, number>; onClose: () => void }) {
  const router = useRouter();
  const [cat, setCat] = useState("");
  const [date, setDate] = useState(todayISO());
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [fileErr, setFileErr] = useState("");
  const [tried, setTried] = useState(false);
  const [err, setErr] = useState("");
  const [pending, startT] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  const spend = money(Number(amount.replace(/,/g, "")) || 0);
  const chosen = categories.find((c) => c.key === cat) ?? null;
  // What the company will pay, worked out as they type, with the warning when it's over the limit.
  const preview = useMemo(() => {
    if (kind === "PAYMENT" || !chosen || !(spend > 0) || !date) return null;
    return claimPreview(chosen.key, spend, usage[`${date.slice(0, 7)}|${chosen.key}`] ?? 0);
  }, [kind, chosen, spend, date, usage]);

  const errors = {
    cat: kind === "REIMBURSEMENT" && !cat ? "Please pick a type." : "",
    date: !date ? "Choose the expense date." : date > todayISO() ? "The expense date can't be in the future." : "",
    description: description.trim().length < 3 ? "Say what this was for." : "",
    amount: !(spend > 0) ? "Enter the amount on the invoice." : "",
    files: fileErr || (files.length === 0 ? "Attach the invoice or receipt." : ""),
  };
  const show = (k: keyof typeof errors) => (tried ? errors[k] : "");

  function addFiles(list: FileList | null) {
    if (!list) return;
    const next = [...files];
    for (const f of Array.from(list)) {
      if (!FILE_TYPES.split(",").includes(f.type)) { setFileErr(`${f.name}: attach a JPG, PNG, WebP or PDF.`); return; }
      if (f.size > MAX_MB * 1024 * 1024) { setFileErr(`${f.name} is larger than ${MAX_MB} MB.`); return; }
      if (next.length >= MAX_FILES) { setFileErr(`Attach up to ${MAX_FILES} files.`); break; }
      next.push(f);
    }
    setFileErr("");
    setFiles(next);
    if (fileRef.current) fileRef.current.value = "";
  }

  function submit() {
    setErr(""); setTried(true);
    if (Object.values(errors).some(Boolean)) return;
    const form = new FormData();
    form.set("kind", kind);
    if (kind === "REIMBURSEMENT") form.set("category", cat);
    form.set("expenseDate", date);
    form.set("description", description.trim());
    form.set("amount", String(spend));
    for (const f of files) form.append("files", f);
    startT(async () => {
      try {
        const res = await submitClaimAction(form);
        if (!res.ok) { setErr(res.message || "Couldn't file your claim."); return; }
      } catch {
        setErr("The app was just updated, or the connection dropped. Reload the page and try again.");
        return;
      }
      onClose();
      router.refresh();
    });
  }

  const title = kind === "PAYMENT" ? "Request a payment" : "Claim a reimbursement";
  return (
    <div className="ops-scrim" onClick={pending ? undefined : onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="claim-h" className="ops-dialog clm-dialog" onClick={(e) => e.stopPropagation()}>
        <DialogHead id="claim-h" title={title} onClose={onClose} />
        {err && <div className="ops-alert" role="alert">{err}</div>}
        <div className="ops-fields">
          {kind === "REIMBURSEMENT" && (
            <div>
              <span className="ops-label" id="clm-type-l">Type of reimbursement</span>
              <Select aria-labelledby="clm-type-l" value={cat} placeholder="Please pick a type" className={show("cat") ? "adm2-bad" : ""}
                options={categories.map((c) => ({ value: c.key, label: c.label }))} onChange={setCat} />
              {show("cat") ? <p className="clm-err" role="alert">{show("cat")}</p> : chosen && <p className="clm-hint">{chosen.limitLabel}</p>}
            </div>
          )}
          <div>
            <span className="ops-label">Expense date</span>
            <DatePicker flow value={date} max={todayISO()} onChange={setDate} placeholder="Day / Month / Year" />
            {show("date") && <p className="clm-err" role="alert">{show("date")}</p>}
          </div>
          <label>
            <span className="ops-label">Description</span>
            <textarea className="fl-input" style={{ minHeight: 84 }} value={description} maxLength={2000}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={kind === "PAYMENT" ? "What it was for, and who it was paid to" : "What you bought, e.g. gym membership for December"} />
            {show("description") && <p className="clm-err" role="alert">{show("description")}</p>}
          </label>
          <label>
            <span className="ops-label">Amount (₹, as on the invoice)</span>
            <input className="fl-input" inputMode="decimal" value={amount} placeholder="0" onChange={(e) => setAmount(groupAmount(e.target.value))} />
            {show("amount") && <p className="clm-err" role="alert">{show("amount")}</p>}
          </label>
          {preview && (
            preview.warning
              ? <div className="clm-warn" role="status"><b>Over the limit.</b> {preview.warning}</div>
              : <p className="clm-pay">You&rsquo;ll be reimbursed <b>{inr(preview.claimable)}</b>{chosen && chosen.rate < 1 ? ` (${Math.round(chosen.rate * 100)}% of the bill)` : ""}.
                {preview.remainingBudget !== null && <> {inr(money(preview.remainingBudget - preview.claimable))} left this month after this.</>}</p>
          )}
          {kind === "PAYMENT" && spend > 0 && <p className="clm-pay">Paid in full once approved: <b>{inr(spend)}</b>.</p>}
          <div>
            <span className="ops-label">Supporting images or documents</span>
            <label className={`clm-drop${show("files") ? " is-bad" : ""}`}>
              {UPLOAD}{files.length ? "Add another file" : "Choose files"}
              <input ref={fileRef} type="file" multiple accept={FILE_TYPES} onChange={(e) => addFiles(e.target.files)} aria-label="Supporting files" />
            </label>
            {files.length > 0 && (
              <ul className="clm-files">
                {files.map((f, i) => (
                  <li key={`${f.name}-${i}`}>
                    <span className="clm-file-name">{CLIP}{f.name}</span>
                    <button type="button" className="clm-file-x" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}>{X_ICON}</button>
                  </li>
                ))}
              </ul>
            )}
            {show("files") ? <p className="clm-err" role="alert">{show("files")}</p> : <p className="clm-hint">JPG, PNG, WebP or PDF, up to {MAX_MB} MB each, {MAX_FILES} files at most.</p>}
          </div>
        </div>
        <div className="ops-dialog-foot">
          <button type="button" className="fl-btn ghost" onClick={onClose} disabled={pending}>Cancel</button>
          <button type="button" className="fl-btn" onClick={submit} disabled={pending}>
            {pending ? "Uploading…" : kind === "PAYMENT" ? "Request payment" : "Request reimbursement"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── This month's limits ─────────────────────────────────────────────

export function BudgetMeters({ meters }: { meters: { label: string; budget: number; used: number }[] }) {
  if (meters.length === 0) return null;
  return (
    <section className="pg-card" aria-label="This month's limits">
      <div className="clm-meters">
        {meters.map((m) => {
          const left = Math.max(0, m.budget - m.used);
          const pct = Math.min(100, Math.round((m.used / m.budget) * 100));
          return (
            <div key={m.label} className="clm-meter">
              <div className="clm-meter-top">
                <span className="clm-meter-label">{m.label}</span>
                <span className="clm-meter-left">{inr(left)} left</span>
              </div>
              <div className="clm-bar" role="meter" aria-valuemin={0} aria-valuemax={m.budget} aria-valuenow={m.used} aria-label={`${m.label} used this month`}>
                <span style={{ width: `${pct}%` }} className={pct >= 100 ? "is-full" : ""} />
              </div>
              <div className="clm-meter-sub">{inr(m.used)} of {inr(m.budget)} used this month</div>
            </div>
          );
        })}
        <div className="clm-meter clm-meter-note">
          <span className="clm-meter-label">Others</span>
          <div className="clm-meter-sub">No limit. The full bill is covered once approved.</div>
        </div>
      </div>
    </section>
  );
}

// ─── Status pills and file links ─────────────────────────────────────

function StatusPill({ row }: { row: ClaimRow }) {
  const tone = row.status === "DENIED" || row.payoutStatus === "FAILED" || row.payoutStatus === "REVERSED" ? "t-red"
    : row.status === "PENDING" ? "t-amber"
      : row.payoutStatus === "PAID" ? "t-green" : "";
  return <span className={`ax-pill ${tone}`}>{row.statusLabel}</span>;
}

function Files({ files }: { files: ClaimRow["files"] }) {
  if (files.length === 0) return <span className="soft">-</span>;
  return (
    <span className="clm-links">
      {files.map((f, i) => (
        <a key={f.id} href={`/api/claims/file/${f.id}`} target="_blank" rel="noopener noreferrer" title={f.name}>
          {CLIP}{files.length === 1 ? "View" : `File ${i + 1}`}
        </a>
      ))}
    </span>
  );
}

function useFocus(focus: string | undefined) {
  useEffect(() => {
    if (!focus) return;
    const el = document.getElementById(`claim-${focus}`);
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
    el?.classList.add("clm-flash");
    const t = setTimeout(() => el?.classList.remove("clm-flash"), 2600);
    return () => clearTimeout(t);
  }, [focus]);
}

// ─── The person's own claims ─────────────────────────────────────────

export function MyClaims({ rows, kind, focus }: { rows: ClaimRow[]; kind: ClaimKind; focus?: string }) {
  const router = useRouter();
  const [withdrawing, setWithdrawing] = useState<ClaimRow | null>(null);
  const [err, setErr] = useState("");
  const [pending, startT] = useTransition();
  useFocus(focus);

  function withdraw() {
    if (!withdrawing) return;
    startT(async () => {
      const res = await withdrawClaimAction(withdrawing.id);
      setWithdrawing(null);
      if (!res.ok) setErr(res.message || "Couldn't withdraw it.");
      else router.refresh();
    });
  }

  return (
    <section className="pg-card" aria-labelledby="mine-h">
      <div className="pg-card-head">
        <div className="pg-card-titles">
          <h2 id="mine-h" className="pg-card-title">{kind === "PAYMENT" ? "My payment requests" : "My reimbursements"}</h2>
          <div className="pg-card-sub">{rows.length} {rows.length === 1 ? "claim" : "claims"}</div>
        </div>
      </div>
      {err && <div className="ops-alert" role="alert" style={{ margin: "0 20px 12px" }}>{err}</div>}
      {rows.length === 0 ? (
        <p className="pg-empty">{kind === "PAYMENT" ? "No payment requests yet." : "No reimbursements yet. Claim one with the button at the top."}</p>
      ) : (
        <div className="sb-scroll">
          <table className="sb-t">
            <thead>
              <tr>
                <th scope="col">Expense date</th>
                {kind === "REIMBURSEMENT" && <th scope="col">Type</th>}
                <th scope="col">Description</th>
                <th scope="col" className="clm-num">Bill</th>
                <th scope="col" className="clm-num">To be paid</th>
                <th scope="col">Status</th>
                <th scope="col">Files</th>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} id={`claim-${r.id}`}>
                  <td className="clm-nowrap">{r.expenseDate}</td>
                  {kind === "REIMBURSEMENT" && <td className="clm-nowrap">{r.category}</td>}
                  <td className="clm-desc">
                    {r.description}
                    {r.status === "DENIED" && r.decisionNote && <div className="clm-note">Reason: {r.decisionNote}</div>}
                    {r.status === "APPROVED" && r.edited && <div className="clm-note">The approver changed the amount.</div>}
                    {r.payoutStatus === "PAID" && r.paidOn && <div className="clm-note">Paid {r.paidOn}{r.payoutUtr ? ` · UTR ${r.payoutUtr}` : ""}</div>}
                  </td>
                  <td className="clm-num">{inr(r.spend)}</td>
                  <td className="clm-num">{inr(r.claimable)}</td>
                  <td><StatusPill row={r} /></td>
                  <td><Files files={r.files} /></td>
                  <td className="clm-acts">
                    {r.status === "PENDING" && (
                      <button type="button" className="fl-btn ghost sm" disabled={pending} onClick={() => setWithdrawing(r)}>Withdraw</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {withdrawing && (
        <ConfirmDialog
          title="Withdraw this claim?"
          body={`${withdrawing.description} (${inr(withdrawing.spend)}). Its files are deleted too.`}
          confirmLabel="Withdraw"
          pendingLabel="Withdrawing…"
          pending={pending}
          onConfirm={withdraw}
          onCancel={() => setWithdrawing(null)}
        />
      )}
    </section>
  );
}

// ─── Admins: approvals ───────────────────────────────────────────────

export function ApprovalQueue({ rows, meId, superAdmin, focus }: { rows: ClaimRow[]; meId: string; superAdmin: boolean; focus?: string }) {
  const [deciding, setDeciding] = useState<{ row: ClaimRow; approve: boolean } | null>(null);
  useFocus(focus);
  return (
    <section className="pg-card" aria-labelledby="appr-h">
      <div className="pg-card-head">
        <div className="pg-card-titles">
          <h2 id="appr-h" className="pg-card-title">Waiting for approval</h2>
          <div className="pg-card-sub">{rows.length} {rows.length === 1 ? "claim" : "claims"}</div>
        </div>
      </div>
      {rows.length === 0 ? <p className="pg-empty">Nothing to approve right now.</p> : (
        <div className="sb-scroll">
          <table className="sb-t">
            <thead>
              <tr>
                <th scope="col">Person</th>
                <th scope="col">Type</th>
                <th scope="col">Description</th>
                <th scope="col" className="clm-num">Bill</th>
                <th scope="col" className="clm-num">To pay</th>
                <th scope="col">Files</th>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const own = r.personId === meId && !superAdmin;
                return (
                  <tr key={r.id} id={`claim-${r.id}`}>
                    <td className="clm-nowrap">
                      <div className="clm-strong">{r.person}</div>
                      <div className="clm-sub">Spent {r.expenseDate} · filed {r.filedOn}</div>
                    </td>
                    <td className="clm-nowrap">{r.kind === "PAYMENT" ? "Payment" : r.category}</td>
                    <td className="clm-desc">{r.description}</td>
                    <td className="clm-num">{inr(r.spend)}</td>
                    <td className="clm-num">
                      {inr(r.claimable)}
                      {r.claimable < r.spend && <div className="clm-sub">{r.kind === "PAYMENT" ? "" : "after rate and limit"}</div>}
                    </td>
                    <td><Files files={r.files} /></td>
                    <td className="clm-acts">
                      {own ? <span className="clm-sub">Another admin decides yours</span> : (
                        <>
                          <button type="button" className="fl-btn ghost sm" onClick={() => setDeciding({ row: r, approve: false })}>Deny</button>
                          <button type="button" className="fl-btn sm" onClick={() => setDeciding({ row: r, approve: true })}>Approve</button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {deciding && <DecideDialog row={deciding.row} approve={deciding.approve} onClose={() => setDeciding(null)} />}
    </section>
  );
}

function DecideDialog({ row, approve, onClose }: { row: ClaimRow; approve: boolean; onClose: () => void }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [amount, setAmount] = useState(groupAmount(String(row.claimable)));
  const [err, setErr] = useState("");
  const [pending, startT] = useTransition();

  function go() {
    setErr("");
    if (!approve && note.trim().length < 3) { setErr("Say why it's being denied: they'll see this."); return; }
    const value = money(Number(amount.replace(/,/g, "")) || 0);
    startT(async () => {
      try {
        const res = await decideClaimAction({ id: row.id, approve, note, amount: approve ? value : undefined });
        if (!res.ok) { setErr(res.message || "Couldn't save the decision."); return; }
      } catch {
        setErr("The app was just updated. Reload the page and try again.");
        return;
      }
      onClose();
      router.refresh();
    });
  }

  return (
    <div className="ops-scrim" onClick={pending ? undefined : onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="dec-h" className="ops-dialog" onClick={(e) => e.stopPropagation()}>
        <DialogHead id="dec-h" title={approve ? "Approve this claim" : "Deny this claim"} onClose={onClose} />
        {err && <div className="ops-alert" role="alert">{err}</div>}
        <dl className="clm-dl">
          <dt>Person</dt><dd>{row.person}</dd>
          <dt>Type</dt><dd>{row.kind === "PAYMENT" ? "Payment" : row.category}</dd>
          <dt>Description</dt><dd>{row.description}</dd>
          <dt>Bill</dt><dd>{inr(row.spend)}</dd>
        </dl>
        <div className="ops-fields">
          {approve && (
            <label>
              <span className="ops-label">Amount to pay (₹)</span>
              <input className="fl-input" inputMode="decimal" value={amount} onChange={(e) => setAmount(groupAmount(e.target.value))} />
              <p className="clm-hint">Up to {inr(row.claimable)}. Lower it if only part of the bill should be paid.</p>
            </label>
          )}
          <label>
            <span className="ops-label">{approve ? <>Note <span className="opt">(optional)</span></> : "Reason"}</span>
            <textarea className="fl-input" style={{ minHeight: 70 }} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)}
              placeholder={approve ? "Anything they should know" : "Why it can't be paid. They'll see this."} />
          </label>
        </div>
        <div className="ops-dialog-foot">
          <button type="button" className="fl-btn ghost" onClick={onClose} disabled={pending}>Cancel</button>
          <button type="button" className={`fl-btn${approve ? "" : " danger"}`} onClick={go} disabled={pending}>
            {pending ? "Saving…" : approve ? "Approve" : "Deny"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Admins: payouts ─────────────────────────────────────────────────

export function PayoutQueue({ rows, razorpay }: {
  rows: ClaimRow[];
  razorpay: { connected: boolean; testMode: boolean; webhook: boolean; missing: string[] };
}) {
  const router = useRouter();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [paying, setPaying] = useState<ClaimRow | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [, startT] = useTransition();
  const toPay = rows.filter((r) => r.payoutStatus === "READY" || r.payoutStatus === "FAILED" || r.payoutStatus === null);
  const sent = rows.filter((r) => !toPay.includes(r));

  function send(r: ClaimRow) {
    setNote(null); setBusyId(r.id);
    startT(async () => {
      const res = await sendPayoutAction(r.id).catch(() => ({ ok: false, message: "The app was just updated. Reload the page and try again." }));
      setBusyId(null);
      setNote({ ok: res.ok, text: res.message || (res.ok ? "Sent." : "Couldn't send it.") });
      router.refresh();
    });
  }

  return (
    <>
      <section className="pg-card clm-rz" aria-label="Razorpay connection">
        <div className="clm-rz-row">
          <span className={`clm-dot${razorpay.connected ? " on" : ""}`} aria-hidden="true" />
          <div>
            <div className="clm-strong">
              {razorpay.connected ? `RazorpayX connected${razorpay.testMode ? " (test mode: no real money moves)" : ""}` : "RazorpayX not connected yet"}
            </div>
            <div className="clm-sub">
              {razorpay.connected
                ? razorpay.webhook
                  ? "Approved claims can be sent from here. Their status updates by itself when Razorpay pays them."
                  : "Approved claims can be sent from here. Add the webhook secret too, so Paid shows up by itself."
                : "Approved claims wait here. Pay them however you do today and press Mark paid, or connect Razorpay and send them from here."}
            </div>
          </div>
        </div>
      </section>

      {note && <div className={note.ok ? "clm-ok" : "ops-alert"} role="status">{note.text}</div>}

      <section className="pg-card" aria-labelledby="pay-h">
        <div className="pg-card-head">
          <div className="pg-card-titles">
            <h2 id="pay-h" className="pg-card-title">Ready to pay</h2>
            <div className="pg-card-sub">{toPay.length} {toPay.length === 1 ? "claim" : "claims"} · {inr(money(toPay.reduce((s, r) => s + r.claimable, 0)))}</div>
          </div>
        </div>
        {toPay.length === 0 ? <p className="pg-empty">Nothing waiting to be paid.</p> : (
          <div className="sb-scroll">
            <table className="sb-t">
              <thead>
                <tr>
                  <th scope="col">Person</th>
                  <th scope="col">Type</th>
                  <th scope="col">Description</th>
                  <th scope="col" className="clm-num">Amount</th>
                  <th scope="col">Status</th>
                  <th scope="col"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {toPay.map((r) => (
                  <tr key={r.id} id={`claim-${r.id}`}>
                    <td className="clm-nowrap">
                      <div className="clm-strong">{r.person}</div>
                      <div className="clm-sub">Approved{r.decidedBy ? ` by ${r.decidedBy}` : ""}</div>
                    </td>
                    <td className="clm-nowrap">{r.kind === "PAYMENT" ? "Payment" : r.category}</td>
                    <td className="clm-desc">
                      {r.description}
                      {r.payoutError && <div className="clm-note is-bad">{r.payoutError}</div>}
                      {!r.hasBank && <div className="clm-note is-bad">No bank details on their profile.</div>}
                    </td>
                    <td className="clm-num">{inr(r.claimable)}</td>
                    <td><StatusPill row={r} /></td>
                    <td className="clm-acts">
                      <button type="button" className="fl-btn ghost sm" onClick={() => setPaying(r)}>Mark paid</button>
                      {razorpay.connected && (
                        <button type="button" className="fl-btn sm" disabled={busyId === r.id || !r.hasBank} onClick={() => send(r)}
                          title={r.hasBank ? undefined : "Add their bank details first"}>
                          {busyId === r.id ? "Sending…" : r.payoutStatus === "FAILED" ? "Retry" : "Send to Razorpay"}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="pg-card" aria-labelledby="sent-h">
        <div className="pg-card-head">
          <div className="pg-card-titles">
            <h2 id="sent-h" className="pg-card-title">Sent and paid</h2>
            <div className="pg-card-sub">{sent.length} {sent.length === 1 ? "claim" : "claims"}</div>
          </div>
        </div>
        {sent.length === 0 ? <p className="pg-empty">Nothing sent yet.</p> : (
          <div className="sb-scroll">
            <table className="sb-t">
              <thead>
                <tr>
                  <th scope="col">Person</th>
                  <th scope="col">Description</th>
                  <th scope="col" className="clm-num">Amount</th>
                  <th scope="col">Status</th>
                  <th scope="col">Reference</th>
                </tr>
              </thead>
              <tbody>
                {sent.map((r) => (
                  <tr key={r.id}>
                    <td className="clm-nowrap clm-strong">{r.person}</td>
                    <td className="clm-desc">{r.description}</td>
                    <td className="clm-num">{inr(r.claimable)}</td>
                    <td><StatusPill row={r} />{r.paidOn && <div className="clm-sub">{r.paidOn}</div>}</td>
                    <td className="clm-sub">{r.payoutUtr ? `UTR ${r.payoutUtr}` : "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {paying && <MarkPaidDialog row={paying} onClose={() => setPaying(null)} />}
    </>
  );
}

function MarkPaidDialog({ row, onClose }: { row: ClaimRow; onClose: () => void }) {
  const router = useRouter();
  const [utr, setUtr] = useState("");
  const [err, setErr] = useState("");
  const [pending, startT] = useTransition();
  function go() {
    startT(async () => {
      const res = await markClaimPaidAction({ id: row.id, utr }).catch(() => ({ ok: false, message: "The app was just updated. Reload the page and try again." }));
      if (!res.ok) { setErr(res.message || "Couldn't save it."); return; }
      onClose();
      router.refresh();
    });
  }
  return (
    <div className="ops-scrim" onClick={pending ? undefined : onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="paid-h" className="ops-dialog" onClick={(e) => e.stopPropagation()}>
        <DialogHead id="paid-h" title="Mark as paid" onClose={onClose} />
        {err && <div className="ops-alert" role="alert">{err}</div>}
        <p className="clm-p">{inr(row.claimable)} to {row.person}, paid outside the portal. They get an email saying it&rsquo;s been paid.</p>
        <div className="ops-fields">
          <label>
            <span className="ops-label">Bank reference (UTR) <span className="opt">(optional)</span></span>
            <input className="fl-input" value={utr} maxLength={40} onChange={(e) => setUtr(e.target.value.replace(/[^A-Za-z0-9-]/g, ""))} placeholder="e.g. HDFCN52026122312345" />
          </label>
        </div>
        <div className="ops-dialog-foot">
          <button type="button" className="fl-btn ghost" onClick={onClose} disabled={pending}>Cancel</button>
          <button type="button" className="fl-btn" onClick={go} disabled={pending}>{pending ? "Saving…" : "Mark paid"}</button>
        </div>
      </div>
    </div>
  );
}

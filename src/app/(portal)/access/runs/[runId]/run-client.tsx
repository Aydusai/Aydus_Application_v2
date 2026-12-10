"use client";

// Drives a run: while it's RUNNING, ask the server to do the next step, show
// the result, repeat. Closing the tab just pauses it; reopening resumes.
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { advanceRunAction, resolveStepAction, retryStepAction, cancelRunAction, revealSecretAction, approveRunAction, rejectRunAction } from "@/app/(portal)/access/actions";
import type { RunSnapshot, RunStepView } from "@/lib/access/queries";
import { PHASE_LABEL, fmtWhen } from "@/lib/access/types";
import { Banner, StatusPill, dangerButton } from "@/app/(portal)/access/ui";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type ActRes = { ok: boolean; message?: string; run?: RunSnapshot };

export function RunView({ initial, mayDecide = false }: { initial: RunSnapshot; mayDecide?: boolean }) {
  const router = useRouter();
  const [run, setRun] = useState(initial);
  useEffect(() => { setRun(initial); }, [initial]);
  // While it waits for someone else's approval, check back now and then.
  useEffect(() => {
    if (run.status !== "AWAITING_APPROVAL") return;
    const t = setInterval(() => router.refresh(), 8000);
    return () => clearInterval(t);
  }, [run.status, router]);
  const [error, setError] = useState("");
  const [paused, setPaused] = useState(false);
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const [pending, startT] = useTransition();
  const ticking = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (run.status !== "RUNNING" || paused || ticking.current) return;
    ticking.current = true;
    void (async () => {
      try {
        const retrying = run.steps.some((s) => s.status === "PENDING" && s.error);
        await sleep(retrying ? 2500 : 250);
        const res = await advanceRunAction(run.id);
        if (!mounted.current) return;
        if (res.ok && res.run) setRun(res.run);
        else { setError(res.message ?? "Couldn't continue the run."); setPaused(true); }
      } catch {
        if (mounted.current) { setError("Lost contact with the server. The run is paused, not lost."); setPaused(true); }
      } finally {
        ticking.current = false;
      }
    })();
  }, [run, paused]);

  const act = (fn: () => Promise<ActRes>) =>
    startT(async () => {
      setError("");
      const res = await fn();
      if (!res.ok) { setError(res.message ?? "That didn't work."); return; }
      if (res.run) { setRun(res.run); setPaused(false); }
    });

  const reveal = (id: string) =>
    startT(async () => {
      const res = await revealSecretAction(id);
      if (!res.ok || !res.secret) { setError(res.message ?? "Couldn't reveal it."); return; }
      const secret = res.secret;
      setSecrets((s) => ({ ...s, [id]: secret }));
      setRun((r) => ({ ...r, steps: r.steps.map((x) => (x.id === id ? { ...x, hasSecret: false } : x)) }));
    });

  const phases = Array.from(new Set(run.steps.map((s) => s.phase))).sort((a, b) => a - b);
  const done = run.steps.filter((s) => s.status === "DONE").length;
  const manual = run.steps.filter((s) => s.status === "MANUAL").length;
  const failed = run.steps.filter((s) => s.status === "FAILED").length;
  const open = run.status === "RUNNING" || run.status === "WAITING" || run.status === "AWAITING_APPROVAL";
  const decide = (approve: boolean) =>
    startT(async () => {
      setError("");
      let note = "";
      if (!approve) {
        const n = window.prompt("Turn down this request? Add a note for the person who asked (optional).", "");
        if (n === null) return;
        note = n;
      }
      const res = approve ? await approveRunAction(run.id) : await rejectRunAction(run.id, note);
      if (!res.ok) { setError(res.message ?? "That didn't work."); return; }
      router.refresh();
    });

  return (
    <>
      {error && (
        <Banner kind="err">
          {error}
          {paused && (
            <button type="button" onClick={() => { setError(""); setPaused(false); }} style={{ background: "none", border: 0, cursor: "pointer", padding: 0, marginLeft: 10, fontWeight: 700, color: "inherit", textDecoration: "underline" }}>
              Resume
            </button>
          )}
        </Banner>
      )}

      {run.status === "AWAITING_APPROVAL" && (
        <Banner kind="warn">
          Waiting for approval from {run.person.name}'s manager or an access admin. Nothing has been created yet.
          {mayDecide && (
            <span style={{ display: "inline-flex", gap: 8, marginLeft: 12 }}>
              <button type="button" className="btn" disabled={pending} onClick={() => decide(true)}>Approve</button>
              <button type="button" style={dangerButton} disabled={pending} onClick={() => decide(false)}>Turn down</button>
            </span>
          )}
        </Banner>
      )}
      {run.decidedByEmail && run.status !== "AWAITING_APPROVAL" && (
        <p className="faint" style={{ fontSize: 13, margin: "0 4px" }}>
          {run.status === "REJECTED" ? "Turned down" : "Approved"} by {run.decidedByEmail}{run.decidedAt ? ` · ${fmtWhen(run.decidedAt)}` : ""}{run.decisionNote ? ` · “${run.decisionNote}”` : ""}
        </p>
      )}

      <section className="studio-card" style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <StatusPill status={run.status} />
          {run.dryRun && <span className="badge badge-warn">Dry run: nothing was changed</span>}
          <span className="faint" style={{ fontSize: 13.5 }}>
            Started {fmtWhen(run.startedAt)}{run.startedByEmail ? ` by ${run.startedByEmail}` : ""}{run.finishedAt ? ` · finished ${fmtWhen(run.finishedAt)}` : ""}
          </span>
        </div>
        <div style={{ display: "flex", gap: 14, alignItems: "center", fontSize: 13.5, flexWrap: "wrap" }}>
          <span>{done} of {run.steps.length} done</span>
          {manual > 0 && <span style={{ color: "var(--warn)" }}>{manual} task{manual === 1 ? "" : "s"} open</span>}
          {failed > 0 && <span style={{ color: "var(--err)" }}>{failed} failed</span>}
          {open && (
            <button type="button" style={dangerButton} disabled={pending}
              onClick={() => { if (confirm("Cancel this run? Steps that haven't run are skipped; finished ones stay as they are.")) act(() => cancelRunAction(run.id)); }}>
              Cancel run
            </button>
          )}
        </div>
      </section>

      {phases.map((ph) => (
        <section key={ph} className="studio-card" style={{ padding: "16px 22px 6px" }}>
          <h2 className="studio-card-title" style={{ fontSize: 18, marginBottom: 4 }}>{PHASE_LABEL[ph] ?? `Phase ${ph}`}</h2>
          {run.steps.filter((s) => s.phase === ph).map((s, i) => (
            <StepRow
              key={s.id} step={s} first={i === 0} pending={pending} secret={secrets[s.id]}
              onDone={() => act(() => resolveStepAction(s.id, "DONE"))}
              onWaive={() => act(() => resolveStepAction(s.id, "WAIVED"))}
              onRetry={() => act(() => retryStepAction(s.id))}
              onReveal={() => reveal(s.id)}
            />
          ))}
        </section>
      ))}

      <p className="faint" style={{ fontSize: 13, margin: "0 4px" }}>
        Every step is also written to the audit log. <Link href={`/access/people/${run.person.id}`} className="link">Back to {run.person.name}</Link>
      </p>
    </>
  );
}

function title(s: RunStepView): string {
  if (s.action === "GRANT") return `Give access to ${s.appName}`;
  if (s.action === "REVOKE") return `Remove from ${s.appName}`;
  return s.taskTitle ?? `Follow-up for ${s.appName}`;
}

function StepRow({ step: s, first, pending, secret, onDone, onWaive, onRetry, onReveal }: {
  step: RunStepView; first: boolean; pending: boolean; secret?: string;
  onDone: () => void; onWaive: () => void; onRetry: () => void; onReveal: () => void;
}) {
  return (
    <div style={{ display: "flex", gap: 16, alignItems: "flex-start", justifyContent: "space-between", padding: "13px 0", borderTop: first ? "none" : "1px solid var(--line)", flexWrap: "wrap" }}>
      <div style={{ flex: 1, minWidth: 240 }}>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ fontSize: 15, fontWeight: 600 }}>{title(s)}</span>
          <StatusPill status={s.status} />
          {s.attempts > 1 && <span className="faint" style={{ fontSize: 12.5 }}>attempt {s.attempts}</span>}
        </div>
        {s.message && <div className="faint" style={{ fontSize: 13.5, marginTop: 4, lineHeight: 1.5 }}>{s.message}</div>}
        {s.error && s.status === "PENDING" && <div style={{ fontSize: 13, marginTop: 4, color: "var(--warn)" }}>{s.error}. Retrying.</div>}
        {s.status === "MANUAL" && s.ownerEmail && <div style={{ fontSize: 13, marginTop: 4 }}>Owner: {s.ownerEmail}</div>}
        {s.completedByEmail && <div className="faint" style={{ fontSize: 12.5, marginTop: 4 }}>Closed by {s.completedByEmail}</div>}
        {secret && (
          <div style={{ marginTop: 8, display: "inline-flex", gap: 10, alignItems: "center", background: "var(--studio-mint)", color: "var(--studio-mint-ink)", borderRadius: 999, padding: "6px 8px 6px 14px" }}>
            <code style={{ fontSize: 14 }}>{secret}</code>
            <button type="button" className="adm-ghost" onClick={() => void navigator.clipboard.writeText(secret)}>Copy</button>
            <span style={{ fontSize: 12 }}>Shown once. Pass it on now.</span>
          </div>
        )}
      </div>
      <div style={{ display: "flex", gap: 8, flexShrink: 0, flexWrap: "wrap" }}>
        {s.hasSecret && <button type="button" className="adm-ghost" disabled={pending} onClick={onReveal}>Reveal temporary password</button>}
        {s.status === "MANUAL" && <button type="button" className="btn" disabled={pending} onClick={onDone}>Mark done</button>}
        {s.status === "FAILED" && <button type="button" className="btn" disabled={pending} onClick={onRetry}>Retry</button>}
        {(s.status === "MANUAL" || s.status === "FAILED") && (
          <button type="button" className="btn btn-ghost" disabled={pending}
            onClick={() => { if (confirm("Waive this step? The run can finish without it, and the waiver is logged.")) onWaive(); }}>
            Waive
          </button>
        )}
      </div>
    </div>
  );
}

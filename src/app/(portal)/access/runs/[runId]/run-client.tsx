"use client";

// Drives a run: while it's RUNNING, ask the server to do the next step, show
// the result, repeat. Closing the tab just pauses it; reopening resumes.
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { advanceRunAction, resolveStepAction, retryStepAction, cancelRunAction, revealSecretAction, approveRunAction, rejectRunAction } from "@/app/(portal)/access/actions";
import type { RunSnapshot, RunStepView } from "@/lib/access/queries";
import { PHASE_LABEL } from "@/lib/access/types";
import { Banner, CardHead, Icon, Pill, StatusPill, fmtAfter, fmtAt } from "@/app/(portal)/access/ui";
import { AccessHead } from "@/app/(portal)/access/access-nav";

const PHASE_ICON: Record<number, React.ReactNode> = { 1: Icon.person, 2: Icon.key, 3: Icon.check };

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

  const first = run.person.name.split(/\s+/)[0] || run.person.name;
  const pct = run.steps.length ? Math.round((done / run.steps.length) * 100) : 0;

  return (
    <>
      <AccessHead
        title={`${run.kind === "ONBOARD" ? "Onboarding" : "Offboarding"} ${run.person.name}`}
        subtitle={run.person.email}
        back={{ href: `/access/people/${run.person.id}`, label: `Back to ${first}` }}
        actions={open ? (
          <button type="button" className="pg-btn ax-danger" disabled={pending}
            onClick={() => { if (confirm("Cancel this run? Steps that haven't run are skipped; finished ones stay as they are.")) act(() => cancelRunAction(run.id)); }}>
            Cancel run
          </button>
        ) : undefined}
      />
      <div className="pg-body">
        {error && (
          <Banner kind="err">
            {error}
            {paused && <button type="button" className="ax-lnk" style={{ marginLeft: 10 }} onClick={() => { setError(""); setPaused(false); }}>Resume</button>}
          </Banner>
        )}

        {run.status === "AWAITING_APPROVAL" && (
          <section className="pg-card">
            <div className="ax-wk" style={{ borderTop: 0 }}>
              <span className="ax-wk-main">
                <span className="ax-wk-title">Waiting for approval</span>
                <span className="ax-soft">{run.person.name}&apos;s manager or an access admin needs to approve this. Nothing has been created yet.</span>
              </span>
              {mayDecide && (
                <span className="ax-wk-btns">
                  <button type="button" className="pg-btn" disabled={pending} onClick={() => decide(false)}>Turn down</button>
                  <button type="button" className="pg-btn primary" disabled={pending} onClick={() => decide(true)}>Approve</button>
                </span>
              )}
            </div>
          </section>
        )}

        <section className="pg-card">
          <div className="ax-sum">
            <div className="ax-sum-main">
              <span className="ax-sum-top">
                <StatusPill status={run.status} />
                {run.dryRun && <Pill tone="amber">Dry run: nothing was changed</Pill>}
                <span className="ax-soft">
                  Started {fmtAt(run.startedAt)}{run.startedByEmail ? ` by ${run.startedByEmail}` : ""}{run.finishedAt ? ` · finished ${fmtAfter(run.finishedAt, run.startedAt)}` : ""}
                </span>
              </span>
              <span className="ax-sum-counts">
                <span><b>{done} of {run.steps.length}</b> done</span>
                <span>{manual} task{manual === 1 ? "" : "s"} open</span>
                <span className={failed ? "ax-err-text" : undefined}>{failed} failed</span>
              </span>
              {run.decidedByEmail && run.status !== "AWAITING_APPROVAL" && (
                <span className="ax-soft">
                  {run.status === "REJECTED" ? "Turned down" : "Approved"} by {run.decidedByEmail}{run.decidedAt ? ` · ${fmtAt(run.decidedAt)}` : ""}{run.decisionNote ? ` · "${run.decisionNote}"` : ""}
                </span>
              )}
            </div>
            <span className="ax-bar-wrap">
              <span className="ax-bar"><span style={{ width: `${pct}%` }} /></span>
              <b>{pct}%</b>
            </span>
          </div>
        </section>

        {phases.map((ph) => (
          <section key={ph} className="pg-card">
            <CardHead icon={PHASE_ICON[ph] ?? Icon.check} title={PHASE_LABEL[ph] ?? `Phase ${ph}`} />
            {run.steps.filter((s) => s.phase === ph).map((s) => (
              <StepRow
                key={s.id} step={s} pending={pending} secret={secrets[s.id]}
                onDone={() => act(() => resolveStepAction(s.id, "DONE"))}
                onWaive={() => act(() => resolveStepAction(s.id, "WAIVED"))}
                onRetry={() => act(() => retryStepAction(s.id))}
                onReveal={() => reveal(s.id)}
              />
            ))}
          </section>
        ))}

        <p className="ax-note">
          Every step is also written to the audit log. <Link href={`/access/people/${run.person.id}`} className="ax-lnk">Back to {first}</Link>
        </p>
      </div>
    </>
  );
}

function title(s: RunStepView): string {
  if (s.action === "GRANT") return `Give access to ${s.appName}`;
  if (s.action === "REVOKE") return `Remove from ${s.appName}`;
  return s.taskTitle ?? `Follow-up for ${s.appName}`;
}

function StepRow({ step: s, pending, secret, onDone, onWaive, onRetry, onReveal }: {
  step: RunStepView; pending: boolean; secret?: string;
  onDone: () => void; onWaive: () => void; onRetry: () => void; onReveal: () => void;
}) {
  const sub = [
    s.message,
    s.error && s.status === "PENDING" ? `${s.error}. Retrying.` : s.error && s.status === "FAILED" ? s.error : null,
    s.ownerEmail && (s.status === "MANUAL" || s.completedByEmail) ? `Owner: ${s.ownerEmail}` : null,
    s.completedByEmail ? `Closed by ${s.completedByEmail}` : null,
    s.attempts > 1 ? `attempt ${s.attempts}` : null,
  ].filter(Boolean).join(" · ");
  return (
    <div className="ax-wk is-top">
      <span className="ax-wk-main">
        <span className="ax-wk-line">{title(s)}<StatusPill status={s.status} /></span>
        {sub && <span className="ax-soft">{sub}</span>}
        {secret && (
          <span className="ax-secret">
            <code>{secret}</code>
            <button type="button" className="ax-lnk" onClick={() => void navigator.clipboard.writeText(secret)}>Copy</button>
            <span>Shown once. Pass it on now.</span>
          </span>
        )}
      </span>
      {(s.hasSecret || s.status === "MANUAL" || s.status === "FAILED") && (
        <div className="ax-wk-btns">
          {s.hasSecret && <button type="button" className="pg-btn" disabled={pending} onClick={onReveal}>{Icon.eye}Reveal temporary password</button>}
          {s.status === "FAILED" && <button type="button" className="pg-btn" disabled={pending} onClick={onRetry}>{Icon.retry}Retry</button>}
          {(s.status === "MANUAL" || s.status === "FAILED") && (
            <button type="button" className="pg-btn" disabled={pending}
              onClick={() => { if (confirm("Waive this step? The run can finish without it, and the waiver is logged.")) onWaive(); }}>
              Waive
            </button>
          )}
          {s.status === "MANUAL" && <button type="button" className="pg-btn primary" disabled={pending} onClick={onDone}>Mark done</button>}
        </div>
      )}
    </div>
  );
}

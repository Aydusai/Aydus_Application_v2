"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { setCheckAction, previewRunAction, startRunAction, revokeToolAction } from "@/app/(portal)/access/actions";
import { ConfirmDialog } from "@/app/(portal)/confirm";
import type { PersonAccessData, RunSnapshot } from "@/lib/access/queries";
import { PHASE_LABEL, TIER_LABELS, type PreviewStep, type Tier } from "@/lib/access/types";
import { Banner, CardHead, Field, Icon, Modal, StatusPill, Toggle, fmtDay, plural } from "@/app/(portal)/access/ui";
import { RunPanel } from "./run-panel";

type Dialog = { kind: "ONBOARD" | "OFFBOARD"; steps: PreviewStep[]; blockers: string[] };
type Res = { ok: boolean; message?: string };
const OPEN_RUN = ["AWAITING_APPROVAL", "RUNNING", "WAITING"];
/** A tool they have, or are being given: the ones Remove can take away. */
const LIVE = ["PENDING", "PROVISIONING", "ACTIVE", "MANUAL_PENDING", "REVOKE_FAILED", "MANUAL_REVOKE_PENDING"];

/** The run shown on the page: their latest, or one picked from the earlier list (?run=). */
export type ShownRun = { snapshot: RunSnapshot; mayDecide: boolean; latest: boolean };

export function PersonAccess({ data, run = null }: { data: PersonAccessData; run?: ShownRun | null }) {
  const router = useRouter();
  const [pending, startT] = useTransition();
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [offAll, setOffAll] = useState<PreviewStep[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [removing, setRemoving] = useState<{ appId: string; appName: string } | null>(null);
  const p = data.person;
  const busy = data.runs.some((r) => !r.dryRun && OPEN_RUN.includes(r.status));

  const openPreview = (kind: Dialog["kind"]) =>
    startT(async () => {
      const res = await previewRunAction(p.id, kind);
      if (!res.ok || !res.steps) { setError(res.message ?? "Couldn't build the preview."); return; }
      setError("");
      setDialog({ kind, steps: res.steps, blockers: res.blockers ?? [] });
    });
  const openOffboardAll = () =>
    startT(async () => {
      const res = await previewRunAction(p.id, "OFFBOARD");
      if (!res.ok || !res.steps) { setError(res.message ?? "Couldn't build the preview."); return; }
      setError("");
      setOffAll(res.steps);
    });
  const started = (count: number, kind: Dialog["kind"]) => {
    setDialog(null);
    setOffAll(null);
    setNotice(kind === "OFFBOARD" ? `Offboarding started: removing ${count} ${count === 1 ? "tool" : "tools"}. Progress shows under Last run.` : `Onboarding started: setting up ${count} ${count === 1 ? "tool" : "tools"}. The list below updates as each one is done.`);
    router.refresh();
    // Keep the Tools list fresh while the run works through them.
    [2000, 5000, 10000, 20000, 40000].forEach((ms) => setTimeout(() => router.refresh(), ms));
  };

  return (
    <>
      {error && <Banner kind="err">{error}</Banner>}
      {notice && <Banner kind="ok">{notice}</Banner>}

      <section className="pg-card">
        <CardHead icon={Icon.check} title="Before onboarding" />
        <CheckRow label="Background check complete" at={p.backgroundCheckAt} by={p.backgroundCheckBy} onSave={(on) => setCheckAction(p.id, "background", on)} onSaved={() => router.refresh()} onError={setError} />
        <CheckRow label="Employment agreement signed" at={p.agreementSignedAt} by={p.agreementSignedBy} onSave={(on) => setCheckAction(p.id, "agreement", on)} onSaved={() => router.refresh()} onError={setError} />
        {p.status === "ACTIVE" && data.blockers.length > 0 && (
          <div className="ax-foot">Onboarding unlocks once you: {data.blockers.join(" ")}</div>
        )}
      </section>

      <section className="pg-card">
        <CardHead icon={Icon.key} title="Tools" sub={plural(data.tools.length, "tool")}>
          {(p.status === "ACTIVE" || data.hasLiveAccess) && (
            <div className="ax-wk-btns">
              {data.hasLiveAccess && (
                <button type="button" className="pg-btn ax-danger" disabled={pending || busy} onClick={openOffboardAll}
                  title={busy ? "A run is already in progress for them." : undefined}>
                  Offboard from all tools
                </button>
              )}
              {p.status === "ACTIVE" && <button type="button" className="pg-btn primary" disabled={pending} onClick={() => openPreview("ONBOARD")}>Onboard…</button>}
            </div>
          )}
        </CardHead>
        <div className="sb-scroll ax-scroll">
          <table className="sb-t">
            <thead>
              <tr>
                <th scope="col" style={{ width: "30%" }}>App</th>
                <th scope="col" style={{ width: "24%" }}>Tier</th>
                <th scope="col" style={{ width: "20%" }}>Status</th>
                <th scope="col" style={{ width: "26%" }}>Detail</th>
                <th scope="col" style={{ width: 90 }}><span className="sr-only">Remove</span></th>
              </tr>
            </thead>
            <tbody>
              {data.tools.length === 0 && <tr><td colSpan={5}><span className="ax-none">No tools switched on yet.</span></td></tr>}
              {data.tools.map((t) => (
                <tr key={t.appId}>
                  <td><span className="ax-stack"><span>{t.appName}</span><span className="ax-soft">{t.category}{t.enabled ? "" : " · switched off"}</span></span></td>
                  <td>{TIER_LABELS[t.tier as Tier] ?? t.tier}</td>
                  <td>{t.grant ? <StatusPill status={t.grant.status} /> : <span className="ax-none">Not granted</span>}</td>
                  <td>
                    {t.grant?.lastError ? <span className="ax-err-text">{t.grant.lastError}</span>
                      : t.grant?.grantedAt && t.grant.status === "ACTIVE" ? <span className="ax-soft">Since {fmtDay(t.grant.grantedAt)}{t.grant.level !== t.roleLevel && t.roleLevel ? ` · level differs (${t.grant.level})` : ""}</span>
                      : t.grant?.revokedAt ? <span className="ax-soft">Removed {fmtDay(t.grant.revokedAt)}</span>
                      : "-"}
                  </td>
                  <td className="clm-acts">
                    {t.grant && LIVE.includes(t.grant.status) && (
                      <button type="button" className="pg-btn ax-danger" disabled={pending || busy}
                        title={busy ? "A run is already in progress for them." : `Take ${t.appName} away from ${p.name}`}
                        onClick={() => setRemoving({ appId: t.appId, appName: t.appName })}>Remove</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {removing && (
        <ConfirmDialog
          title={`Remove ${removing.appName} from ${p.name}?`}
          body={`Only ${removing.appName} is taken away. ${p.name} stays active in the portal and keeps every other tool.`}
          confirmLabel={`Remove ${removing.appName}`}
          pending={pending}
          onCancel={() => setRemoving(null)}
          onConfirm={() => startT(async () => {
            const target = removing;
            const res = await revokeToolAction(p.id, target.appId).catch(() => ({ ok: false, message: "Couldn't start that. Reload and try again." }));
            setRemoving(null);
            if (!res.ok) { setError(res.message ?? "Couldn't remove it."); return; }
            setError("");
            setNotice(res.message ?? `Removing ${target.appName}.`);
            router.refresh();
            [2000, 5000, 10000, 20000].forEach((ms) => setTimeout(() => router.refresh(), ms));
          })}
        />
      )}

      {run && <RunPanel key={run.snapshot.id} initial={run.snapshot} mayDecide={run.mayDecide} latest={run.latest} />}
      {data.runs.length > 1 && (
        <div className="ax-run-old" aria-label="Earlier runs">
          <span>Earlier runs:</span>
          {data.runs.filter((r) => r.id !== run?.snapshot.id).slice(0, 8).map((r) => (
            <Link key={r.id} href={`?run=${r.id}#last-run`} scroll={false}>
              {r.kind === "ONBOARD" ? "Onboarding" : "Offboarding"} {fmtDay(r.startedAt)} · {STATUS_WORD[r.status] ?? r.status}
            </Link>
          ))}
        </div>
      )}

      {dialog && (
        <RunDialog
          person={p}
          dialog={dialog}
          onClose={() => setDialog(null)}
          onStarted={(_runId, count, kind) => started(count, kind)}
        />
      )}
      {offAll && (
        <OffboardAllDialog
          person={p}
          steps={offAll}
          onClose={() => setOffAll(null)}
          onPick={() => { const steps = offAll; setOffAll(null); setDialog({ kind: "OFFBOARD", steps, blockers: [] }); }}
          onStarted={(count) => started(count, "OFFBOARD")}
        />
      )}
    </>
  );
}

// Flips the moment it's clicked and saves in the background, instead of
// spinning until the whole page has reloaded. Flips back if the save fails.
function CheckRow({ label, at, by, onSave, onSaved, onError }: {
  label: string; at: string | null; by: string | null; onSave: (on: boolean) => Promise<Res>; onSaved: () => void; onError: (m: string) => void;
}) {
  const [on, setOn] = useState(!!at);
  const [markedAt, setMarkedAt] = useState(at);
  const [markedBy, setMarkedBy] = useState(by);
  const flip = () => {
    const next = !on;
    setOn(next); setMarkedAt(next ? new Date().toISOString() : null); setMarkedBy(null); onError("");
    onSave(next)
      .then((res) => { if (!res.ok) { setOn(!next); setMarkedAt(at); setMarkedBy(by); onError(res.message ?? "Couldn't save that."); } else onSaved(); })
      .catch(() => { setOn(!next); setMarkedAt(at); setMarkedBy(by); onError("Couldn't save that. The app may have just been updated: reload the page and try again."); });
  };
  return (
    <div className="ax-wk">
      <Toggle on={on} label={label} onClick={flip} />
      <span className="ax-wk-main" style={{ gap: 0 }}>
        <span className="ax-wk-title">{label}</span>
        <span className="ax-soft">{on && markedAt ? `Marked ${fmtDay(markedAt)}${markedBy ? ` by ${markedBy}` : ""}` : "Not yet"}</span>
      </span>
    </div>
  );
}

function RunDialog({ person, dialog, onClose, onStarted }: {
  person: PersonAccessData["person"]; dialog: Dialog; onClose: () => void; onStarted: (runId: string, count: number, kind: Dialog["kind"]) => void;
}) {
  const off = dialog.kind === "OFFBOARD";
  const [picked, setPicked] = useState<Set<string>>(() => new Set(dialog.steps.filter((s) => s.required).map((s) => s.appId)));
  // Dry runs aren't offered any more (client, 2026-12-18): every run is real.
  const dryRun = false;
  const [confirmName, setConfirmName] = useState("");
  const [endDate, setEndDate] = useState("");
  const [error, setError] = useState("");
  const [pending, startT] = useTransition();

  const blocked = !off && dialog.blockers.length > 0;
  const nameOk = !off || dryRun || confirmName.trim().toLowerCase() === person.name.trim().toLowerCase();
  const chosen = dialog.steps.filter((s) => picked.has(s.appId));
  const phases = Array.from(new Set(dialog.steps.map((s) => s.phase))).sort((a, b) => a - b);
  const toggle = (appId: string) =>
    setPicked((prev) => { const next = new Set(prev); if (next.has(appId)) next.delete(appId); else next.add(appId); return next; });

  const start = () =>
    startT(async () => {
      let res: Awaited<ReturnType<typeof startRunAction>>;
      try {
        res = await startRunAction({ userId: person.id, kind: dialog.kind, dryRun, appIds: Array.from(picked), endDate: endDate || null, confirmName });
      } catch {
        setError("Couldn't start it. The app may have just been updated: reload the page and try again.");
        return;
      }
      if (!res.ok || !res.runId) { setError(res.message ?? "Couldn't start the run."); return; }
      onStarted(res.runId, chosen.length, dialog.kind);
    });

  return (
    <Modal
      title={off ? `Offboard ${person.name}` : `Onboard ${person.name}`}
      onClose={onClose}
      footer={<>
        <button type="button" className="pg-btn" onClick={onClose}>Cancel</button>
        <button type="button" className={`pg-btn ${off ? "ax-danger-solid" : "primary"}`} disabled={pending || blocked || chosen.length === 0 || !nameOk} onClick={start}>
          {pending ? "Starting…" : off ? `Offboard: ${chosen.length} step${chosen.length === 1 ? "" : "s"}` : `Onboard: ${chosen.length} tool${chosen.length === 1 ? "" : "s"}`}
        </button>
      </>}
    >
      {blocked && <Banner kind="err">Not yet: {dialog.blockers.join(" ")}</Banner>}
      {dialog.steps.length === 0 && <p className="ax-dlg-hint">{off ? "Nothing to revoke." : "Nothing to grant: every tool is already active."}</p>}
      {phases.map((ph) => (
        <div key={ph}>
          <div className="ax-grp">{PHASE_LABEL[ph] ?? `Phase ${ph}`}</div>
          {dialog.steps.filter((s) => s.phase === ph).map((s) => (
            <label key={`${s.appId}-${s.action}`} className={`ax-pick${s.action === "TASK" ? " is-task" : ""}`}>
              {s.action === "TASK"
                ? <span className="ax-pick-gap" />
                : <input type="checkbox" checked={picked.has(s.appId)} onChange={() => toggle(s.appId)} />}
              <span className="ax-stack">
                <span className="ax-wk-title">{s.action === "TASK" ? s.taskTitle : `${s.action === "GRANT" ? "Give" : "Remove"} ${s.appName}${s.action === "GRANT" ? ` · ${s.level}` : ""}`}</span>
                <span className="ax-soft">{s.reason}</span>
              </span>
            </label>
          ))}
        </div>
      ))}
      {off && !dryRun && (
        <div className="ax-grid" style={{ marginTop: 10 }}>
          <Field label="Last working day" hint="Blank means today. They lose portal access when the run starts.">
            <input type="date" className="ax-input" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </Field>
          <Field label={`Type "${person.name}" to confirm`}>
            <input className="ax-input" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} autoComplete="off" spellCheck={false} />
          </Field>
        </div>
      )}
      {!off && !dryRun && (
        <p className="ax-dlg-hint">The tools are set up as soon as you press Onboard, and they get an email listing each tool and how to get into it.</p>
      )}
      {error && <Banner kind="err">{error}</Banner>}
    </Modal>
  );
}

const STATUS_WORD: Record<string, string> = {
  RUNNING: "running", WAITING: "tasks open", AWAITING_APPROVAL: "waiting for approval", COMPLETE: "complete",
  PARTIAL: "partly done", FAILED: "failed", CANCELLED: "cancelled", REJECTED: "turned down",
};

/** "Offboard <name> from all tools?": every live tool comes off in one go, with the follow-up tasks listed. */
function OffboardAllDialog({ person, steps, onClose, onPick, onStarted }: {
  person: PersonAccessData["person"]; steps: PreviewStep[]; onClose: () => void; onPick: () => void; onStarted: (count: number) => void;
}) {
  const [error, setError] = useState("");
  const [pending, startT] = useTransition();
  const revokes = steps.filter((s) => s.action === "REVOKE");
  const tasks = steps.filter((s) => s.action === "TASK");
  const start = () =>
    startT(async () => {
      let res: Awaited<ReturnType<typeof startRunAction>>;
      try {
        // The confirm here stands in for typing their name; the server still checks it.
        res = await startRunAction({ userId: person.id, kind: "OFFBOARD", dryRun: false, appIds: Array.from(new Set(steps.map((s) => s.appId))), endDate: null, confirmName: person.name });
      } catch {
        setError("Couldn't start it. The app may have just been updated: reload the page and try again.");
        return;
      }
      if (!res.ok || !res.runId) { setError(res.message ?? "Couldn't start the offboarding."); return; }
      onStarted(revokes.length);
    });
  return (
    <Modal
      title={`Offboard ${person.name} from all tools?`}
      onClose={onClose}
      footer={<>
        {revokes.length > 1 && <button type="button" className="pg-btn ax-grow" disabled={pending} onClick={onPick}>Pick tools</button>}
        <button type="button" className="pg-btn" onClick={onClose}>Cancel</button>
        <button type="button" className="pg-btn ax-danger-solid" disabled={pending || revokes.length === 0} onClick={start}>
          {pending ? "Starting…" : "Offboard from all tools"}
        </button>
      </>}
    >
      {revokes.length === 0 ? <p className="ax-dlg-hint">Nothing to remove: they have no tools.</p> : (
        <>
          <p className="ax-dlg-hint" style={{ marginTop: 0 }}>{revokes.length === 1 ? "This tool is removed:" : `These ${revokes.length} tools are removed:`}</p>
          <ul className="ax-off-list">
            {revokes.map((s) => <li key={s.appId}>{s.appName}</li>)}
            {tasks.map((s) => <li key={`t-${s.appId}`} className="is-task">Then: {s.taskTitle}</li>)}
          </ul>
          <p className="ax-dlg-hint">{person.status === "ACTIVE" ? "They're marked as exited today and lose portal access straight away. " : ""}Progress shows under Last run on this page.</p>
        </>
      )}
      {error && <Banner kind="err">{error}</Banner>}
    </Modal>
  );
}

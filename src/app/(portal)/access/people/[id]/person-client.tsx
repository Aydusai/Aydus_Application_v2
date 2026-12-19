"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { setCheckAction, previewRunAction, startRunAction } from "@/app/(portal)/access/actions";
import type { PersonAccessData } from "@/lib/access/queries";
import { PHASE_LABEL, TIER_LABELS, type PreviewStep, type Tier } from "@/lib/access/types";
import { Banner, CardHead, Field, Icon, Modal, Pill, StatusPill, Toggle, fmtAt, fmtDay, plural } from "@/app/(portal)/access/ui";

type Dialog = { kind: "ONBOARD" | "OFFBOARD"; steps: PreviewStep[]; blockers: string[] };
type Res = { ok: boolean; message?: string };

export function PersonAccess({ data }: { data: PersonAccessData }) {
  const router = useRouter();
  const [pending, startT] = useTransition();
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState<{ runId: string; text: string } | null>(null);
  const p = data.person;

  const openPreview = (kind: Dialog["kind"]) =>
    startT(async () => {
      const res = await previewRunAction(p.id, kind);
      if (!res.ok || !res.steps) { setError(res.message ?? "Couldn't build the preview."); return; }
      setError("");
      setDialog({ kind, steps: res.steps, blockers: res.blockers ?? [] });
    });

  return (
    <>
      {error && <Banner kind="err">{error}</Banner>}
      {notice && (
        <Banner kind="ok">{notice.text} <Link href={`/access/runs/${notice.runId}`}>See details</Link></Banner>
      )}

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
              {data.hasLiveAccess && <button type="button" className="pg-btn ax-danger" disabled={pending} onClick={() => openPreview("OFFBOARD")}>Offboard…</button>}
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
              </tr>
            </thead>
            <tbody>
              {data.tools.length === 0 && <tr><td colSpan={4}><span className="ax-none">No tools switched on yet.</span></td></tr>}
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
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="pg-card">
        <CardHead icon={Icon.play} title="Runs" sub={plural(data.runs.length, "run")} />
        {data.runs.length === 0 && <div className="ax-empty">No runs yet.</div>}
        {data.runs.map((r) => (
          <Link key={r.id} href={`/access/runs/${r.id}`} className="ax-wk">
            <span className="ax-wk-main">
              <span className="ax-wk-line">{r.kind === "ONBOARD" ? "Onboarding" : "Offboarding"}<StatusPill status={r.status} />{r.dryRun && <Pill tone="amber">Dry run</Pill>}</span>
              <span className="ax-soft">Started {fmtAt(r.startedAt)}{r.startedByEmail ? ` by ${r.startedByEmail}` : ""}</span>
            </span>
            <span className="ax-lnk">Open</span>
          </Link>
        ))}
      </section>

      {dialog && (
        <RunDialog
          person={p}
          dialog={dialog}
          onClose={() => setDialog(null)}
          onStarted={(runId, count, kind) => {
            setDialog(null);
            setNotice({ runId, text: kind === "OFFBOARD" ? `Offboarding started: removing ${count} ${count === 1 ? "tool" : "tools"}.` : `Onboarding started: setting up ${count} ${count === 1 ? "tool" : "tools"}. The list below updates as each one is done.` });
            // Keep the Tools list fresh while the run works through them.
            [2000, 5000, 10000, 20000, 40000].forEach((ms) => setTimeout(() => router.refresh(), ms));
          }}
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

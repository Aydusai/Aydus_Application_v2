"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { setCheckAction, previewRunAction, startRunAction } from "@/app/(portal)/access/actions";
import type { PersonAccessData } from "@/lib/access/queries";
import { PHASE_LABEL, TIER_LABELS, fmtWhen, type PreviewStep, type Tier } from "@/lib/access/types";
import { Banner, Field, Modal, StatusPill, Switch, dangerButton } from "@/app/(portal)/access/ui";

type Dialog = { kind: "ONBOARD" | "OFFBOARD"; steps: PreviewStep[]; blockers: string[] };
type Res = { ok: boolean; message?: string };

export function PersonAccess({ data }: { data: PersonAccessData }) {
  const router = useRouter();
  const [pending, startT] = useTransition();
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState<{ runId: string; text: string } | null>(null);
  const p = data.person;

  const save = (fn: () => Promise<Res>) =>
    startT(async () => {
      const res = await fn();
      if (!res.ok) { setError(res.message ?? "Couldn't save that."); return; }
      setError("");
      router.refresh();
    });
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
        <Banner kind="ok">{notice.text} <Link href={`/access/runs/${notice.runId}`} style={{ fontWeight: 600 }}>See details</Link></Banner>
      )}

      <section className="studio-card adm-card">
        <div className="adm-bar"><h2 className="studio-card-title">Before onboarding</h2></div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 18, marginTop: 16 }}>
          <CheckRow label="Background check complete" at={p.backgroundCheckAt} onSave={(on) => setCheckAction(p.id, "background", on)} onSaved={() => router.refresh()} onError={setError} />
          <CheckRow label="Employment agreement signed" at={p.agreementSignedAt} onSave={(on) => setCheckAction(p.id, "agreement", on)} onSaved={() => router.refresh()} onError={setError} />
        </div>
        {p.status === "ACTIVE" && data.blockers.length > 0 && (
          <p className="faint" style={{ margin: 0, fontSize: 13.5 }}>Onboarding unlocks once you: {data.blockers.join(" ")}</p>
        )}
      </section>

      <section className="studio-card adm-card">
        <div className="adm-bar">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <h2 className="studio-card-title">Tools</h2>
            <span className="studio-count">{data.tools.length}</span>
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            {p.status === "ACTIVE" && <button type="button" className="btn" disabled={pending} onClick={() => openPreview("ONBOARD")}>Onboard…</button>}
            {data.hasLiveAccess && <button type="button" style={dangerButton} disabled={pending} onClick={() => openPreview("OFFBOARD")}>Offboard…</button>}
          </div>
        </div>
        <div className="adm-scroll">
          <table className="adm-table">
            <colgroup><col style={{ width: 220 }} /><col style={{ width: 170 }} /><col style={{ width: 160 }} /><col /></colgroup>
            <thead><tr><th>App</th><th className="c">Tier</th><th className="c">Status</th><th>Detail</th></tr></thead>
            <tbody>
              {data.tools.length === 0 && <tr><td colSpan={4} className="adm-empty">No tools switched on yet.</td></tr>}
              {data.tools.map((t) => (
                <tr key={t.appId} className="adm-row">
                  <td><b>{t.appName}</b><span className="soft" style={{ display: "block", fontSize: 12.5 }}>{t.category}{t.enabled ? "" : " · switched off"}</span></td>
                  <td className="c">{TIER_LABELS[t.tier as Tier] ?? t.tier}</td>
                  <td className="c">{t.grant ? <StatusPill status={t.grant.status} /> : <span className="faint">Not granted</span>}</td>
                  <td style={{ fontSize: 13 }}>
                    {t.grant?.lastError ? <span style={{ color: "var(--err)" }}>{t.grant.lastError}</span>
                      : t.grant?.grantedAt && t.grant.status === "ACTIVE" ? <span className="soft">Since {fmtWhen(t.grant.grantedAt)}{t.grant.level !== t.roleLevel && t.roleLevel ? ` · level differs (${t.grant.level})` : ""}</span>
                      : t.grant?.revokedAt ? <span className="soft">Removed {fmtWhen(t.grant.revokedAt)}</span>
                      : <span className="faint">-</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="studio-card adm-card">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <h2 className="studio-card-title">Runs</h2>
          <span className="studio-count">{data.runs.length}</span>
        </div>
        {data.runs.length === 0 && <p className="faint" style={{ margin: 0, fontSize: 13.5 }}>No runs yet.</p>}
        {data.runs.map((r) => (
          <Link key={r.id} href={`/access/runs/${r.id}`} className="adm-row" style={{ display: "flex", gap: 12, alignItems: "center", padding: "10px 12px", borderRadius: 12, textDecoration: "none", color: "inherit", flexWrap: "wrap" }}>
            <b>{r.kind === "ONBOARD" ? "Onboarding" : "Offboarding"}</b>
            <StatusPill status={r.status} />
            {r.dryRun && <span className="badge badge-warn">Dry run</span>}
            <span className="faint" style={{ fontSize: 13 }}>{fmtWhen(r.startedAt)}{r.startedByEmail ? ` · ${r.startedByEmail}` : ""}</span>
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
function CheckRow({ label, at, onSave, onSaved, onError }: {
  label: string; at: string | null; onSave: (on: boolean) => Promise<Res>; onSaved: () => void; onError: (m: string) => void;
}) {
  const [on, setOn] = useState(!!at);
  const [markedAt, setMarkedAt] = useState(at);
  const flip = () => {
    const next = !on;
    setOn(next); setMarkedAt(next ? new Date().toISOString() : null); onError("");
    onSave(next)
      .then((res) => { if (!res.ok) { setOn(!next); setMarkedAt(at); onError(res.message ?? "Couldn't save that."); } else onSaved(); })
      .catch(() => { setOn(!next); setMarkedAt(at); onError("Couldn't save that. The app may have just been updated: reload the page and try again."); });
  };
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 14, padding: "6px 0" }}>
      <div>
        <div style={{ fontSize: 14, fontWeight: 500 }}>{label}</div>
        <div className="faint" style={{ fontSize: 12.5, marginTop: 2 }}>{on && markedAt ? `Marked ${fmtWhen(markedAt)}` : "Not yet"}</div>
      </div>
      <Switch on={on} label={label} onClick={flip} />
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
    <Modal title={off ? `Offboard ${person.name}` : `Onboard ${person.name}`} onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {blocked && <Banner kind="err">Not yet: {dialog.blockers.join(" ")}</Banner>}
        {dialog.steps.length === 0 && <p className="faint" style={{ margin: 0 }}>{off ? "Nothing to revoke." : "Nothing to grant: every tool is already active."}</p>}
        {phases.map((ph) => (
          <div key={ph}>
            <div style={{ fontSize: 11, letterSpacing: ".14em", textTransform: "uppercase", fontWeight: 600, color: "var(--soft)", marginBottom: 6 }}>{PHASE_LABEL[ph] ?? `Phase ${ph}`}</div>
            {dialog.steps.filter((s) => s.phase === ph).map((s) => (
              <label key={`${s.appId}-${s.action}`} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "8px 0", borderTop: "1px solid var(--line)", cursor: s.action === "TASK" ? "default" : "pointer" }}>
                {s.action === "TASK"
                  ? <span style={{ width: 16 }} />
                  : <input type="checkbox" checked={picked.has(s.appId)} onChange={() => toggle(s.appId)} style={{ marginTop: 3 }} />}
                <span style={{ flex: 1 }}>
                  <span style={{ fontWeight: 600 }}>{s.action === "TASK" ? s.taskTitle : `${s.action === "GRANT" ? "Give" : "Remove"} ${s.appName}`}</span>
                  {s.action === "GRANT" && <span className="soft"> · {s.level}</span>}
                  <span className="faint" style={{ display: "block", fontSize: 12.5 }}>{s.reason}</span>
                </span>
              </label>
            ))}
          </div>
        ))}
        {off && !dryRun && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14 }}>
            <Field label="Last working day" hint="Blank means today. They lose portal access when the run starts.">
              <input type="date" className="studio-input" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </Field>
            <Field label={`Type "${person.name}" to confirm`}>
              <input className="studio-input" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} autoComplete="off" spellCheck={false} />
            </Field>
          </div>
        )}
        {!off && !dryRun && (
          <p className="faint" style={{ margin: 0, fontSize: 13 }}>
            The tools are set up as soon as you press Onboard, and they get an email listing each tool and how to get into it.
          </p>
        )}
        {error && <Banner kind="err">{error}</Banner>}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className={off && !dryRun ? undefined : "btn"}
            style={off && !dryRun ? { ...dangerButton, background: "var(--err)", color: "var(--kf-FFFFFF)", border: 0 } : undefined}
            disabled={pending || blocked || chosen.length === 0 || !nameOk}
            onClick={start}
          >
            {pending ? "Starting…" : dryRun ? `Dry-run ${chosen.length} step${chosen.length === 1 ? "" : "s"}` : off ? `Offboard: ${chosen.length} step${chosen.length === 1 ? "" : "s"}` : `Onboard: ${chosen.length} tool${chosen.length === 1 ? "" : "s"}`}
          </button>
        </div>
      </div>
    </Modal>
  );
}

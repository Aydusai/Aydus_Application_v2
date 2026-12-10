"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { setJobRoleAction, setCheckAction, previewRunAction, startRunAction } from "@/app/(portal)/access/actions";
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

      <section className="studio-card" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <h2 className="studio-card-title">Before onboarding</h2>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 18 }}>
          <Field label="Job role" hint="Decides which tools they get, and at what level.">
            <select className="studio-input" value={p.jobRoleId ?? ""} disabled={pending} onChange={(e) => save(() => setJobRoleAction(p.id, e.target.value || null))}>
              <option value="">Not set</option>
              {data.roles.map((r) => <option key={r.id} value={r.id}>{r.name}{r.isDefault ? " (default)" : ""}</option>)}
            </select>
          </Field>
          <CheckRow label="Background check complete" at={p.backgroundCheckAt} disabled={pending} onToggle={(on) => save(() => setCheckAction(p.id, "background", on))} />
          <CheckRow label="Employment agreement signed" at={p.agreementSignedAt} disabled={pending} onToggle={(on) => save(() => setCheckAction(p.id, "agreement", on))} />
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
            <colgroup><col style={{ width: 220 }} /><col style={{ width: 170 }} /><col style={{ width: 130 }} /><col style={{ width: 160 }} /><col /></colgroup>
            <thead><tr><th>App</th><th className="c">Tier</th><th className="c">In job role</th><th className="c">Status</th><th>Detail</th></tr></thead>
            <tbody>
              {data.tools.length === 0 && <tr><td colSpan={5} className="adm-empty">{p.jobRoleId ? "Their job role has no tools yet. Add some under Job roles." : "Pick a job role to see what they'll get."}</td></tr>}
              {data.tools.map((t) => (
                <tr key={t.appId} className="adm-row">
                  <td><b>{t.appName}</b><span className="soft" style={{ display: "block", fontSize: 12.5 }}>{t.category}{t.enabled ? "" : " · switched off"}</span></td>
                  <td className="c">{TIER_LABELS[t.tier as Tier] ?? t.tier}</td>
                  <td className="c">{t.roleLevel ?? <span className="faint">-</span>}</td>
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
          onStarted={(runId) => router.push(`/access/runs/${runId}`)}
        />
      )}
    </>
  );
}

function CheckRow({ label, at, disabled, onToggle }: { label: string; at: string | null; disabled: boolean; onToggle: (on: boolean) => void }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 14, padding: "6px 0" }}>
      <div>
        <div style={{ fontSize: 15, fontWeight: 600 }}>{label}</div>
        <div className="faint" style={{ fontSize: 12.5, marginTop: 2 }}>{at ? `Marked ${fmtWhen(at)}` : "Not yet"}</div>
      </div>
      <Switch on={!!at} disabled={disabled} label={label} onClick={() => onToggle(!at)} />
    </div>
  );
}

function RunDialog({ person, dialog, onClose, onStarted }: {
  person: PersonAccessData["person"]; dialog: Dialog; onClose: () => void; onStarted: (runId: string) => void;
}) {
  const off = dialog.kind === "OFFBOARD";
  const [picked, setPicked] = useState<Set<string>>(() => new Set(dialog.steps.filter((s) => s.required).map((s) => s.appId)));
  const [dryRun, setDryRun] = useState(false);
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
      const res = await startRunAction({ userId: person.id, kind: dialog.kind, dryRun, appIds: Array.from(picked), endDate: endDate || null, confirmName });
      if (!res.ok || !res.runId) { setError(res.message ?? "Couldn't start the run."); return; }
      onStarted(res.runId);
    });

  return (
    <Modal title={off ? `Offboard ${person.name}` : `Onboard ${person.name}`} onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {blocked && <Banner kind="err">Not yet: {dialog.blockers.join(" ")}</Banner>}
        {dialog.steps.length === 0 && <p className="faint" style={{ margin: 0 }}>{off ? "Nothing to revoke." : "Nothing to grant: everything in their job role is already active."}</p>}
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
        <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14 }}>
          <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} />
          Dry run: show what each tool would do, change nothing
        </label>
        {!off && !dryRun && (
          <p className="faint" style={{ margin: 0, fontSize: 13 }}>
            Nothing is created yet: their manager (or another access admin) gets a notification to approve, and the tools are set up the moment they do.
          </p>
        )}
        {error && <Banner kind="err">{error}</Banner>}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className={off && !dryRun ? undefined : "btn"}
            style={off && !dryRun ? { ...dangerButton, background: "var(--err)", color: "#fff", border: 0 } : undefined}
            disabled={pending || blocked || chosen.length === 0 || !nameOk}
            onClick={start}
          >
            {pending ? "Starting…" : dryRun ? `Dry-run ${chosen.length} step${chosen.length === 1 ? "" : "s"}` : off ? `Offboard: ${chosen.length} step${chosen.length === 1 ? "" : "s"}` : `Send for approval: ${chosen.length} tool${chosen.length === 1 ? "" : "s"}`}
          </button>
        </div>
      </div>
    </Modal>
  );
}

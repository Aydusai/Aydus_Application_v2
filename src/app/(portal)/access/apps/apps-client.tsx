"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveAppAction, deleteAppAction, syncGroupMembersAction } from "@/app/(portal)/access/actions";
import type { AppRow } from "@/lib/access/queries";
import { CONNECTOR_KEYS, CONNECTOR_LABELS, CONNECTOR_HELP, TIERS, TIER_LABELS, type ConnectorKey, type Tier } from "@/lib/access/types";
import { Banner, Field, Modal, Switch, monoArea } from "@/app/(portal)/access/ui";

type Draft = {
  id?: string; name: string; key: string; category: string; tier: Tier; connector: ConnectorKey; config: string;
  levels: string; ownerEmail: string; identity: boolean; enabled: boolean; notes: string; sortOrder: number;
};
const EMPTY: Draft = {
  name: "", key: "", category: "General", tier: "C", connector: "manual", config: "{}", levels: "member",
  ownerEmail: "", identity: false, enabled: true, notes: "", sortOrder: 100,
};
const toDraft = (a: AppRow): Draft => ({
  id: a.id, name: a.name, key: a.key, category: a.category, tier: a.tier as Tier, connector: a.connector as ConnectorKey,
  config: a.config, levels: a.levels, ownerEmail: a.ownerEmail ?? "", identity: a.identity, enabled: a.enabled,
  notes: a.notes ?? "", sortOrder: a.sortOrder,
});

export function AppsManager({ apps }: { apps: AppRow[] }) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [pending, startT] = useTransition();

  const save = () =>
    startT(async () => {
      if (!draft) return;
      const res = await saveAppAction({ ...draft, key: draft.key || undefined, ownerEmail: draft.ownerEmail || undefined, notes: draft.notes || undefined });
      if (!res.ok) { setError(res.message ?? "Couldn't save the app."); return; }
      setDraft(null); setError(""); router.refresh();
    });
  const sync = (a: AppRow) =>
    startT(async () => {
      setNote("");
      const res = await syncGroupMembersAction(a.id);
      setNote(res.message ?? (res.ok ? "Done." : "Couldn't check the group."));
      router.refresh();
    });
  const remove = (a: AppRow) =>
    startT(async () => {
      if (!confirm(`Delete ${a.name}? If anyone has had access through it, it's switched off instead.`)) return;
      const res = await deleteAppAction(a.id);
      if (!res.ok) { setNote(res.message ?? "Couldn't delete it."); return; }
      setNote(res.message ?? ""); router.refresh();
    });

  return (
    <section className="studio-card adm-card">
      <div className="adm-bar">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <h2 className="studio-card-title">Apps</h2>
          <span className="studio-count">{apps.length}</span>
        </div>
        <button type="button" className="btn" onClick={() => { setError(""); setDraft({ ...EMPTY }); }}>Add app</button>
      </div>
      {note && <Banner kind="ok">{note}</Banner>}
      <div className="adm-scroll">
        <table className="adm-table">
          <colgroup><col style={{ width: 220 }} /><col style={{ width: 160 }} /><col style={{ width: 190 }} /><col style={{ width: 150 }} /><col /><col style={{ width: 210 }} /></colgroup>
          <thead><tr><th>App</th><th className="c">Tier</th><th className="c">Connector</th><th className="c">Levels</th><th className="c">Owner</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {apps.length === 0 && <tr><td colSpan={6} className="adm-empty">No apps yet. Add Google Workspace first and mark it as the identity app.</td></tr>}
            {apps.map((a) => (
              <tr key={a.id} className="adm-row">
                <td>
                  <b>{a.name}</b>
                  <span className="soft" style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12.5, flexWrap: "wrap" }}>
                    {a.category} · {a.key}
                    {a.identity && <span className="badge badge-ok">Identity</span>}
                    {!a.enabled && <span className="badge">Off</span>}
                  </span>
                </td>
                <td className="c">{TIER_LABELS[a.tier as Tier] ?? a.tier}</td>
                <td className="c">{CONNECTOR_LABELS[a.connector as ConnectorKey] ?? a.connector}</td>
                <td className="c">{a.levels.split(",").join(", ")}</td>
                <td className="c">{a.ownerEmail ?? <span className="faint">-</span>}<span className="faint" style={{ display: "block", fontSize: 12 }}>{a.roleCount} role(s) · {a.grantCount} grant(s)</span></td>
                <td className="r" style={{ whiteSpace: "nowrap" }}>
                  {(a.connector === "google_group" || a.connector === "google_workspace") && (
                    <><button type="button" className="adm-ghost" disabled={pending} onClick={() => sync(a)} title={a.connector === "google_workspace" ? "Record everyone who already has a company Google account, so their stage is right and offboarding removes it later. Changes nothing in Google." : "Record everyone already in this tool's Google group, so offboarding removes them later. Changes nothing in Google."}>Find existing members</button>{" "}</>
                  )}
                  <button type="button" className="adm-ghost" disabled={pending} onClick={() => { setError(""); setDraft(toDraft(a)); }}>Edit</button>{" "}
                  <button type="button" className="adm-ghost" disabled={pending} onClick={() => remove(a)} style={{ color: "var(--err)" }}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="faint" style={{ margin: 0, fontSize: 12.5 }}>
        The identity tag marks the app that runs first. Config never holds secrets: real connectors read tokens from env vars and only call out when ACCESS_LIVE_CONNECTORS=1.
      </p>

      {draft && (
        <Modal title={draft.id ? `Edit ${draft.name}` : "Add an app"} onClose={() => setDraft(null)} width={720}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16 }}>
            <Field label="Name"><input className="studio-input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
            <Field label="Key" hint="Lower-case id. Blank = made from the name."><input className="studio-input" value={draft.key} onChange={(e) => setDraft({ ...draft, key: e.target.value })} /></Field>
            <Field label="Category"><input className="studio-input" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} /></Field>
            <Field label="Tier">
              <select className="studio-input" value={draft.tier} onChange={(e) => setDraft({ ...draft, tier: e.target.value as Tier })}>
                {TIERS.map((t) => <option key={t} value={t}>{TIER_LABELS[t]}</option>)}
              </select>
            </Field>
            <Field label="Connector">
              <select className="studio-input" value={draft.connector} onChange={(e) => setDraft({ ...draft, connector: e.target.value as ConnectorKey })}>
                {CONNECTOR_KEYS.map((k) => <option key={k} value={k}>{CONNECTOR_LABELS[k]}</option>)}
              </select>
            </Field>
            <Field label="Access levels" hint="Comma-separated, e.g. member,admin"><input className="studio-input" value={draft.levels} onChange={(e) => setDraft({ ...draft, levels: e.target.value })} /></Field>
            <Field label="Owner email" hint="Gets manual tasks for this tool."><input className="studio-input" type="email" value={draft.ownerEmail} onChange={(e) => setDraft({ ...draft, ownerEmail: e.target.value })} /></Field>
            <Field label="Order"><input className="studio-input" type="number" min={0} max={999} value={draft.sortOrder} onChange={(e) => setDraft({ ...draft, sortOrder: Number(e.target.value) })} /></Field>
          </div>
          <div style={{ marginTop: 16 }}>
            <Field label="Config (JSON)" hint={CONNECTOR_HELP[draft.connector]}>
              <textarea className="studio-input" style={monoArea} value={draft.config} onChange={(e) => setDraft({ ...draft, config: e.target.value })} spellCheck={false} />
            </Field>
          </div>
          <div style={{ marginTop: 16 }}>
            <Field label="Notes"><textarea className="studio-input" style={{ minHeight: 70 }} value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} /></Field>
          </div>
          <div style={{ display: "flex", gap: 24, marginTop: 16, flexWrap: "wrap" }}>
            <span style={{ display: "flex", gap: 10, alignItems: "center" }}><Switch on={draft.identity} label="Identity app" onClick={() => setDraft({ ...draft, identity: !draft.identity })} /> Identity app (runs first)</span>
            <span style={{ display: "flex", gap: 10, alignItems: "center" }}><Switch on={draft.enabled} label="Enabled" onClick={() => setDraft({ ...draft, enabled: !draft.enabled })} /> Enabled</span>
          </div>
          {error && <div style={{ marginTop: 14 }}><Banner kind="err">{error}</Banner></div>}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 18 }}>
            <button type="button" className="btn btn-ghost" onClick={() => setDraft(null)}>Cancel</button>
            <button type="button" className="btn" disabled={pending} onClick={save}>{pending ? "Saving…" : "Save"}</button>
          </div>
        </Modal>
      )}
    </section>
  );
}

"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveAppAction, deleteAppAction, syncGroupMembersAction, setTeamOfAction } from "@/app/(portal)/access/actions";
import type { AppRow, TeamRow } from "@/lib/access/queries";
import { TeamFilter, TeamSelect, TeamsCard } from "@/app/(portal)/access/teams-client";
import { CONNECTOR_KEYS, CONNECTOR_LABELS, CONNECTOR_HELP, TIERS, TIER_LABELS, type ConnectorKey, type Tier } from "@/lib/access/types";
import { Banner, CardHead, Field, Icon, Modal, Pill, Toggle, monoArea, plural } from "@/app/(portal)/access/ui";

type Draft = {
  id?: string; name: string; key: string; category: string; tier: Tier; connector: ConnectorKey; config: string;
  levels: string; ownerEmail: string; identity: boolean; enabled: boolean; notes: string; sortOrder: number; teamId: string | null;
};
const EMPTY: Draft = {
  name: "", key: "", category: "General", tier: "C", connector: "manual", config: "{}", levels: "member",
  ownerEmail: "", identity: false, enabled: true, notes: "", sortOrder: 100, teamId: null,
};
const toDraft = (a: AppRow): Draft => ({
  id: a.id, name: a.name, key: a.key, category: a.category, tier: a.tier as Tier, connector: a.connector as ConnectorKey,
  config: a.config, levels: a.levels, ownerEmail: a.ownerEmail ?? "", identity: a.identity, enabled: a.enabled,
  notes: a.notes ?? "", sortOrder: a.sortOrder, teamId: a.teamId,
});

export function AppsManager({ apps, teams = [] }: { apps: AppRow[]; teams?: TeamRow[] }) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [pending, startT] = useTransition();
  // Which team is shown ("" every team, "none" apps in no team).
  const [team, setTeam] = useState("");
  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  const shown = apps.filter((a) => team === "" || (team === "none" ? !a.teamId || !teamName.has(a.teamId) : a.teamId === team));
  const counts: Record<string, number> = { "": apps.length, none: apps.filter((a) => !a.teamId || !teamName.has(a.teamId)).length };
  for (const t of teams) counts[t.id] = apps.filter((a) => a.teamId === t.id).length;
  // With every team shown, apps are listed team by team, teamless ones last.
  const groups: { id: string; name: string; rows: AppRow[] }[] = team !== "" || teams.length === 0
    ? [{ id: "all", name: "", rows: shown }]
    : [...teams.map((t) => ({ id: t.id, name: t.name, rows: shown.filter((a) => a.teamId === t.id) })),
       { id: "none", name: "No team", rows: shown.filter((a) => !a.teamId || !teamName.has(a.teamId)) }].filter((g) => g.rows.length > 0);
  const moveTo = (a: AppRow, teamId: string | null) =>
    startT(async () => {
      const res = await setTeamOfAction("app", a.id, teamId);
      if (!res.ok) setNote(res.message ?? "Couldn’t move it.");
      router.refresh();
    });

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
    <>
      {note && <Banner kind="ok">{note}</Banner>}
      <TeamsCard teams={teams} />
      <section className="pg-card">
        <CardHead icon={Icon.grid} title="Apps" sub={plural(apps.length, "app")}>
          <button type="button" className="pg-btn primary" onClick={() => { setError(""); setDraft({ ...EMPTY }); }}>{Icon.plus}Add app</button>
        </CardHead>
        <TeamFilter teams={teams} value={team} onChange={setTeam} counts={counts} />
        <div className="sb-scroll ax-scroll">
          <table className="sb-t" style={{ minWidth: teams.length ? 1120 : 980 }}>
            <thead>
              <tr>
                <th scope="col" style={{ width: "22%" }}>App</th>
                <th scope="col" style={{ width: "17%" }}>Tier</th>
                <th scope="col" style={{ width: "19%" }}>Connector</th>
                <th scope="col" style={{ width: "12%" }}>Levels</th>
                <th scope="col" style={{ width: "18%" }}>Owner</th>
                {teams.length > 0 && <th scope="col" style={{ width: "12%" }}>Team</th>}
                <th scope="col" style={{ width: "12%" }}><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && apps.length > 0 && <tr><td colSpan={7}><span className="ax-none">No apps in this team yet. Pick a team for an app in its Team column.</span></td></tr>}
              {apps.length === 0 && <tr><td colSpan={6}><span className="ax-none">No apps yet. Add Google Workspace first and mark it as the identity app.</span></td></tr>}
              {groups.map((g) => [
                g.name ? <tr key={`g-${g.id}`}><td colSpan={7} style={{ padding: 0 }}><div className="tm-group-h">{g.name}<span className="n">{g.rows.length}</span></div></td></tr> : null,
                ...g.rows.map((a) => (
                <tr key={a.id}>
                  <td>
                    <span className="ax-stack">
                      <span className="ax-app-name">
                        {a.name}
                        {a.identity && <Pill tone="violet">Identity</Pill>}
                        {!a.enabled && <Pill>Off</Pill>}
                      </span>
                      <span className="ax-soft">{a.category} · {a.key}</span>
                    </span>
                  </td>
                  <td>{TIER_LABELS[a.tier as Tier] ?? a.tier}</td>
                  <td>{CONNECTOR_LABELS[a.connector as ConnectorKey] ?? a.connector}</td>
                  <td>{a.levels.split(",").map((l) => l.trim()).filter(Boolean).join(", ")}</td>
                  <td>
                    <span className="ax-stack">
                      <span style={{ overflowWrap: "anywhere" }}>{a.ownerEmail ?? "-"}</span>
                      <span className="ax-soft">{plural(a.roleCount, "role")} · {plural(a.grantCount, "grant")}</span>
                    </span>
                  </td>
                  {teams.length > 0 && (
                    <td><TeamSelect small teams={teams} value={a.teamId && teamName.has(a.teamId) ? a.teamId : null} label={`Team for ${a.name}`} onChange={(id) => moveTo(a, id)} /></td>
                  )}
                  <td>
                    <div className="ax-acts">
                      {(a.connector === "google_group" || a.connector === "google_workspace") && (
                        <button type="button" className="ax-lnk" disabled={pending} onClick={() => sync(a)} title={a.connector === "google_workspace" ? "Record everyone who already has a company Google account, so their stage is right and offboarding removes it later. Changes nothing in Google." : "Record everyone already in this tool's Google group, so offboarding removes them later. Changes nothing in Google."}>Find existing members</button>
                      )}
                      <button type="button" className="ax-lnk" disabled={pending} onClick={() => { setError(""); setDraft(toDraft(a)); }}>Edit</button>
                      <button type="button" className="ax-lnk is-red" disabled={pending} onClick={() => remove(a)}>Delete</button>
                    </div>
                  </td>
                </tr>
                )),
              ])}
            </tbody>
          </table>
        </div>
        <div className="ax-foot">The identity tag marks the app that runs first. Config never holds secrets: real connectors read tokens from env vars.</div>
      </section>

      {draft && (
        <Modal
          title={draft.id ? `Edit ${draft.name}` : "Add an app"}
          onClose={() => setDraft(null)}
          width={720}
          footer={<>
            <button type="button" className="pg-btn" onClick={() => setDraft(null)}>Cancel</button>
            <button type="button" className="pg-btn primary" disabled={pending} onClick={save}>{pending ? "Saving…" : "Save"}</button>
          </>}
        >
          <div className="ax-form">
            <div className="ax-grid">
              <Field label="Name"><input className="ax-input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
              <Field label="Key" hint="Lower-case id. Blank = made from the name."><input className="ax-input" value={draft.key} onChange={(e) => setDraft({ ...draft, key: e.target.value })} /></Field>
              <Field label="Category"><input className="ax-input" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} /></Field>
              <Field label="Tier">
                <select className="ax-input" value={draft.tier} onChange={(e) => setDraft({ ...draft, tier: e.target.value as Tier })}>
                  {TIERS.map((t) => <option key={t} value={t}>{TIER_LABELS[t]}</option>)}
                </select>
              </Field>
              <Field label="Connector">
                <select className="ax-input" value={draft.connector} onChange={(e) => setDraft({ ...draft, connector: e.target.value as ConnectorKey })}>
                  {CONNECTOR_KEYS.map((k) => <option key={k} value={k}>{CONNECTOR_LABELS[k]}</option>)}
                </select>
              </Field>
              <Field label="Access levels" hint="Comma-separated, e.g. member,admin"><input className="ax-input" value={draft.levels} onChange={(e) => setDraft({ ...draft, levels: e.target.value })} /></Field>
              <Field label="Owner email" hint="Gets manual tasks for this tool."><input className="ax-input" type="email" value={draft.ownerEmail} onChange={(e) => setDraft({ ...draft, ownerEmail: e.target.value })} /></Field>
              <Field label="Order"><input className="ax-input" type="number" min={0} max={999} value={draft.sortOrder} onChange={(e) => setDraft({ ...draft, sortOrder: Number(e.target.value) })} /></Field>
              {teams.length > 0 && (
                <Field label="Team" hint="Only for sorting the list.">
                  <TeamSelect teams={teams} value={draft.teamId} label="Team" onChange={(id) => setDraft({ ...draft, teamId: id })} />
                </Field>
              )}
            </div>
            <Field label="Config (JSON)" hint={CONNECTOR_HELP[draft.connector]}>
              <textarea className="ax-input" style={monoArea} value={draft.config} onChange={(e) => setDraft({ ...draft, config: e.target.value })} spellCheck={false} />
            </Field>
            <Field label="Notes"><textarea className="ax-input" style={{ minHeight: 70 }} value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} /></Field>
            <div className="ax-flags">
              <span className="ax-flag"><Toggle on={draft.identity} label="Identity app" onClick={() => setDraft({ ...draft, identity: !draft.identity })} /> Identity app (runs first)</span>
              <span className="ax-flag"><Toggle on={draft.enabled} label="Enabled" onClick={() => setDraft({ ...draft, enabled: !draft.enabled })} /> Enabled</span>
            </div>
            {error && <Banner kind="err">{error}</Banner>}
          </div>
        </Modal>
      )}
    </>
  );
}

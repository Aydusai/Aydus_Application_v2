"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setRoleAppAction, saveJobRoleAction, deleteJobRoleAction } from "@/app/(portal)/access/actions";
import type { RolesMatrixData, TeamRow } from "@/lib/access/queries";
import { TeamFilter, TeamSelect, TeamsCard } from "@/app/(portal)/access/teams-client";
import { Banner, CardHead, Field, Icon, Modal, Toggle, monoArea, plural } from "@/app/(portal)/access/ui";

type RoleDraft = { id?: string; name: string; description: string; isDefault: boolean; sortOrder: number; teamId: string | null };
type ParamsDraft = { roleId: string; appId: string; title: string; params: string };

export function RolesMatrix({ data, teams = [] }: { data: RolesMatrixData; teams?: TeamRow[] }) {
  const router = useRouter();
  const [cells, setCells] = useState(data.cells);
  const [error, setError] = useState("");
  const [role, setRole] = useState<RoleDraft | null>(null);
  const [params, setParams] = useState<ParamsDraft | null>(null);
  const [pending, startT] = useTransition();
  const k = (roleId: string, appId: string) => `${roleId}:${appId}`;
  // One team at a time: its job roles as columns, and its apps plus the ones
  // in no team (shared tools such as Google Workspace) as rows.
  const [team, setTeam] = useState("");
  const known = new Set(teams.map((t) => t.id));
  const inTeam = (id: string | null) => (team === "" ? true : team === "none" ? !id || !known.has(id) : id === team);
  const roles = data.roles.filter((r) => inTeam(r.teamId));
  const apps = data.apps.filter((a) => team === "" || inTeam(a.teamId) || !a.teamId || !known.has(a.teamId));
  const counts: Record<string, number> = { "": data.roles.length, none: data.roles.filter((r) => !r.teamId || !known.has(r.teamId)).length };
  for (const t of teams) counts[t.id] = data.roles.filter((r) => r.teamId === t.id).length;

  const setLevel = (roleId: string, appId: string, level: string | null) => {
    const before = cells[k(roleId, appId)];
    setCells((c) => {
      const next = { ...c };
      if (level === null) delete next[k(roleId, appId)];
      else next[k(roleId, appId)] = { level, params: before?.params ?? "{}" };
      return next;
    });
    startT(async () => {
      const res = await setRoleAppAction(roleId, appId, level, null);
      if (!res.ok) {
        setCells((c) => { const next = { ...c }; if (before) next[k(roleId, appId)] = before; else delete next[k(roleId, appId)]; return next; });
        setError(res.message ?? "Couldn't save that.");
      } else setError("");
    });
  };
  const saveParams = () =>
    startT(async () => {
      if (!params) return;
      const cell = cells[k(params.roleId, params.appId)];
      if (!cell) return;
      const res = await setRoleAppAction(params.roleId, params.appId, cell.level, params.params);
      if (!res.ok) { setError(res.message ?? "Couldn't save the parameters."); return; }
      setCells((c) => ({ ...c, [k(params.roleId, params.appId)]: { level: cell.level, params: params.params } }));
      setParams(null); setError("");
    });
  const saveRole = () =>
    startT(async () => {
      if (!role) return;
      const res = await saveJobRoleAction({ ...role, description: role.description || undefined });
      if (!res.ok) { setError(res.message ?? "Couldn't save the job role."); return; }
      setRole(null); setError(""); router.refresh();
    });
  const removeRole = (id: string, name: string) =>
    startT(async () => {
      if (!confirm(`Delete the job role "${name}"?`)) return;
      const res = await deleteJobRoleAction(id);
      if (!res.ok) { setError(res.message ?? "Couldn't delete it."); return; }
      setRole(null); setError(""); router.refresh();
    });

  return (
    <>
      {error && <Banner kind="err">{error}</Banner>}
      <TeamsCard teams={teams} />
      <section className="pg-card">
        <CardHead icon={Icon.people} title="Job roles" sub={plural(data.roles.length, "role")}>
          <button type="button" className="pg-btn primary" onClick={() => setRole({ name: "", description: "", isDefault: false, sortOrder: 100, teamId: team && team !== "none" ? team : null })}>{Icon.plus}Add job role</button>
        </CardHead>
        <TeamFilter teams={teams} value={team} onChange={setTeam} counts={counts} />
        {data.roles.length === 0 || data.apps.length === 0 ? (
          <div className="ax-empty">{data.apps.length === 0 ? "Add apps first, under Apps." : "Add a job role to start the matrix."}</div>
        ) : roles.length === 0 ? (
          <div className="ax-empty">No job roles in this team yet. Add one, or pick this team on an existing role.</div>
        ) : (
          <div className="sb-scroll ax-scroll">
            <table className="sb-t" style={{ minWidth: Math.max(820, 220 + roles.length * 200) }}>
              <thead>
                <tr>
                  <th scope="col">App</th>
                  {roles.map((r) => (
                    <th key={r.id} scope="col">
                      <button type="button" className="ax-role-btn" title={r.description ?? ""} onClick={() => setRole({ id: r.id, name: r.name, description: r.description ?? "", isDefault: r.isDefault, sortOrder: r.sortOrder, teamId: r.teamId && known.has(r.teamId) ? r.teamId : null })}>
                        {r.name}
                      </button>
                      <br />
                      <span className="ax-th-sub">{plural(r.userCount, "person", "people")}{r.isDefault ? " · default" : ""}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {apps.map((a) => (
                  <tr key={a.id} className={a.enabled ? undefined : "is-off"}>
                    <td><span className="ax-stack"><span>{a.name}</span><span className="ax-soft">{a.category}{a.enabled ? "" : " · off"}</span></span></td>
                    {roles.map((r) => {
                      const cell = cells[k(r.id, a.id)];
                      return (
                        <td key={r.id}>
                          <span className="ax-cell">
                            <select className="ax-input is-sm" value={cell?.level ?? ""} disabled={pending} onChange={(e) => setLevel(r.id, a.id, e.target.value || null)} aria-label={`${a.name} for ${r.name}`}>
                              <option value="">-</option>
                              {a.levels.map((l) => <option key={l} value={l}>{l}</option>)}
                            </select>
                            <button type="button" className="pg-btn ax-params" aria-label={`Parameters for ${a.name}, ${r.name}`} title={cell ? "Parameters (groups, channels, collections)" : "Pick a level first"} disabled={!cell}
                              onClick={() => cell && setParams({ roleId: r.id, appId: a.id, title: `${a.name} for ${r.name}`, params: cell.params })}>
                              {cell?.params && cell.params !== "{}" ? "{…}" : "{ }"}
                            </button>
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {params && (
        <Modal
          title={params.title}
          onClose={() => setParams(null)}
          footer={<>
            <button type="button" className="pg-btn" onClick={() => setParams(null)}>Cancel</button>
            <button type="button" className="pg-btn primary" disabled={pending} onClick={saveParams}>Save</button>
          </>}
        >
          <div className="ax-form">
            <Field label="Parameters (JSON)" hint='e.g. {"groups": ["all-staff@aydus.co"]}, {"channels": ["#general"]}, {"collections": ["<id>"]}. No secrets.'>
              <textarea className="ax-input" style={monoArea} value={params.params} onChange={(e) => setParams({ ...params, params: e.target.value })} spellCheck={false} />
            </Field>
            {error && <Banner kind="err">{error}</Banner>}
          </div>
        </Modal>
      )}

      {role && (
        <Modal
          title={role.id ? `Edit ${role.name}` : "Add a job role"}
          onClose={() => setRole(null)}
          footer={<>
            {role.id && <button type="button" className="pg-btn ax-danger ax-grow" disabled={pending} onClick={() => removeRole(role.id!, role.name)}>Delete</button>}
            <button type="button" className="pg-btn" onClick={() => setRole(null)}>Cancel</button>
            <button type="button" className="pg-btn primary" disabled={pending} onClick={saveRole}>{pending ? "Saving…" : "Save"}</button>
          </>}
        >
          <div className="ax-form">
            <Field label="Name"><input className="ax-input" value={role.name} onChange={(e) => setRole({ ...role, name: e.target.value })} /></Field>
            <Field label="Description"><input className="ax-input" value={role.description} onChange={(e) => setRole({ ...role, description: e.target.value })} /></Field>
            <Field label="Order"><input className="ax-input" type="number" min={0} max={999} value={role.sortOrder} onChange={(e) => setRole({ ...role, sortOrder: Number(e.target.value) })} /></Field>
            {teams.length > 0 && (
              <Field label="Team" hint="Only for sorting: which team this job role belongs to.">
                <TeamSelect teams={teams} value={role.teamId} label="Team" onChange={(id) => setRole({ ...role, teamId: id })} />
              </Field>
            )}
            <span className="ax-flag"><Toggle on={role.isDefault} label="Default" onClick={() => setRole({ ...role, isDefault: !role.isDefault })} /> Default job role</span>
            {error && <Banner kind="err">{error}</Banner>}
          </div>
        </Modal>
      )}
    </>
  );
}

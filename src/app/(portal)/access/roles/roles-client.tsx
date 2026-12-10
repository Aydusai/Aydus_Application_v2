"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setRoleAppAction, saveJobRoleAction, deleteJobRoleAction } from "@/app/(portal)/access/actions";
import type { RolesMatrixData } from "@/lib/access/queries";
import { Banner, Field, Modal, Switch, monoArea, dangerButton } from "@/app/(portal)/access/ui";

type RoleDraft = { id?: string; name: string; description: string; isDefault: boolean; sortOrder: number };
type ParamsDraft = { roleId: string; appId: string; title: string; params: string };

export function RolesMatrix({ data }: { data: RolesMatrixData }) {
  const router = useRouter();
  const [cells, setCells] = useState(data.cells);
  const [error, setError] = useState("");
  const [role, setRole] = useState<RoleDraft | null>(null);
  const [params, setParams] = useState<ParamsDraft | null>(null);
  const [pending, startT] = useTransition();
  const k = (roleId: string, appId: string) => `${roleId}:${appId}`;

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
    <section className="studio-card adm-card">
      <div className="adm-bar">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <h2 className="studio-card-title">Job roles</h2>
          <span className="studio-count">{data.roles.length}</span>
        </div>
        <button type="button" className="btn" onClick={() => setRole({ name: "", description: "", isDefault: false, sortOrder: 100 })}>Add job role</button>
      </div>
      {error && <Banner kind="err">{error}</Banner>}
      {data.roles.length === 0 || data.apps.length === 0 ? (
        <p className="faint" style={{ margin: 0 }}>{data.apps.length === 0 ? "Add apps first, under Apps." : "Add a job role to start the matrix."}</p>
      ) : (
        <div className="adm-scroll">
          <table className="adm-table" style={{ minWidth: 220 + data.roles.length * 170 }}>
            <colgroup><col style={{ width: 220 }} />{data.roles.map((r) => <col key={r.id} style={{ width: 170 }} />)}</colgroup>
            <thead>
              <tr>
                <th>App</th>
                {data.roles.map((r) => (
                  <th key={r.id} className="c">
                    <button type="button" className="link" onClick={() => setRole({ id: r.id, name: r.name, description: r.description ?? "", isDefault: r.isDefault, sortOrder: r.sortOrder })} style={{ background: "none", border: 0, cursor: "pointer", font: "inherit", padding: 0 }} title={r.description ?? ""}>
                      {r.name}
                    </button>
                    <span className="faint" style={{ display: "block", fontSize: 11.5, fontWeight: 400 }}>{r.userCount} people{r.isDefault ? " · default" : ""}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.apps.map((a) => (
                <tr key={a.id} className="adm-row" style={a.enabled ? undefined : { opacity: 0.55 }}>
                  <td><b>{a.name}</b><span className="soft" style={{ display: "block", fontSize: 12.5 }}>{a.category}{a.enabled ? "" : " · off"}</span></td>
                  {data.roles.map((r) => {
                    const cell = cells[k(r.id, a.id)];
                    return (
                      <td key={r.id} className="c">
                        <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                          <select className="studio-input" style={{ minHeight: 34, padding: "4px 8px", width: 120 }} value={cell?.level ?? ""} disabled={pending} onChange={(e) => setLevel(r.id, a.id, e.target.value || null)} aria-label={`${a.name} for ${r.name}`}>
                            <option value="">-</option>
                            {a.levels.map((l) => <option key={l} value={l}>{l}</option>)}
                          </select>
                          {cell && (
                            <button type="button" className="adm-ghost" title="Parameters (groups, channels, collections)" style={{ padding: "4px 8px", fontFamily: "ui-monospace, monospace" }}
                              onClick={() => setParams({ roleId: r.id, appId: a.id, title: `${a.name} for ${r.name}`, params: cell.params })}>
                              {cell.params && cell.params !== "{}" ? "{…}" : "{ }"}
                            </button>
                          )}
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

      {params && (
        <Modal title={params.title} onClose={() => setParams(null)}>
          <Field label="Parameters (JSON)" hint='e.g. {"groups": ["all-staff@aydus.co"]}, {"channels": ["#general"]}, {"collections": ["<id>"]}. No secrets.'>
            <textarea className="studio-input" style={monoArea} value={params.params} onChange={(e) => setParams({ ...params, params: e.target.value })} spellCheck={false} />
          </Field>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 16 }}>
            <button type="button" className="btn btn-ghost" onClick={() => setParams(null)}>Cancel</button>
            <button type="button" className="btn" disabled={pending} onClick={saveParams}>Save</button>
          </div>
        </Modal>
      )}

      {role && (
        <Modal title={role.id ? `Edit ${role.name}` : "Add a job role"} onClose={() => setRole(null)}>
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <Field label="Name"><input className="studio-input" value={role.name} onChange={(e) => setRole({ ...role, name: e.target.value })} /></Field>
            <Field label="Description"><input className="studio-input" value={role.description} onChange={(e) => setRole({ ...role, description: e.target.value })} /></Field>
            <Field label="Order"><input className="studio-input" type="number" min={0} max={999} value={role.sortOrder} onChange={(e) => setRole({ ...role, sortOrder: Number(e.target.value) })} /></Field>
            <span style={{ display: "flex", gap: 10, alignItems: "center" }}><Switch on={role.isDefault} label="Default" onClick={() => setRole({ ...role, isDefault: !role.isDefault })} /> Default job role</span>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
              {role.id ? <button type="button" style={dangerButton} disabled={pending} onClick={() => removeRole(role.id!, role.name)}>Delete</button> : <span />}
              <span style={{ display: "flex", gap: 10 }}>
                <button type="button" className="btn btn-ghost" onClick={() => setRole(null)}>Cancel</button>
                <button type="button" className="btn" disabled={pending} onClick={saveRole}>{pending ? "Saving…" : "Save"}</button>
              </span>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}

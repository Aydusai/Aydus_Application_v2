"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { saveRoleAppsAction, saveAppAction, deleteAppAction, deleteRoleAction } from "@/app/(portal)/access/actions";
import type { AppsAndRolesData, Person } from "@/lib/access/queries";
import { CONNECTOR_HELP, TIERS, TIER_LABELS, type ConnectorKey, type Tier } from "@/lib/access/types";
import { Modal, Field, Toggle, Banner, monoArea } from "@/app/(portal)/access/ui";
import { PersonAvatar } from "@/app/(portal)/avatar";

type RoleApps = Record<string, { appId: string; level: string }[]>; // keyed by role name
type App = AppsAndRolesData["apps"][number];

const PLUS = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>;
const DOTS = <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>;
const X = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>;
const NEW_CAT = "__new__";

/** How access is given, in plain words, most used first. */
const PLATFORMS: { key: ConnectorKey; label: string; help: string }[] = [
  { key: "manual", label: "Someone gives access by hand", help: "Creates a to-do for the person below when someone needs access." },
  { key: "google_login", label: "Sign in with Google", help: "They sign in with their Aydus Google account. Nothing to set up per person." },
  { key: "bitwarden", label: "Shared login (Bitwarden)", help: "Shares the login through a Bitwarden collection, set under More settings." },
  { key: "google_workspace", label: "Google Workspace account", help: "Creates their Aydus Google account. Only for Google Workspace itself." },
  { key: "google_group", label: "Google Group", help: "Adds them to a Google Group, set under More settings." },
  { key: "sideshift", label: "SideShift (connected)", help: "Only for the SideShift app: adds them to the SideShift team through its API." },
  { key: "instantly", label: "Instantly (connected)", help: "Only for the Instantly app: adds them to the Instantly workspace through its API." },
  { key: "scim", label: "SCIM (advanced)", help: "For tools that support SCIM. Needs settings under More settings." },
  { key: "mock", label: "Test only (simulated)", help: "Pretends to give access. For testing; gives no real access." },
];
const tierFor = (c: ConnectorKey): Tier => (c === "manual" || c === "mock" ? "C" : c.startsWith("google") ? "A" : "B");

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Up to five faces, then "+3". Hover shows every name. */
function People({ list, empty }: { list: Person[]; empty: string }) {
  if (list.length === 0) return <span className="ar-none">{empty}</span>;
  const names = list.map((p) => p.name).join(", ");
  return (
    <span className="ar-people" title={names} aria-label={names}>
      <span className="ar-faces" aria-hidden="true">
        {list.slice(0, 5).map((p) => <span key={p.id} className="ar-face"><PersonAvatar name={p.name} userId={p.id} size={26} decorative /></span>)}
      </span>
      <span className="ar-people-txt">
        {list.length <= 2 ? names : `${list[0].name.split(" ")[0]}, ${list[1].name.split(" ")[0]} and ${list.length - 2} more`}
      </span>
    </span>
  );
}

/**
 * Apps and roles. Every person has a role; a role decides the apps they get
 * when they join. Two views of the same thing: by role (who has it, which
 * apps it gets) and by app (who has access now, which roles get it).
 */
export function AppsAndRoles({ data }: { data: AppsAndRolesData }) {
  const router = useRouter();
  const initial = useMemo<RoleApps>(() => Object.fromEntries(data.roles.map((r) => [r.designation, r.apps])), [data.roles]);
  const [state, setState] = useState<RoleApps>(initial);
  const [added, setAdded] = useState<string[]>([]); // new roles, not saved yet
  const [view, setView] = useState<"roles" | "apps">("roles");
  const [editing, setEditing] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ role: string; rect: DOMRect } | null>(null);
  const [appForm, setAppForm] = useState<App | "new" | null>(null);
  const [roleForm, setRoleForm] = useState(false);
  const [showUnused, setShowUnused] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startT] = useTransition();
  useEffect(() => { setState(initial); setAdded([]); }, [initial]);

  const appById = useMemo(() => new Map(data.apps.map((a) => [a.id, a])), [data.apps]);
  const roleNames = [...data.roles.map((r) => r.designation), ...added];
  const changed = roleNames.filter((n) => added.includes(n) || JSON.stringify(state[n] ?? []) !== JSON.stringify(initial[n] ?? []));
  const dirty = changed.length > 0;
  const setApps = (role: string, apps: { appId: string; level: string }[]) => { setMsg(null); setState((s) => ({ ...s, [role]: apps })); };

  function save() {
    startT(async () => {
      const res = await saveRoleAppsAction(changed.map((n) => ({ designation: n, apps: state[n] ?? [] })))
        .catch(() => ({ ok: false, message: "The app was just updated. Reload the page and try again." }));
      if (!res.ok) { setMsg({ ok: false, text: res.message || "Couldn't save." }); return; }
      setEditing(null);
      setMsg({ ok: true, text: "Saved. New joiners get the apps of their role." });
      router.refresh();
    });
  }
  function cancel() { setState(initial); setAdded([]); setEditing(null); setMsg(null); }

  function removeRole(name: string) {
    if (added.includes(name)) { setAdded(added.filter((n) => n !== name)); setEditing(null); return; }
    startT(async () => {
      const res = await deleteRoleAction(name).catch(() => ({ ok: false, message: "Couldn't delete it. Reload and try again." }));
      setMsg(res.ok ? { ok: true, text: `Deleted the ${name} role.` } : { ok: false, text: res.message || "Couldn't delete it." });
      if (res.ok) router.refresh();
    });
  }

  // A role shows when someone has it or it gives apps; empty roles (and the
  // built-in fallback for people with no role) stay out of the way unless asked for.
  const inUse = (r: AppsAndRolesData["roles"][number]) => !r.isDefault && (r.people > 0 || r.apps.length > 0);
  const unusedCount = data.roles.filter((r) => !inUse(r)).length;
  const shownRoles = roleNames.filter((n) => { const r = data.roles.find((x) => x.designation === n); return showUnused || added.includes(n) || editing === n || (r ? inUse(r) : false); });
  const rolesFor = (appId: string) => roleNames.filter((n) => (state[n] ?? []).some((x) => x.appId === appId));

  return (
    <section className="pg-card ar-card" aria-labelledby="ar-h">
      <div className="ar-top">
        <div>
          <h2 id="ar-h" className="ar-title">Apps and roles</h2>
          <p className="ar-lede">Each person&rsquo;s role decides the apps they get when they join.</p>
        </div>
        <div className="ar-top-acts">
          <div className="agr-modes" role="tablist" aria-label="View" style={{ margin: 0 }}>
            <button type="button" role="tab" aria-selected={view === "roles"} className={view === "roles" ? "on" : ""} onClick={() => setView("roles")}>By role</button>
            <button type="button" role="tab" aria-selected={view === "apps"} className={view === "apps" ? "on" : ""} onClick={() => setView("apps")}>By app</button>
          </div>
          {view === "roles" && <button type="button" className="pg-btn" onClick={() => setRoleForm(true)}>{PLUS}Add role</button>}
          <button type="button" className="pg-btn primary" onClick={() => setAppForm("new")}>{PLUS}Add app</button>
        </div>
      </div>
      {msg && <div className={msg.ok ? "clm-ok" : "ops-alert"} role="status" style={{ margin: "0 24px 14px" }}>{msg.text}</div>}

      {view === "roles" ? (
        roleNames.length === 0 ? (
          <p className="pg-empty">No roles yet. Add one, or give people a role under Employees.</p>
        ) : (
          <div className="sb-scroll">
            <table className="sb-t ar-t">
              <thead>
                <tr>
                  <th scope="col" style={{ width: "24%" }}>Role</th>
                  <th scope="col" style={{ width: "26%" }}>People</th>
                  <th scope="col">Apps they get</th>
                  <th scope="col" style={{ width: 56 }}><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {shownRoles.map((name) => {
                  const row = data.roles.find((r) => r.designation === name);
                  const members = row?.members ?? [];
                  const apps = state[name] ?? [];
                  const isEditing = editing === name;
                  // Switched-off apps can be mapped too; they are handed out once switched on.
                  const unused = data.apps.filter((a) => !apps.some((x) => x.appId === a.id));
                  return (
                    <tr key={name} className={isEditing ? "is-editing" : undefined}>
                      <td>
                        <span className="ar-name">{name}</span>
                        <span className="ar-sub">{added.includes(name) ? "New, not saved yet" : plural(apps.length, "app")}</span>
                      </td>
                      <td><People list={members} empty="Nobody yet" /></td>
                      <td>
                        <div className="ar-chips">
                          {apps.length === 0 && !isEditing && <span className="ar-none">No apps yet</span>}
                          {apps.map((x) => {
                            const app = appById.get(x.appId);
                            if (!app) return null;
                            const showLevel = app.levelList.length > 1 && x.level !== app.levelList[0];
                            return isEditing ? (
                              <span key={x.appId} className="ar-chip is-edit">
                                {app.name}
                                {app.levelList.length > 1 && (
                                  <select aria-label={`${app.name} level`} value={x.level}
                                    onChange={(e) => setApps(name, apps.map((y) => (y.appId === x.appId ? { ...y, level: e.target.value } : y)))}>
                                    {app.levelList.map((l) => <option key={l} value={l}>{l}</option>)}
                                  </select>
                                )}
                                <button type="button" aria-label={`Remove ${app.name}`} onClick={() => setApps(name, apps.filter((y) => y.appId !== x.appId))}>{X}</button>
                              </span>
                            ) : (
                              <span key={x.appId} className="ar-chip" title={app.enabled ? undefined : "Switched off: handed out once it is switched on"}>{app.name}{showLevel && <em>{x.level}</em>}{!app.enabled && <em>off</em>}</span>
                            );
                          })}
                          {isEditing && unused.length > 0 && (
                            <select className="ar-add" aria-label={`Add an app for ${name}`} value=""
                              onChange={(e) => {
                                const app = appById.get(e.target.value);
                                if (app) setApps(name, [...apps, { appId: app.id, level: app.levelList[0] ?? "member" }]);
                              }}>
                              <option value="">+ Add app</option>
                              {unused.map((a) => <option key={a.id} value={a.id}>{a.name}{a.enabled ? "" : " (off)"}</option>)}
                            </select>
                          )}
                        </div>
                      </td>
                      <td className="clm-acts">
                        {isEditing ? (
                          <button type="button" className="ax-lnk" onClick={() => setEditing(null)}>Done</button>
                        ) : (
                          <button type="button" className="ar-dots" aria-label={`Options for ${name}`} aria-haspopup="menu"
                            onClick={(e) => setMenu({ role: name, rect: e.currentTarget.getBoundingClientRect() })}>{DOTS}</button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : data.apps.length === 0 ? (
        <p className="pg-empty">No apps yet. Add the tools your team uses, starting with Google Workspace.</p>
      ) : (
        <div className="sb-scroll">
          <table className="sb-t ar-t">
            <thead>
              <tr>
                <th scope="col" style={{ width: "24%" }}>App</th>
                <th scope="col" style={{ width: "30%" }}>Who has access</th>
                <th scope="col">Roles that get it</th>
                <th scope="col" style={{ width: 72 }}><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {data.apps.map((a) => {
                const roles = rolesFor(a.id);
                return (
                  <tr key={a.id}>
                    <td>
                      <span className="ar-name">{a.name}{!a.enabled && <span className="ar-off">Off</span>}</span>
                      <span className="ar-sub">{a.category}</span>
                    </td>
                    <td><People list={a.holders} empty="Nobody yet" /></td>
                    <td>
                      <div className="ar-chips">
                        {roles.length === 0 ? <span className="ar-none">No role gets it</span> : roles.map((r) => <span key={r} className="ar-chip">{r}</span>)}
                      </div>
                    </td>
                    <td className="clm-acts"><button type="button" className="ax-lnk" onClick={() => setAppForm(a)}>Edit</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {view === "roles" && roleNames.length > 0 && (
        <div className="ar-foot">
          <span className="ar-foot-note">
            {dirty ? `${plural(changed.length, "role")} changed` : "Change a role’s apps from its menu, then save."}
            {unusedCount > 0 && <> · <button type="button" className="ar-lnk" onClick={() => setShowUnused(!showUnused)}>{showUnused ? "Hide" : "Show"} {plural(unusedCount, "unused role")}</button></>}
          </span>
          <button type="button" className="pg-btn" onClick={cancel} disabled={pending || !dirty}>Cancel</button>
          <button type="button" className="pg-btn primary" onClick={save} disabled={pending || !dirty}>{pending ? "Saving…" : "Save changes"}</button>
        </div>
      )}

      {menu && (() => {
        const row = data.roles.find((r) => r.designation === menu.role);
        const canDelete = !row || row.people === 0;
        return (
          <RowMenu rect={menu.rect} onClose={() => setMenu(null)}
            items={[
              { label: "Edit apps", onClick: () => { setEditing(menu.role); setMenu(null); } },
              { label: "Remove all apps", onClick: () => { setApps(menu.role, []); setEditing(menu.role); setMenu(null); } },
              ...(canDelete ? [{ label: "Delete role", danger: true, onClick: () => { const n = menu.role; setMenu(null); removeRole(n); } }] : []),
            ]} />
        );
      })()}

      {roleForm && (
        <AddRole existing={roleNames} onClose={() => setRoleForm(false)}
          onAdd={(n) => { setAdded([...added, n]); setState((s) => ({ ...s, [n]: [] })); setEditing(n); setRoleForm(false); setMsg(null); }} />
      )}

      {appForm && (
        <AppForm app={appForm === "new" ? null : appForm} categories={data.categories} roles={roleNames}
          rolesWithApp={appForm === "new" ? [] : rolesFor(appForm.id)}
          onClose={() => setAppForm(null)}
          onSaved={async (appId, level, roles) => {
            // Give the app to the ticked roles, and take it from the unticked ones.
            const rows = roleNames
              .map((n) => {
                const cur = initial[n] ?? [];
                const has = cur.some((x) => x.appId === appId);
                const want = roles.some((r) => same(r, n));
                if (has === want) return null;
                return { designation: n, apps: want ? [...cur, { appId, level }] : cur.filter((x) => x.appId !== appId) };
              })
              .filter((r): r is { designation: string; apps: { appId: string; level: string }[] } => !!r);
            if (rows.length) {
              const res = await saveRoleAppsAction(rows).catch(() => ({ ok: false, message: "Saved the app, but couldn't update the roles." }));
              if (!res.ok) return res.message || "Saved the app, but couldn't update the roles.";
            }
            setAppForm(null);
            setMsg({ ok: true, text: "Saved." });
            router.refresh();
            return null;
          }}
          onDeleted={(text) => { setAppForm(null); setMsg({ ok: true, text }); router.refresh(); }} />
      )}
    </section>
  );
}

function AddRole({ existing, onAdd, onClose }: { existing: string[]; onAdd: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState("");
  const clean = name.trim().replace(/\s+/g, " ");
  const clash = existing.some((n) => same(n, clean));
  return (
    <Modal title="Add a role" onClose={onClose} width={440}
      footer={<>
        <button type="button" className="pg-btn" onClick={onClose}>Cancel</button>
        <button type="button" className="pg-btn primary" disabled={!clean || clash} onClick={() => onAdd(clean)}>Add role</button>
      </>}>
      <div className="ax-form">
        <Field label="Role name" hint={clash ? "That role already exists." : "Then pick the apps it gets, and save."}>
          <input className="ax-input" autoFocus value={name} maxLength={60} placeholder="e.g. Video Editor"
            onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && clean && !clash) onAdd(clean); }} />
        </Field>
      </div>
    </Modal>
  );
}

/**
 * Add or edit an app: the few things that matter up front (name, category,
 * who looks after it, which roles get it); how access is given sits under
 * More settings, set to "the owner gives access by hand" unless changed.
 */
function AppForm({ app, categories, roles, rolesWithApp, onClose, onSaved, onDeleted }: {
  app: App | null; categories: string[]; roles: string[]; rolesWithApp: string[];
  onClose: () => void;
  onSaved: (appId: string, level: string, roles: string[]) => Promise<string | null>;
  onDeleted: (message: string) => void;
}) {
  const [name, setName] = useState(app?.name ?? "");
  const [category, setCategory] = useState(app?.category ?? (categories.includes("General") ? "General" : categories[0] ?? "General"));
  const [newCat, setNewCat] = useState(false);
  const [owner, setOwner] = useState(app?.ownerEmail ?? "");
  const [picked, setPicked] = useState<string[]>(rolesWithApp);
  const [more, setMore] = useState(false);
  const [connector, setConnector] = useState<ConnectorKey>((app?.connector as ConnectorKey) ?? "manual");
  const [tier, setTier] = useState<Tier>((app?.tier as Tier) ?? "C");
  const platform = PLATFORMS.find((p) => p.key === connector);
  const [levels, setLevels] = useState(app?.levels ?? "member");
  const [config, setConfig] = useState(app?.config ?? "{}");
  const [identity, setIdentity] = useState(app?.identity ?? false);
  const [enabled, setEnabled] = useState(app?.enabled ?? true);
  const [error, setError] = useState("");
  const [pending, startT] = useTransition();

  function save() {
    setError("");
    if (!name.trim()) { setError("Name the app."); return; }
    if (!category.trim()) { setError("Pick a category."); return; }
    startT(async () => {
      const res = await saveAppAction({
        id: app?.id, name: name.trim(), key: app?.key, category: category.trim(), tier, connector, config, levels,
        ownerEmail: owner.trim() || undefined, identity, enabled, notes: app?.notes ?? undefined, sortOrder: app?.sortOrder ?? 100,
      }).catch(() => ({ ok: false, message: "The app was just updated. Reload the page and try again.", id: undefined }));
      if (!res.ok || !res.id) { setError(res.message || "Couldn't save the app."); return; }
      const firstLevel = levels.split(",").map((l) => l.trim()).filter(Boolean)[0] || "member";
      const err = await onSaved(res.id, firstLevel, picked);
      if (err) setError(err);
    });
  }
  function remove() {
    if (!app) return;
    if (!confirm(`Delete ${app.name}? If anyone has had access through it, it's switched off instead.`)) return;
    startT(async () => {
      const res = await deleteAppAction(app.id).catch(() => ({ ok: false, message: "Couldn't delete it." }));
      if (!res.ok) { setError(res.message || "Couldn't delete it."); return; }
      onDeleted(res.message || `Deleted ${app.name}.`);
    });
  }

  return (
    <Modal title={app ? `Edit ${app.name}` : "Add an app"} onClose={onClose} width={560}
      footer={<>
        {app && <button type="button" className="pg-btn ar-del" onClick={remove} disabled={pending}>Delete</button>}
        <span style={{ flex: 1 }} />
        <button type="button" className="pg-btn" onClick={onClose}>Cancel</button>
        <button type="button" className="pg-btn primary" disabled={pending} onClick={save}>{pending ? "Saving…" : app ? "Save" : "Add app"}</button>
      </>}>
      <div className="ax-form">
        <Field label="App name">
          <input className="ax-input" autoFocus={!app} value={name} maxLength={80} placeholder="e.g. Notion" onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="How they get access" hint={platform?.help}>
          <select className="ax-input" value={connector} onChange={(e) => { const c = e.target.value as ConnectorKey; setConnector(c); setTier(tierFor(c)); }}>
            {PLATFORMS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
        </Field>
        {connector === "manual" && (
          <Field label="Who gives access" hint="Gets the to-do when someone joins or leaves.">
            <input className="ax-input" type="email" value={owner} placeholder="name@aydus.co" onChange={(e) => setOwner(e.target.value)} />
          </Field>
        )}
        <fieldset className="ar-roles">
          <legend>Roles that get it</legend>
          {roles.length === 0 ? <span className="ar-none">No roles yet. Add one first.</span> : (
            <div className="ar-role-picks">
              {roles.map((r) => {
                const on = picked.some((p) => same(p, r));
                return (
                  <label key={r} className={`ar-pick${on ? " on" : ""}`}>
                    <input type="checkbox" checked={on} onChange={() => setPicked(on ? picked.filter((p) => !same(p, r)) : [...picked, r])} />
                    {r}
                  </label>
                );
              })}
            </div>
          )}
        </fieldset>

        <button type="button" className="ar-more" aria-expanded={more} onClick={() => setMore(!more)}>
          {more ? "Hide" : "More"} settings <span className="ar-more-sub">{category}{enabled ? "" : " · Off"}</span>
        </button>
        {more && (
          <div className="ar-more-body">
            <div className="ax-grid">
              <Field label="Category">
                {newCat ? (
                  <span style={{ display: "flex", gap: 6 }}>
                    <input className="ax-input" autoFocus value={category} maxLength={40} placeholder="e.g. Design" style={{ flex: 1, minWidth: 0 }} onChange={(e) => setCategory(e.target.value)} />
                    <button type="button" className="pg-btn" onClick={() => { setNewCat(false); setCategory(categories[0] ?? "General"); }}>Cancel</button>
                  </span>
                ) : (
                  <select className="ax-input" value={categories.includes(category) ? category : ""}
                    onChange={(e) => { if (e.target.value === NEW_CAT) { setNewCat(true); setCategory(""); } else setCategory(e.target.value); }}>
                    {!categories.includes(category) && <option value="">{category || "Choose"}</option>}
                    {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                    <option value={NEW_CAT}>+ New category…</option>
                  </select>
                )}
              </Field>
              {connector !== "manual" && (
                <Field label="Owner (optional)" hint="Gets told about problems with this app.">
                  <input className="ax-input" type="email" value={owner} placeholder="name@aydus.co" onChange={(e) => setOwner(e.target.value)} />
                </Field>
              )}
              <Field label="Tier">
                <select className="ax-input" value={tier} onChange={(e) => setTier(e.target.value as Tier)}>
                  {TIERS.map((t) => <option key={t} value={t}>{TIER_LABELS[t]}</option>)}
                </select>
              </Field>
              <Field label="Access levels" hint="Comma-separated, e.g. member,admin">
                <input className="ax-input" value={levels} onChange={(e) => setLevels(e.target.value)} />
              </Field>
            </div>
            {connector !== "manual" && (
              <Field label="Settings (JSON)" hint={CONNECTOR_HELP[connector]}>
                <textarea className="ax-input" style={monoArea} value={config} onChange={(e) => setConfig(e.target.value)} spellCheck={false} />
              </Field>
            )}
            <div className="ax-flags">
              <span className="ax-flag"><Toggle on={enabled} label="On" onClick={() => setEnabled(!enabled)} /> On</span>
              <span className="ax-flag"><Toggle on={identity} label="Identity app" onClick={() => setIdentity(!identity)} /> Identity app (set up first, e.g. Google Workspace)</span>
            </div>
          </div>
        )}
        {error && <Banner kind="err">{error}</Banner>}
      </div>
    </Modal>
  );
}

function RowMenu({ rect, items, onClose }: { rect: DOMRect; items: { label: string; danger?: boolean; onClick: () => void }[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    ref.current?.querySelector<HTMLButtonElement>("button")?.focus();
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [onClose]);
  return createPortal(
    <div ref={ref} role="menu" className="ar-menu" style={{ top: rect.bottom + 6, left: Math.max(8, rect.right - 180) }}>
      {items.map((i) => (
        <button key={i.label} type="button" role="menuitem" className={i.danger ? "is-red" : ""} onClick={i.onClick}>{i.label}</button>
      ))}
    </div>,
    document.body,
  );
}

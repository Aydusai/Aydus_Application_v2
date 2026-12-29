"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { saveRoleAppsAction, saveAppAction, deleteAppAction, deleteRoleAction, checkBitwardenCollectionAction } from "@/app/(portal)/access/actions";
import type { AppsAndRolesData, Person } from "@/lib/access/queries";
import { CONNECTOR_LABELS, type ConnectorKey, type Tier } from "@/lib/access/types";
import { Modal, Field, Toggle, Banner } from "@/app/(portal)/access/ui";
import { PersonAvatar } from "@/app/(portal)/avatar";

type App = AppsAndRolesData["apps"][number];
type Role = AppsAndRolesData["roles"][number];
type Pick = { appId: string; level: string };

const PLUS = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>;
const DOTS = <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>;
const CHECK = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;

const GUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
/** A collection id from whatever was pasted: the id itself, or a Bitwarden page address (its collectionId, else its last id). */
function collectionIdFrom(text: string): string {
  const t = text.trim();
  const param = /collectionId=([0-9a-f-]{36})/i.exec(t);
  if (param) return param[1].toLowerCase();
  const all = t.match(GUID);
  return all ? all[all.length - 1].toLowerCase() : "";
}
/** The collection an app's config points at, and the config without it. */
function collectionOf(config: string | undefined): { id: string; cfg: Record<string, unknown> } {
  let cfg: Record<string, unknown> = {};
  try { const p = JSON.parse(config || "{}"); if (p && typeof p === "object" && !Array.isArray(p)) cfg = p; } catch { /* keep empty */ }
  const first = Array.isArray(cfg.collections) ? cfg.collections[0] : undefined;
  const id = typeof first === "string" ? first : first && typeof first === "object" ? String((first as { id?: unknown }).id ?? "") : "";
  return { id, cfg };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const same = (a: string, b: string) => a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase();
/** How an app is given, in plain words. Connections other than "by hand" are set up by the tech team. */
const howGiven = (a: App) => (a.connector === "manual" ? "Given by hand" : a.connector === "google_login" ? "Sign in with Google" : a.connector === "bitwarden" ? (/^[0-9a-f]{8}-/i.test(collectionOf(a.config).id) ? "Shared login (Bitwarden)" : "Bitwarden · collection not linked yet") : CONNECTOR_LABELS[a.connector as ConnectorKey] ?? a.connector);

/** Up to five faces, then names. Hover shows every name. */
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
 * Apps and roles. Each person has a role, and a role decides the apps they get
 * when they join. Add a role (or click one) to tick its apps; it saves at once.
 * The app list is set up by the tech team; here you can add a tool that's
 * given by hand, and switch apps on or off.
 */
export function AppsAndRoles({ data }: { data: AppsAndRolesData }) {
  const router = useRouter();
  const [view, setView] = useState<"roles" | "apps">("roles");
  const [roleForm, setRoleForm] = useState<Role | "new" | null>(null);
  const [appForm, setAppForm] = useState<App | "new" | null>(null);
  const [menu, setMenu] = useState<{ role: Role; rect: DOMRect } | null>(null);
  const [showUnused, setShowUnused] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [, startT] = useTransition();

  const appById = useMemo(() => new Map(data.apps.map((a) => [a.id, a])), [data.apps]);
  // A role shows when someone has it or it gives apps; the built-in fallback
  // for people with no role, and empty roles, stay out of the way.
  const inUse = (r: Role) => !r.isDefault && (r.people > 0 || r.apps.length > 0);
  const unused = data.roles.filter((r) => !inUse(r));
  const shown = data.roles.filter((r) => showUnused || inUse(r));
  const rolesFor = (appId: string) => data.roles.filter((r) => r.apps.some((x) => x.appId === appId)).map((r) => r.designation);

  function removeRole(r: Role) {
    if (!confirm(`Delete the ${r.designation} role? Nobody has it. Its app list is deleted too.`)) return;
    startT(async () => {
      const res = await deleteRoleAction(r.designation).catch(() => ({ ok: false, message: "Couldn't delete it. Reload and try again." }));
      setMsg(res.ok ? { ok: true, text: `Deleted the ${r.designation} role.` } : { ok: false, text: res.message || "Couldn't delete it." });
      if (res.ok) router.refresh();
    });
  }
  const done = (text: string) => { setRoleForm(null); setAppForm(null); setMsg({ ok: true, text }); router.refresh(); };

  return (
    <section className="pg-card ar-card" aria-labelledby="ar-h">
      <div className="ar-top">
        <div>
          <h2 id="ar-h" className="ar-title">Apps and roles</h2>
          <p className="ar-lede">Each person&rsquo;s role decides the apps they get when they join.</p>
        </div>
        <div className="ar-top-acts">
          <div className="agr-modes" role="tablist" aria-label="View" style={{ margin: 0 }}>
            <button type="button" role="tab" aria-selected={view === "roles"} className={view === "roles" ? "on" : ""} onClick={() => setView("roles")}>Roles</button>
            <button type="button" role="tab" aria-selected={view === "apps"} className={view === "apps" ? "on" : ""} onClick={() => setView("apps")}>Apps</button>
          </div>
          {view === "roles"
            ? <button type="button" className="pg-btn primary" onClick={() => { setMsg(null); setRoleForm("new"); }}>{PLUS}Add role</button>
            : <button type="button" className="pg-btn primary" onClick={() => { setMsg(null); setAppForm("new"); }}>{PLUS}Add app</button>}
        </div>
      </div>
      {msg && <div className={msg.ok ? "clm-ok" : "ops-alert"} role="status" style={{ margin: "0 24px 14px" }}>{msg.text}</div>}

      {view === "roles" ? (
        shown.length === 0 ? (
          <p className="pg-empty">No roles yet. Add one, then tick the apps it gets.</p>
        ) : (
          <div className="sb-scroll">
            <table className="sb-t ar-t">
              <thead>
                <tr>
                  <th scope="col" style={{ width: "22%" }}>Role</th>
                  <th scope="col" style={{ width: "26%" }}>People in this role</th>
                  <th scope="col">Apps they get</th>
                  <th scope="col" style={{ width: 56 }}><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.designation} className="ar-row" onClick={() => { setMsg(null); setRoleForm(r); }}>
                    <td>
                      <button type="button" className="ar-name ar-name-btn" onClick={(e) => { e.stopPropagation(); setMsg(null); setRoleForm(r); }}>{r.designation}</button>
                      <span className="ar-sub">{plural(r.people, "person", "people")}</span>
                    </td>
                    <td><People list={r.members} empty="Nobody yet" /></td>
                    <td>
                      <div className="ar-chips">
                        {r.apps.length === 0 && <span className="ar-none">No apps yet</span>}
                        {r.apps.map((x) => {
                          const app = appById.get(x.appId);
                          if (!app) return null;
                          const showLevel = app.levelList.length > 1 && x.level !== app.levelList[0];
                          return (
                            <span key={x.appId} className="ar-chip" title={app.enabled ? undefined : "Switched off: handed out once it's switched on"}>
                              {app.name}{showLevel && <em>{x.level}</em>}{!app.enabled && <em>off</em>}
                            </span>
                          );
                        })}
                      </div>
                    </td>
                    <td className="clm-acts" onClick={(e) => e.stopPropagation()}>
                      <button type="button" className="ar-dots" aria-label={`Options for ${r.designation}`} aria-haspopup="menu"
                        onClick={(e) => setMenu({ role: r, rect: e.currentTarget.getBoundingClientRect() })}>{DOTS}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : (
        <div className="sb-scroll">
          <table className="sb-t ar-t">
            <thead>
              <tr>
                <th scope="col" style={{ width: "24%" }}>App</th>
                <th scope="col" style={{ width: "28%" }}>Who has access</th>
                <th scope="col">Roles that get it</th>
                <th scope="col" style={{ width: 72 }}><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {data.apps.map((a) => {
                const roles = rolesFor(a.id);
                return (
                  <tr key={a.id} className="ar-row" onClick={() => { setMsg(null); setAppForm(a); }}>
                    <td>
                      <span className="ar-name">{a.name}{!a.enabled && <span className="ar-off">Off</span>}</span>
                      <span className="ar-sub">{howGiven(a)}</span>
                    </td>
                    <td><People list={a.holders} empty="Nobody yet" /></td>
                    <td>
                      <div className="ar-chips">
                        {roles.length === 0 ? <span className="ar-none">No role gets it</span> : roles.map((r) => <span key={r} className="ar-chip">{r}</span>)}
                      </div>
                    </td>
                    <td className="clm-acts"><button type="button" className="ax-lnk" onClick={(e) => { e.stopPropagation(); setMsg(null); setAppForm(a); }}>Edit</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {view === "roles" && unused.length > 0 && (
        <div className="ar-foot">
          <span className="ar-foot-note">
            Click a role to change its apps. · <button type="button" className="ar-lnk" onClick={() => setShowUnused(!showUnused)}>{showUnused ? "Hide" : "Show"} {plural(unused.length, "unused role")}</button>
          </span>
        </div>
      )}

      {menu && (
        <RowMenu rect={menu.rect} onClose={() => setMenu(null)}
          items={[
            { label: "Change apps", onClick: () => { setRoleForm(menu.role); setMenu(null); } },
            ...(menu.role.people === 0 ? [{ label: "Delete role", danger: true, onClick: () => { const r = menu.role; setMenu(null); removeRole(r); } }] : []),
          ]} />
      )}

      {roleForm && (
        <RoleForm role={roleForm === "new" ? null : roleForm} apps={data.apps} roles={data.roles}
          onClose={() => setRoleForm(null)} onSaved={done} />
      )}

      {appForm && (
        <AppForm app={appForm === "new" ? null : appForm} roles={data.roles}
          onClose={() => setAppForm(null)} onSaved={done} />
      )}
    </section>
  );
}

/**
 * A role and its apps: name it (new roles), tick the apps, pick a level where
 * an app has more than one. Saves at once.
 */
function RoleForm({ role, apps, roles, onClose, onSaved }: {
  role: Role | null; apps: App[]; roles: Role[];
  onClose: () => void; onSaved: (message: string) => void;
}) {
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<Pick[]>(role?.apps ?? []);
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const [pending, startT] = useTransition();
  const clean = (role?.designation ?? name).trim().replace(/\s+/g, " ");
  const clash = !role && !!clean && roles.some((r) => same(r.designation, clean));
  const list = apps.filter((a) => !q.trim() || a.name.toLowerCase().includes(q.trim().toLowerCase()));

  const toggle = (a: App) => setPicked((p) => (p.some((x) => x.appId === a.id) ? p.filter((x) => x.appId !== a.id) : [...p, { appId: a.id, level: a.levelList[0] ?? "member" }]));

  function save() {
    setError("");
    if (!clean) { setError("Name the role."); return; }
    if (clash) { setError("That role already exists. Click it in the list to change its apps."); return; }
    startT(async () => {
      const res = await saveRoleAppsAction([{ designation: clean, apps: picked }])
        .catch(() => ({ ok: false, message: "The app was just updated. Reload the page and try again." }));
      if (!res.ok) { setError(res.message || "Couldn't save."); return; }
      onSaved(role ? `Saved. New joiners with the ${clean} role get ${plural(picked.length, "app")}.` : `Added the ${clean} role with ${plural(picked.length, "app")}. Pick it as someone's role under Employees.`);
    });
  }

  return (
    <Modal title={role ? role.designation : "Add a role"} onClose={onClose} width={600}
      footer={<>
        <span className="ar-modal-note">{plural(picked.length, "app")} ticked</span>
        <button type="button" className="pg-btn" onClick={onClose}>Cancel</button>
        <button type="button" className="pg-btn primary" disabled={pending || !clean || clash} onClick={save}>{pending ? "Saving…" : role ? "Save" : "Add role"}</button>
      </>}>
      <div className="ax-form">
        {role ? (
          <div className="ar-role-who">
            <span className="ar-role-who-h">People in this role</span>
            <People list={role.members} empty="Nobody yet. Pick this role for someone under Employees." />
          </div>
        ) : (
          <Field label="Role name" hint={clash ? "That role already exists." : undefined}>
            <input className="ax-input" autoFocus value={name} maxLength={60} placeholder="e.g. Video Editor" onChange={(e) => setName(e.target.value)} />
          </Field>
        )}
        <div className="ar-apps-h">
          <span>Apps this role gets</span>
          <input className="ax-input ar-apps-q" value={q} placeholder="Search apps" aria-label="Search apps" onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="ar-apps" role="group" aria-label="Apps this role gets">
          {list.length === 0 && <span className="ar-none">No app called that.</span>}
          {list.map((a) => {
            const p = picked.find((x) => x.appId === a.id);
            return (
              <div key={a.id} className={`ar-app${p ? " on" : ""}`}>
                <button type="button" className="ar-app-btn" aria-pressed={!!p} onClick={() => toggle(a)}>
                  <span className="ar-box" aria-hidden="true">{p && CHECK}</span>
                  <span className="ar-app-name">{a.name}</span>
                  {!a.enabled && <span className="ar-off" title="Handed out once it's switched on">Off</span>}
                </button>
                {p && a.levelList.length > 1 && (
                  <select className="ar-level" aria-label={`${a.name} access level`} value={p.level}
                    onChange={(e) => setPicked(picked.map((x) => (x.appId === a.id ? { ...x, level: e.target.value } : x)))}>
                    {a.levelList.map((l) => <option key={l} value={l}>{l}</option>)}
                  </select>
                )}
              </div>
            );
          })}
        </div>
        <p className="ar-hint">Apps marked Off stay ticked but are only handed out once they&rsquo;re switched on.</p>
        {error && <Banner kind="err">{error}</Banner>}
      </div>
    </Modal>
  );
}

/**
 * Add a tool that's given by hand, or edit an app: its name, who gives access
 * (for tools given by hand), which roles get it, and on or off. How access is
 * given through a connection (Google, Bitwarden, an API) is set up by the
 * tech team and kept as it is.
 */
function AppForm({ app, roles, onClose, onSaved }: {
  app: App | null; roles: Role[];
  onClose: () => void; onSaved: (message: string) => void;
}) {
  const [kind, setKind] = useState<"hand" | "bitwarden">(app?.connector === "bitwarden" ? "bitwarden" : "hand");
  const byHand = app ? app.connector === "manual" : kind === "hand";
  const isBw = app ? app.connector === "bitwarden" : kind === "bitwarden";
  const current = collectionOf(app?.config);
  const linkedNow = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(current.id);
  const [colText, setColText] = useState(linkedNow ? current.id : "");
  const colId = collectionIdFrom(colText);
  const [name, setName] = useState(app?.name ?? "");
  const [owner, setOwner] = useState(app?.ownerEmail ?? "");
  const [enabled, setEnabled] = useState(app?.enabled ?? true);
  const has = (r: Role) => !!app && r.apps.some((x) => x.appId === app.id);
  const [picked, setPicked] = useState<string[]>(roles.filter(has).map((r) => r.designation));
  const [error, setError] = useState("");
  const [pending, startT] = useTransition();
  const pickable = roles.filter((r) => !r.isDefault);

  function save() {
    setError("");
    if (!name.trim()) { setError("Name the app."); return; }
    if (byHand && owner.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(owner.trim())) { setError("Who gives access must be an email address."); return; }
    if (isBw && colText.trim() && !colId) { setError("That isn't a Bitwarden collection ID or link."); return; }
    if (isBw && !colId && (enabled || !app)) { setError("Paste the Bitwarden collection first. Without it nobody can be given access."); return; }
    startT(async () => {
      let config = app?.config ?? "{}";
      if (isBw && colId && colId !== current.id) {
        const chk = await checkBitwardenCollectionAction(colId).catch(() => ({ ok: false, found: null as boolean | null, message: "Couldn't check the collection." }));
        if (!chk.ok) { setError(chk.message || "Couldn't check the collection."); return; }
        if (chk.found === false) { setError("Bitwarden has no collection with that ID. Copy it again from the collection's page."); return; }
        const prev = Array.isArray(current.cfg.collections) ? current.cfg.collections[0] : undefined;
        const entry = prev && typeof prev === "object" ? { ...(prev as object), id: colId } : colId;
        config = JSON.stringify({ ...current.cfg, collections: [entry] });
      }
      const res = await saveAppAction({
        id: app?.id, name: name.trim(), key: app?.key, category: app?.category ?? (isBw ? "Shared login" : "General"),
        tier: (app?.tier as Tier) ?? (isBw ? "B" : "C"), connector: (app?.connector as ConnectorKey) ?? (isBw ? "bitwarden" : "manual"), config,
        levels: app?.levels ?? "member", ownerEmail: owner.trim() || undefined, identity: app?.identity ?? false, enabled,
        notes: app?.notes ?? undefined, sortOrder: app?.sortOrder ?? 100,
      }).catch(() => ({ ok: false, message: "The app was just updated. Reload the page and try again.", id: undefined }));
      if (!res.ok || !res.id) { setError(res.message || "Couldn't save the app."); return; }
      const appId = res.id;
      const level = (app?.levelList[0]) ?? "member";
      // Give the app to the ticked roles and take it from the unticked ones.
      const rows = roles
        .map((r) => {
          const had = r.apps.some((x) => x.appId === appId);
          const want = picked.some((p) => same(p, r.designation));
          if (had === want) return null;
          return { designation: r.designation, apps: want ? [...r.apps, { appId, level }] : r.apps.filter((x) => x.appId !== appId) };
        })
        .filter((r): r is { designation: string; apps: Pick[] } => !!r);
      if (rows.length) {
        const r2 = await saveRoleAppsAction(rows).catch(() => ({ ok: false, message: "Saved the app, but couldn't update the roles." }));
        if (!r2.ok) { setError(r2.message || "Saved the app, but couldn't update the roles."); return; }
      }
      onSaved(app ? `Saved ${name.trim()}.` : `Added ${name.trim()}.`);
    });
  }
  function remove() {
    if (!app) return;
    if (!confirm(`Delete ${app.name}? If anyone has had access through it, it's switched off instead.`)) return;
    startT(async () => {
      const res = await deleteAppAction(app.id).catch(() => ({ ok: false, message: "Couldn't delete it." }));
      if (!res.ok) { setError(res.message || "Couldn't delete it."); return; }
      onSaved(res.message || `Deleted ${app.name}.`);
    });
  }

  return (
    <Modal title={app ? app.name : "Add an app"} onClose={onClose} width={560}
      footer={<>
        {app && byHand && <button type="button" className="pg-btn ar-del" onClick={remove} disabled={pending}>Delete</button>}
        <span style={{ flex: 1 }} />
        <button type="button" className="pg-btn" onClick={onClose}>Cancel</button>
        <button type="button" className="pg-btn primary" disabled={pending} onClick={save}>{pending ? "Saving…" : app ? "Save" : "Add app"}</button>
      </>}>
      <div className="ax-form">
        {!app && (
          <>
            <div className="agr-modes" role="radiogroup" aria-label="How access is given" style={{ margin: 0, alignSelf: "flex-start" }}>
              <button type="button" role="radio" aria-checked={kind === "bitwarden"} className={kind === "bitwarden" ? "on" : ""} onClick={() => setKind("bitwarden")}>Shared login (Bitwarden)</button>
              <button type="button" role="radio" aria-checked={kind === "hand"} className={kind === "hand" ? "on" : ""} onClick={() => setKind("hand")}>Given by hand</button>
            </div>
            <p className="ar-explain">
              {kind === "bitwarden"
                ? "The login is saved in a Bitwarden collection. When a person with one of the roles below joins, they're added to that collection automatically, and removed when they leave. Nobody sees the password in this app."
                : "For a tool someone sets up by hand. When a person with one of the roles below joins, the person who gives access gets a to-do to add them, and another to remove them when they leave."}
            </p>
          </>
        )}
        <Field label="App name">
          <input className="ax-input" autoFocus={!app} value={name} maxLength={80} placeholder="e.g. Canva" onChange={(e) => setName(e.target.value)} />
        </Field>
        {isBw ? (
          <Field label="Bitwarden collection" hint={colId ? (linkedNow && colId === current.id ? "Linked." : "Checked with Bitwarden when you save.") : "In Bitwarden, open the collection that holds this login, copy the page address and paste it here."}>
            <input className="ax-input" value={colText} placeholder="Paste the collection's link or ID" spellCheck={false} onChange={(e) => setColText(e.target.value)} />
          </Field>
        ) : byHand ? (
          <Field label="Who gives access" hint="Their email. They get the to-do. Leave blank and the admin who onboards the person gets it.">
            <input className="ax-input" type="email" value={owner} placeholder="name@aydus.co" onChange={(e) => setOwner(e.target.value)} />
          </Field>
        ) : (
          <div className="ar-connected">
            <b>{howGiven(app!)}</b>
            <span>Access is given automatically through this connection. It&rsquo;s set up by the tech team.</span>
          </div>
        )}
        <fieldset className="ar-roles">
          <legend>Roles that get it</legend>
          {pickable.length === 0 ? <span className="ar-none">No roles yet. Add one first.</span> : (
            <div className="ar-role-picks">
              {pickable.map((r) => {
                const on = picked.some((p) => same(p, r.designation));
                return (
                  <label key={r.designation} className={`ar-pick${on ? " on" : ""}`}>
                    <input type="checkbox" checked={on} onChange={() => setPicked(on ? picked.filter((p) => !same(p, r.designation)) : [...picked, r.designation])} />
                    {r.designation}
                  </label>
                );
              })}
            </div>
          )}
        </fieldset>
        {app && (
          <div className="ax-flags">
            <span className="ax-flag"><Toggle on={enabled} label="On" onClick={() => setEnabled(!enabled)} /> {enabled ? "On: new joiners with these roles get it" : "Off: nobody is given it for now"}</span>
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

"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { saveRoleAppsAction } from "@/app/(portal)/access/actions";
import type { AppsAndRolesData } from "@/lib/access/queries";

type RoleApps = Record<string, { appId: string; level: string }[]>; // keyed by designation

const GRID = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>;
const PLUS = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>;
const DOTS = <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>;
const X = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>;

const initials = (s: string) => s.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Apps and roles: every Designation in use is a role, listed with the apps it
 * gets. Edit a row from its menu, then Save changes. Onboard gives people the
 * apps of their designation.
 */
export function AppsAndRoles({ data }: { data: AppsAndRolesData }) {
  const router = useRouter();
  const initial = useMemo<RoleApps>(() => Object.fromEntries(data.roles.map((r) => [r.designation, r.apps])), [data.roles]);
  const [state, setState] = useState<RoleApps>(initial);
  const [editing, setEditing] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ designation: string; rect: DOMRect } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startT] = useTransition();
  useEffect(() => { setState(initial); }, [initial]);

  const appById = useMemo(() => new Map(data.apps.map((a) => [a.id, a])), [data.apps]);
  const changed = data.roles.filter((r) => JSON.stringify(state[r.designation] ?? []) !== JSON.stringify(initial[r.designation] ?? []));
  const dirty = changed.length > 0;

  const setApps = (d: string, apps: { appId: string; level: string }[]) => { setMsg(null); setState((s) => ({ ...s, [d]: apps })); };

  function save() {
    startT(async () => {
      const res = await saveRoleAppsAction(changed.map((r) => ({ designation: r.designation, apps: state[r.designation] ?? [] })))
        .catch(() => ({ ok: false, message: "The app was just updated. Reload the page and try again." }));
      if (!res.ok) { setMsg({ ok: false, text: res.message || "Couldn't save." }); return; }
      setEditing(null);
      setMsg({ ok: true, text: "Saved. Onboarding gives these apps to people with each designation." });
      router.refresh();
    });
  }
  function cancel() { setState(initial); setEditing(null); setMsg(null); }

  return (
    <section className="pg-card ar-card" aria-labelledby="ar-h">
      <div className="pg-card-head">
        <span className="pg-ico">{GRID}</span>
        <div className="pg-card-titles"><h2 id="ar-h" className="pg-card-title">Apps and who gets them</h2></div>
        <div className="ar-head-acts">
          <Link href="/admin/apps/catalog" className="pg-btn">Manage apps</Link>
          <Link href="/admin/apps/catalog?new=1" className="pg-btn primary">{PLUS}Add app</Link>
        </div>
      </div>
      {msg && <div className={msg.ok ? "clm-ok" : "ops-alert"} role="status" style={{ margin: "0 20px 14px" }}>{msg.text}</div>}
      {data.roles.length === 0 ? (
        <p className="pg-empty">No designations yet. Set a Designation on people under Employees, and each one shows up here as a role.</p>
      ) : (
        <div className="sb-scroll">
          <table className="sb-t ar-t">
            <thead>
              <tr>
                <th scope="col" style={{ width: "34%" }}>Roles</th>
                <th scope="col">Apps</th>
                <th scope="col" style={{ width: 56 }}><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {data.roles.map((r) => {
                const apps = state[r.designation] ?? [];
                const isEditing = editing === r.designation;
                const unused = data.apps.filter((a) => a.enabled && !apps.some((x) => x.appId === a.id));
                return (
                  <tr key={r.designation} className={isEditing ? "is-editing" : undefined}>
                    <td>
                      <div className="ar-role">
                        <span className="ar-ini" aria-hidden="true">{initials(r.designation)}</span>
                        <span>
                          <span className="ar-name">{r.designation}</span>
                          <span className="ar-sub">{plural(apps.length, "app")}{r.people === 0 ? " · nobody has this designation yet" : ` · ${plural(r.people, "person", "people")}`}</span>
                        </span>
                      </div>
                    </td>
                    <td>
                      <div className="ar-chips">
                        {apps.length === 0 && !isEditing && <span className="ar-none">No apps yet</span>}
                        {apps.map((x) => {
                          const app = appById.get(x.appId);
                          if (!app) return null;
                          const showLevel = app.levels.length > 1 && x.level !== app.levels[0];
                          return isEditing ? (
                            <span key={x.appId} className="ar-chip is-edit">
                              {app.name}
                              {app.levels.length > 1 && (
                                <select aria-label={`${app.name} level`} value={x.level}
                                  onChange={(e) => setApps(r.designation, apps.map((y) => (y.appId === x.appId ? { ...y, level: e.target.value } : y)))}>
                                  {app.levels.map((l) => <option key={l} value={l}>{l}</option>)}
                                </select>
                              )}
                              <button type="button" aria-label={`Remove ${app.name}`} onClick={() => setApps(r.designation, apps.filter((y) => y.appId !== x.appId))}>{X}</button>
                            </span>
                          ) : (
                            <span key={x.appId} className="ar-chip">{app.name}{showLevel && <em>{x.level}</em>}</span>
                          );
                        })}
                        {isEditing && unused.length > 0 && (
                          <select className="ar-add" aria-label={`Add an app for ${r.designation}`} value=""
                            onChange={(e) => {
                              const app = appById.get(e.target.value);
                              if (app) setApps(r.designation, [...apps, { appId: app.id, level: app.levels[0] ?? "member" }]);
                            }}>
                            <option value="">+ Add app</option>
                            {unused.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                          </select>
                        )}
                      </div>
                    </td>
                    <td className="clm-acts">
                      {isEditing ? (
                        <button type="button" className="ax-lnk" onClick={() => setEditing(null)}>Done</button>
                      ) : (
                        <button type="button" className="ar-dots" aria-label={`Options for ${r.designation}`} aria-haspopup="menu"
                          onClick={(e) => setMenu({ designation: r.designation, rect: e.currentTarget.getBoundingClientRect() })}>{DOTS}</button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {data.roles.length > 0 && (
        <div className="ar-foot">
          <span className="ar-foot-note">{dirty ? `${plural(changed.length, "role")} changed` : "Roles come from each person's Designation."}</span>
          <button type="button" className="pg-btn" onClick={cancel} disabled={pending || !dirty}>Cancel</button>
          <button type="button" className="pg-btn primary" onClick={save} disabled={pending || !dirty}>{pending ? "Saving…" : "Save changes"}</button>
        </div>
      )}
      {menu && <RowMenu rect={menu.rect} onClose={() => setMenu(null)}
        items={[
          { label: "Edit apps", onClick: () => { setEditing(menu.designation); setMenu(null); } },
          { label: "Remove all apps", danger: true, onClick: () => { setApps(menu.designation, []); setEditing(menu.designation); setMenu(null); } },
        ]} />}
    </section>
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

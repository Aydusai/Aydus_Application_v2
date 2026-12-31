"use client";

// Apps and roles > Roles: the table (each role, its default apps, and a line
// per person with their department and their own apps) and the Edit role
// popup. Per-person apps follow src/lib/access/person-apps.ts.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { saveRoleAppsAction, renameRoleAction, setPersonDepartmentAction, createDepartmentAction, savePersonOverridesAction } from "@/app/(portal)/access/actions";
import type { AppsAndRolesData } from "@/lib/access/queries";
import { mergePersonApps, tidyOverrides, type AppOverride } from "@/lib/access/person-apps";
import { Modal, Banner } from "@/app/(portal)/access/ui";
import { PersonAvatar } from "@/app/(portal)/avatar";

export type App = AppsAndRolesData["apps"][number];
export type Role = AppsAndRolesData["roles"][number];
type PersonInfo = AppsAndRolesData["persons"][number];
type Dept = AppsAndRolesData["departments"][number];
type Pick = { appId: string; level: string };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const same = (a: string, b: string) => a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase();

const DOTS = <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>;
const CHEVRON = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>;
const TICK = <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;

/** The "role default apps" mark: a 2x2 grid in a soft circle. */
export function GridIcon({ title }: { title?: string }) {
  return (
    <span className="art-grid" title={title} aria-label={title} role={title ? "img" : undefined} aria-hidden={title ? undefined : true}>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" />
      </svg>
    </span>
  );
}

const TILE_COLOURS: [string, string][] = [
  ["#FFF4E5", "#B45309"], ["#E0E7FF", "#3730A3"], ["#DCFCE7", "#166534"], ["#FCE7F3", "#9D174D"],
  ["#F3E8FF", "#6B21A8"], ["#CCFBF1", "#115E59"], ["#FEF3C7", "#92400E"], ["#E0F2FE", "#075985"],
];
const tileFor = (name: string) => {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TILE_COLOURS[h % TILE_COLOURS.length];
};

/**
 * An app's logo: the favicon of its website when one is set, else a rounded
 * letter tile. Logo only, no box; the app's name is its title and label.
 */
export function AppLogo({ app, size = 20, labelled = true }: { app: Pick2<App, "name" | "domain">; size?: number; labelled?: boolean }) {
  const [broken, setBroken] = useState(false);
  const label = labelled ? { role: "img" as const, "aria-label": app.name, title: app.name } : { "aria-hidden": true as const };
  if (app.domain && !broken) {
    return (
      <span className="art-logo" style={{ width: size, height: size }} {...label}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(app.domain)}&sz=64`} alt="" width={size} height={size} loading="lazy" onError={() => setBroken(true)} />
      </span>
    );
  }
  const [bg, fg] = tileFor(app.name);
  return (
    <span className="art-logo" style={{ width: size, height: size }} {...label}>
      <span className="art-tile" style={{ width: size, height: size, background: bg, color: fg, fontSize: Math.round(size * 0.5) }}>{(app.name.trim()[0] ?? "?").toUpperCase()}</span>
    </span>
  );
}
type Pick2<T, K extends keyof T> = { [P in K]: T[P] };

/** What a person has: role apps minus their removals plus their extras. */
function personView(roleApps: Pick[], overrides: AppOverride[]) {
  const merged = mergePersonApps(roleApps, overrides);
  const roleIds = new Set(roleApps.map((a) => a.appId));
  return {
    extras: merged.filter((a) => a.source === "person").map((a) => a.appId),
    removed: overrides.filter((o) => !o.include && roleIds.has(o.appId)).map((o) => o.appId),
    has: new Set(merged.map((a) => a.appId)),
  };
}

// ─── Roles table ─────────────────────────────────────────────────────

export function RolesTable({ roles, data, appById, onEdit, onMenu }: {
  roles: Role[]; data: AppsAndRolesData; appById: Map<string, App>;
  onEdit: (r: Role) => void; onMenu: (r: Role, rect: DOMRect) => void;
}) {
  const personById = useMemo(() => new Map(data.persons.map((p) => [p.id, p])), [data.persons]);
  const deptById = useMemo(() => new Map(data.departments.map((d) => [d.id, d.name])), [data.departments]);
  const logos = (ids: string[]) => ids.map((id) => appById.get(id)).filter((a): a is App => !!a).map((a) => <AppLogo key={a.id} app={a} />);
  const removedTitle = (ids: string[]) => {
    const names = ids.map((id) => appById.get(id)?.name).filter(Boolean);
    return names.length ? `Role default apps, without ${names.join(", ")}` : "Role default apps";
  };
  return (
    <div className="sb-scroll art-scroll">
      <table className="sb-t ar-t art-t">
        <thead>
          <tr>
            <th scope="col" style={{ width: "20%" }}>Role</th>
            <th scope="col" style={{ width: "28%" }}>People in this role</th>
            <th scope="col" style={{ width: "12%" }}>Department</th>
            <th scope="col">Apps each person has</th>
            <th scope="col" style={{ width: 48 }}><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        {roles.map((r) => {
          const span = 1 + r.members.length;
          const roleAppIds = r.apps.map((a) => a.appId).filter((id) => appById.has(id));
          return (
            <tbody key={r.designation} className="art-g" onClick={() => onEdit(r)}>
              <tr className="art-def">
                <td rowSpan={span} className="art-sp art-role">
                  <button type="button" className="ar-name ar-name-btn" onClick={(e) => { e.stopPropagation(); onEdit(r); }}>{r.designation}</button>
                  <span className="ar-sub">{plural(r.people, "person", "people")}</span>
                </td>
                <td><span className="art-line is-def"><GridIcon />Role default apps</span></td>
                <td />
                <td>{roleAppIds.length ? <span className="art-apps">{logos(roleAppIds)}</span> : <span className="art-apps"><span className="art-dim">None yet</span></span>}</td>
                <td rowSpan={span} className="art-sp art-acts" onClick={(e) => e.stopPropagation()}>
                  <button type="button" className="ar-dots" aria-label={`Options for ${r.designation}`} aria-haspopup="menu"
                    onClick={(e) => onMenu(r, e.currentTarget.getBoundingClientRect())}>{DOTS}</button>
                </td>
              </tr>
              {r.members.map((m) => {
                const info = personById.get(m.id);
                const v = personView(r.apps, info?.overrides ?? []);
                const extras = v.extras.filter((id) => appById.has(id));
                const dept = info?.departmentId ? deptById.get(info.departmentId) : undefined;
                const hasRole = roleAppIds.some((id) => !v.removed.includes(id));
                return (
                  <tr key={m.id}>
                    <td><span className="art-line"><PersonAvatar name={m.name} userId={m.id} size={22} decorative /><span className="art-name">{m.name}</span></span></td>
                    <td>{dept ? <span className="art-dept" title={dept}><span>{dept}</span></span> : <span className="art-dept is-unset">Not set</span>}</td>
                    <td>
                      <span className="art-apps">
                        {hasRole && <GridIcon title={removedTitle(v.removed)} />}
                        {hasRole && extras.length > 0 && <span className="art-plus" aria-hidden="true">+</span>}
                        {logos(extras)}
                        {!hasRole && extras.length === 0 && <span className="art-dim">No apps yet</span>}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}

// ─── Popover: fixed under its button, so the popup's scrolling can't clip it ──

function Popover({ anchor, width, onClose, children, label, role = "dialog" }: {
  anchor: HTMLElement; width: number; onClose: () => void; children: React.ReactNode; label: string; role?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; maxHeight: number; w: number } | null>(null);
  const place = useCallback(() => {
    const r = anchor.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    const w = Math.min(width, vw - 16);
    // Right-aligned to the button when there's room, else kept on screen.
    let left = r.right - w;
    if (left < 8) left = Math.min(r.left, vw - w - 8);
    left = Math.max(8, left);
    const below = vh - r.bottom - 12, above = r.top - 12;
    const h = ref.current?.scrollHeight ?? 320;
    if (below >= Math.min(h, 260) || below >= above) setPos({ top: r.bottom + 6, left, maxHeight: Math.max(140, below), w });
    else { const mh = Math.max(140, above); setPos({ top: Math.max(8, r.top - 6 - Math.min(h, mh)), left, maxHeight: mh, w }); }
  }, [anchor, width]);
  useLayoutEffect(() => { place(); }, [place]);
  useEffect(() => {
    const down = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || anchor.contains(t)) return;
      onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); onClose(); anchor.focus(); }
    };
    const move = (e: Event) => { if (!ref.current?.contains(e.target as Node)) place(); };
    document.addEventListener("mousedown", down);
    window.addEventListener("keydown", key, true);
    window.addEventListener("scroll", move, true);
    window.addEventListener("resize", place);
    return () => {
      document.removeEventListener("mousedown", down);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("scroll", move, true);
      window.removeEventListener("resize", place);
    };
  }, [anchor, onClose, place]);
  return createPortal(
    <div ref={ref} className="art-pop" role={role} aria-label={label}
      style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: pos?.w ?? width, maxHeight: pos?.maxHeight ?? 320 }}
      onClick={(e) => e.stopPropagation()}>
      {children}
    </div>,
    document.body,
  );
}

/** Search and tick apps. Shared by "+ Add app" (the role) and "+ App" (one person). */
function AppPicker({ anchor, apps, checked, label, onToggle, onClose }: {
  anchor: HTMLElement; apps: App[]; checked: Set<string>; label: string;
  onToggle: (a: App) => void; onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const list = apps.filter((a) => !q.trim() || a.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Popover anchor={anchor} width={240} onClose={onClose} label={label}>
      <input className="art-pop-q" autoFocus placeholder="Find an app" aria-label="Find an app" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="art-pop-list" role="group" aria-label={label}>
        {list.length === 0 && <span className="art-pop-none">No app called that.</span>}
        {list.map((a) => {
          const on = checked.has(a.id);
          return (
            <button key={a.id} type="button" role="menuitemcheckbox" aria-checked={on} className={`art-opt${on ? " on" : ""}`} onClick={() => onToggle(a)}>
              <AppLogo app={a} size={18} labelled={false} />
              <span className="art-opt-name">{a.name}</span>
              {!a.enabled && <em title="Handed out once it's switched on">Off</em>}
              <span className={`art-cb${on ? " on" : ""}`} aria-hidden="true">{on && TICK}</span>
            </button>
          );
        })}
      </div>
    </Popover>
  );
}

/** Department: a custom dropdown with "No department" and "+ Add a department". */
function DeptDropdown({ person, value, departments, onPick, onCreate }: {
  person: string; value: string | null; departments: Dept[];
  onPick: (id: string | null) => void; onCreate: (name: string) => Promise<{ ok: boolean; message?: string }>;
}) {
  const btn = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  const [busy, startT] = useTransition();
  const current = departments.find((d) => d.id === value);
  const close = useCallback(() => { setOpen(false); setAdding(false); setName(""); setErr(""); }, []);
  const add = () => {
    const clean = name.trim();
    if (!clean) return;
    startT(async () => {
      const res = await onCreate(clean);
      if (res.ok) close();
      else setErr(res.message || "Couldn't add it.");
    });
  };
  return (
    <>
      <button ref={btn} type="button" className="art-dd" aria-haspopup="listbox" aria-expanded={open}
        aria-label={`Department for ${person}: ${current?.name ?? "not set"}`} onClick={() => (open ? close() : setOpen(true))}>
        {current ? <span>{current.name}</span> : <span className="is-ph">Choose</span>}{CHEVRON}
      </button>
      {open && btn.current && (
        <Popover anchor={btn.current} width={200} onClose={close} label={`Department for ${person}`}>
          <div className="art-pop-list" role="listbox" aria-label={`Department for ${person}`}>
            {departments.map((d) => (
              <button key={d.id} type="button" role="option" aria-selected={d.id === value} className={`art-opt${d.id === value ? " on" : ""}`}
                onClick={() => { onPick(d.id); close(); btn.current?.focus(); }}>
                <span className="art-opt-name">{d.name}</span>{d.id === value && TICK_DARK}
              </button>
            ))}
            <button type="button" role="option" aria-selected={!value} className={`art-opt is-none${!value ? " on" : ""}`}
              onClick={() => { onPick(null); close(); btn.current?.focus(); }}>
              <span className="art-opt-name">No department</span>{!value && TICK_DARK}
            </button>
          </div>
          <div className="art-pop-add">
            {adding ? (
              <>
                <form className="art-pop-new" onSubmit={(e) => { e.preventDefault(); add(); }}>
                  <input autoFocus value={name} maxLength={40} placeholder="Department name" aria-label="New department name" onChange={(e) => { setName(e.target.value); setErr(""); }} />
                  <button type="submit" disabled={busy || !name.trim()}>{busy ? "Adding…" : "Add"}</button>
                </form>
                {err && <div className="art-pop-err" role="alert">{err}</div>}
              </>
            ) : (
              <button type="button" className="art-opt" onClick={() => setAdding(true)}>+ Add a department</button>
            )}
          </div>
        </Popover>
      )}
    </>
  );
}
const TICK_DARK = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#0F172A" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;

// ─── Edit role popup ─────────────────────────────────────────────────

type Draft = { departmentId: string | null; overrides: AppOverride[] };

const sameOverrides = (a: AppOverride[], b: AppOverride[]) => {
  if (a.length !== b.length) return false;
  const key = (o: AppOverride) => `${o.appId}:${o.include ? 1 : 0}`;
  const sa = new Set(a.map(key));
  return b.every((o) => sa.has(key(o)));
};

/**
 * A role: its name, its default apps, and each person in it with their
 * department and their own apps. Saved together with Save.
 */
export function RoleEditor({ role, data, onClose, onSaved }: {
  role: Role | null; data: AppsAndRolesData;
  onClose: () => void; onSaved: (message: string) => void;
}) {
  const apps = data.apps;
  const appById = useMemo(() => new Map(apps.map((a) => [a.id, a])), [apps]);
  const firstLevel = (id: string) => appById.get(id)?.levelList[0] ?? "member";
  const [name, setName] = useState(role?.designation ?? "");
  const [picked, setPicked] = useState<Pick[]>((role?.apps ?? []).filter((a) => appById.has(a.appId)));
  const [departments, setDepartments] = useState<Dept[]>(data.departments);
  const personById = useMemo(() => new Map(data.persons.map((p) => [p.id, p])), [data.persons]);
  const members = role?.members ?? [];
  const initial = useMemo(() => {
    const m = new Map<string, Draft>();
    const roleIds = (role?.apps ?? []).map((a) => a.appId);
    for (const p of members) {
      const info: PersonInfo | undefined = personById.get(p.id);
      m.set(p.id, { departmentId: info?.departmentId ?? null, overrides: tidyOverrides(roleIds, info?.overrides ?? []) });
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [drafts, setDrafts] = useState<Map<string, Draft>>(initial);
  const [picker, setPicker] = useState<{ who: string | "role"; anchor: HTMLElement } | null>(null);
  const [error, setError] = useState("");
  const [pending, startT] = useTransition();
  const clean = name.trim().replace(/\s+/g, " ");
  const renamed = !!role && clean !== role.designation;
  const clash = !!clean && data.roles.some((r) => r !== role && same(r.designation, clean));
  const roleIds = useMemo(() => new Set(picked.map((p) => p.appId)), [picked]);

  const setDraft = (id: string, f: (d: Draft) => Draft) => setDrafts((m) => { const n = new Map(m); n.set(id, f(m.get(id) ?? { departmentId: null, overrides: [] })); return n; });
  const toggleRoleApp = (a: App) => setPicked((p) => (p.some((x) => x.appId === a.id) ? p.filter((x) => x.appId !== a.id) : [...p, { appId: a.id, level: firstLevel(a.id) }]));
  const removeRoleApp = (id: string) => setPicked((p) => p.filter((x) => x.appId !== id));

  /** Tick or untick an app for one person: changes their overrides, never the role. */
  const togglePersonApp = (personId: string, a: App) => setDraft(personId, (d) => {
    const rest = d.overrides.filter((o) => o.appId !== a.id);
    const has = personView(picked, d.overrides).has.has(a.id);
    if (roleIds.has(a.id)) return { ...d, overrides: has ? [...rest, { appId: a.id, include: false, level: firstLevel(a.id) }] : rest };
    return { ...d, overrides: has ? rest : [...rest, { appId: a.id, include: true, level: firstLevel(a.id) }] };
  });

  async function createDept(n: string, personId: string) {
    const res = await createDepartmentAction(n).catch(() => ({ ok: false, message: "Couldn't add it. Try again.", department: undefined }));
    if (!res.ok || !res.department) return { ok: false, message: res.message };
    const d = res.department;
    setDepartments((list) => (list.some((x) => x.id === d.id) ? list : [...list, d]));
    setDraft(personId, (x) => ({ ...x, departmentId: d.id }));
    return { ok: true };
  }

  function save() {
    setError("");
    if (!clean) { setError("Name the role."); return; }
    if (clash) { setError("That role already exists. Click it in the list to change its apps."); return; }
    startT(async () => {
      const fail = { ok: false, message: "The app was just updated. Reload the page and try again." };
      if (role && renamed) {
        const rn = await renameRoleAction(role.designation, clean).catch(() => fail);
        if (!rn.ok) { setError(rn.message || "Couldn't rename the role."); return; }
      }
      const res = await saveRoleAppsAction([{ designation: clean, apps: picked }]).catch(() => fail);
      if (!res.ok) { setError(res.message || "Couldn't save."); return; }
      const ids = [...roleIds];
      const changedOverrides: { userId: string; overrides: AppOverride[] }[] = [];
      for (const p of members) {
        const d = drafts.get(p.id);
        const was = initial.get(p.id);
        if (!d || !was) continue;
        if (d.departmentId !== was.departmentId) {
          const r = await setPersonDepartmentAction(p.id, d.departmentId).catch(() => fail);
          if (!r.ok) { setError(`Saved the role, but couldn't set ${p.name}'s department: ${r.message || "try again"}.`); return; }
        }
        const next = tidyOverrides(ids, d.overrides);
        const before = (personById.get(p.id)?.overrides ?? []);
        if (!sameOverrides(next, before)) changedOverrides.push({ userId: p.id, overrides: next });
      }
      if (changedOverrides.length) {
        const r = await savePersonOverridesAction(changedOverrides).catch(() => fail);
        if (!r.ok) { setError(`Saved the role, but couldn't save each person's apps: ${r.message || "try again"}.`); return; }
      }
      onSaved(role
        ? `Saved${renamed ? ` and renamed from ${role.designation}` : ""}. ${clean} gives ${plural(picked.length, "app")} by default.`
        : `Added the ${clean} role with ${plural(picked.length, "app")}. Pick it as someone's role under Employees.`);
    });
  }

  const pickerApps = picker ? (picker.who === "role" ? roleIds : personView(picked, drafts.get(picker.who)?.overrides ?? []).has) : new Set<string>();
  const pickerName = picker && picker.who !== "role" ? members.find((m) => m.id === picker.who)?.name ?? "" : "";
  const openPicker = (who: string | "role", el: HTMLElement) => setPicker((p) => (p && p.who === who ? null : { who, anchor: el }));

  return (
    <Modal title={role ? `Edit role: ${role.designation}` : "Add a role"} onClose={onClose} width={640}
      footer={<>
        <button type="button" className="pg-btn" onClick={onClose}>Cancel</button>
        <button type="button" className="pg-btn primary" disabled={pending || !clean || clash} onClick={save}>{pending ? "Saving…" : "Save"}</button>
      </>}>
      <div className="art-form">
        {(!role || !role.isDefault) && (
          <label className="art-field">Role name
            <input className="ax-input" autoFocus={!role} value={name} maxLength={60} placeholder="e.g. Video Editor" onChange={(e) => setName(e.target.value)} aria-invalid={clash || undefined} />
          </label>
        )}
        <div className="art-field">
          <span className="art-field-h"><GridIcon />Role default apps</span>
          <div className="art-chips">
            {picked.map((p) => {
              const a = appById.get(p.appId)!;
              return (
                <span key={p.appId} className="art-chip" title={a.enabled ? undefined : "Switched off: handed out once it's switched on"}>
                  <AppLogo app={a} size={18} labelled={false} />{a.name}
                  <button type="button" className="art-x" aria-label={`Remove ${a.name}`} onClick={() => removeRoleApp(p.appId)}>&times;</button>
                </span>
              );
            })}
            <button type="button" className="art-add is-big" aria-haspopup="true" aria-expanded={picker?.who === "role"}
              onClick={(e) => openPicker("role", e.currentTarget)}>+ Add app</button>
          </div>
        </div>
        {role && (
          <div className="art-field">People in this role
            <div className="art-people">
              {members.length === 0 && <span className="art-empty">Nobody has this role yet.</span>}
              {members.map((m) => {
                const d = drafts.get(m.id) ?? { departmentId: null, overrides: [] };
                const v = personView(picked, d.overrides);
                const hasRole = picked.some((p) => !v.removed.includes(p.appId));
                const removedNames = v.removed.map((id) => appById.get(id)?.name).filter(Boolean);
                return (
                  <div key={m.id} className="art-er">
                    <div className="art-erp">
                      <span className="art-line"><PersonAvatar name={m.name} userId={m.id} size={22} decorative /><span className="art-name">{m.name}</span></span>
                      <DeptDropdown person={m.name} value={d.departmentId} departments={departments}
                        onPick={(id) => setDraft(m.id, (x) => ({ ...x, departmentId: id }))}
                        onCreate={(n) => createDept(n, m.id)} />
                    </div>
                    <div className="art-era">
                      {hasRole && <GridIcon title={removedNames.length ? `Role default apps, without ${removedNames.join(", ")}` : "Role default apps"} />}
                      {hasRole && v.extras.length > 0 && <span className="art-plus" aria-hidden="true">+</span>}
                      {v.extras.map((id) => {
                        const a = appById.get(id);
                        if (!a) return null;
                        return (
                          <span key={id} className="art-mini" title={a.name}>
                            <AppLogo app={a} size={18} />
                            <button type="button" className="art-x" aria-label={`Remove ${a.name} for ${m.name}`} onClick={() => togglePersonApp(m.id, a)}>&times;</button>
                          </span>
                        );
                      })}
                      <button type="button" className="art-add" aria-haspopup="true" aria-expanded={picker?.who === m.id}
                        aria-label={`Change apps for ${m.name}`} onClick={(e) => openPicker(m.id, e.currentTarget)}>+ App</button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        {error && <Banner kind="err">{error}</Banner>}
      </div>
      {picker && (
        <AppPicker anchor={picker.anchor} apps={apps} checked={pickerApps}
          label={picker.who === "role" ? "Role default apps" : `Apps for ${pickerName}`}
          onToggle={(a) => (picker.who === "role" ? toggleRoleApp(a) : togglePersonApp(picker.who, a))}
          onClose={() => setPicker(null)} />
      )}
    </Modal>
  );
}

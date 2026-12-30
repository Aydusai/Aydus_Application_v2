"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { setUserAccessAction } from "@/app/actions";
import { setEmployeeManagersAction } from "@/app/leave-attendance-actions";
import { PersonAvatar } from "../avatar";

export type Access = "ADMIN" | "EMPLOYEE";
export type PersonRow = {
  id: string;
  name: string;
  email: string;
  personalEmail: string | null;
  /** FULL_TIME | INTERNSHIP | FREELANCE, or null. */
  type: string | null;
  /** Their role name (designation, or job role), shown under their name. */
  role: string | null;
  joined: string | null;
  /** "12 Mar": day and month only. */
  birthday: string | null;
  left: string | null;
  exited: boolean;
  /** Exited but still holding this many tools ("Exited, access left"); 0 otherwise. */
  toolsLeft?: number;
  access: Access;
  /** Who approves their Leave / WFH requests. */
  managerIds: string[];
  /** The viewer: they can raise themselves to Admin, never lower themselves. */
  isMe: boolean;
};
export type ManagerOption = { id: string; name: string; email: string };
/** Which row-menu items the viewer gets: each opens the person's page at that section. */
export type RowMenuRights = { details: boolean; kyc: boolean; permissions: boolean; tools: boolean };

export const TYPE_LABEL: Record<string, string> = { FULL_TIME: "Full time", INTERNSHIP: "Internship", FREELANCE: "Freelance" };

const ACCESS_LEFT = "accessLeft";
const WARN_ICON = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3 2 20h20L12 3z" /><path d="M12 10v4M12 17h.01" /></svg>;
const firstName = (n: string) => n.trim().split(/\s+/)[0] || n;

const PEOPLE_ICON = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.5 3.4-5 6.5-5s5.7 1.5 6.5 5M16 4.5a3.5 3.5 0 0 1 0 7M18 15c2 .6 3.2 2.2 3.5 5" /></svg>;
export const SEARCH_ICON = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>;
const CHEV_RIGHT = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>;
const COPY_ICON = <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a1 1 0 0 1 1-1h10" /></svg>;
const CHECK_ICON = <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg>;
const DOTS = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="5" cy="12" r="1.3" /><circle cx="12" cy="12" r="1.3" /><circle cx="19" cy="12" r="1.3" /></svg>;
export const X_ICON = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>;

/** A small copy button that sits right after an email (or any text). */
export function CopyButton({ text, label }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(text); } catch { return; }
    setDone(true);
    setTimeout(() => setDone(false), 1500);
  }
  const l = label ?? `Copy ${text}`;
  return (
    <button type="button" className={`adm2-cp${done ? " is-done" : ""}`} aria-label={done ? "Copied" : l} title={done ? "Copied" : l} onClick={copy}>
      {done ? CHECK_ICON : COPY_ICON}
    </button>
  );
}

/**
 * Administration's people list: search, a filter per employment type, and a
 * table of name (role and type under it), access, managers, both emails,
 * joined and birthday. People who've left fold away underneath.
 */
export function PeopleSection({ people, canOpen, canSetAccess, canSetManagers, managerOptions, managerNames }: {
  people: PersonRow[]; canOpen: RowMenuRights; canSetAccess: boolean; canSetManagers: boolean;
  managerOptions: ManagerOption[]; managerNames: Record<string, string>;
}) {
  const [q, setQ] = useState("");
  const [type, setType] = useState<string>("all");
  const [showExited, setShowExited] = useState(false);
  const [editing, setEditing] = useState<PersonRow | null>(null);
  const active = people.filter((p) => !p.exited);
  const exited = people.filter((p) => p.exited);
  const accessLeft = exited.filter((p) => (p.toolsLeft ?? 0) > 0);
  const onAccessLeft = type === ACCESS_LEFT;
  const query = q.trim().toLowerCase();
  const matchQuery = (p: PersonRow) => !query || `${p.name} ${p.email} ${p.personalEmail ?? ""} ${p.role ?? ""}`.toLowerCase().includes(query);
  const match = (p: PersonRow) => (type === "all" || onAccessLeft || p.type === type) && matchQuery(p);
  const chips = [
    ["all", "All", active.length] as const,
    ...Object.keys(TYPE_LABEL).map((k) => [k, TYPE_LABEL[k], active.filter((p) => p.type === k).length] as const),
    // People who've left but still hold tools: offboard them from their page.
    ...(accessLeft.length > 0 ? [[ACCESS_LEFT, "Offboarded, access left", accessLeft.length] as const] : []),
  ];

  return (
    <section className="pg-card" aria-labelledby="emp-h">
      <div className="pg-card-head">
        <span className="pg-ico">{PEOPLE_ICON}</span>
        <div className="pg-card-titles">
          <h2 id="emp-h" className="pg-card-title">Employees</h2>
          <div className="pg-card-sub">{active.length} active</div>
        </div>
        <label className="adm2-search">
          {SEARCH_ICON}
          <input type="search" autoComplete="off" autoCorrect="off" spellCheck={false} data-1p-ignore data-lpignore="true"
            value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people" aria-label="Search people" />
        </label>
      </div>
      <div className="adm2-segs-wrap">
        <div className="adm2-segs" role="group" aria-label="Employment type">
          {chips.map(([k, label, n]) => (
            <button key={k} type="button" className={`adm2-seg${type === k ? " on" : ""}${k === ACCESS_LEFT ? " is-warn" : ""}`} aria-pressed={type === k} onClick={() => setType(type === k && k !== "all" ? "all" : k)}>
              {label}<i>{n}</i>
            </button>
          ))}
        </div>
      </div>
      {onAccessLeft
        ? <Table rows={accessLeft.filter(matchQuery)} canOpen={canOpen} managerNames={managerNames} canSetAccess={false} last="left" empty="No one matches." />
        : <Table rows={active.filter(match)} canOpen={canOpen} managerNames={managerNames} onManagers={canSetManagers ? setEditing : undefined}
            canSetAccess={canSetAccess} last="birthday" empty={query || type !== "all" ? "No one matches." : "No one here yet."} />}
      {exited.length > 0 && !onAccessLeft && (
        <>
          <div className="adm2-fold-foot">
            <button type="button" className="adm2-fold" aria-expanded={showExited} onClick={() => setShowExited((v) => !v)}>
              {CHEV_RIGHT}Offboarded <span>{exited.length}</span>
            </button>
            {accessLeft.length > 0 && (
              <button type="button" className="adm2-left-badge" onClick={() => setType(ACCESS_LEFT)} title="Show people who've left but still have tools">
                {WARN_ICON}{accessLeft.length} still {accessLeft.length === 1 ? "has" : "have"} tools
              </button>
            )}
          </div>
          {showExited && (
            <div className="adm2-exited">
              <Table rows={exited.filter(match)} canOpen={canOpen} managerNames={managerNames} canSetAccess={false} last="left" empty="No one matches." />
            </div>
          )}
        </>
      )}
      {editing && (
        <ManagersDialog person={editing} options={managerOptions.filter((o) => o.id !== editing.id)} onClose={() => setEditing(null)} />
      )}
    </section>
  );
}

function Table({ rows, canOpen, canSetAccess, last, empty, managerNames, onManagers }: {
  rows: PersonRow[]; canOpen: RowMenuRights; canSetAccess: boolean; last: "birthday" | "left"; empty: string;
  managerNames: Record<string, string>; onManagers?: (p: PersonRow) => void;
}) {
  return (
    <div className="sb-scroll">
      <table className="sb-t adm2-t">
        <thead>
          <tr>
            <th scope="col" style={{ width: "25%" }}>Name</th>
            <th scope="col" style={{ width: "13%" }}>Access</th>
            <th scope="col" style={{ width: "17%" }}>Managers</th>
            <th scope="col" style={{ width: "22%" }}>Email</th>
            <th scope="col" style={{ width: "11%" }}>Joined</th>
            <th scope="col" style={{ width: "9%" }}>{last === "left" ? "Left" : "Birthday"}</th>
            <th scope="col" style={{ width: 56 }}><span className="sr-only">Options</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={7} className="adm2-empty-cell">{empty}</td></tr>}
          {rows.map((p) => {
            const sub = [p.role, p.type ? TYPE_LABEL[p.type] ?? p.type : null].filter(Boolean).join(" · ");
            return (
              <tr key={p.id}>
                <td>
                  <span className="adm2-who">
                    <PersonAvatar name={p.name} userId={p.id} size={28} />
                    <span className="adm2-who-txt">
                      <span className="adm2-who-name">{p.name}{p.isMe && <em> · you</em>}</span>
                      {sub && <span className="adm2-who-sub">{sub}</span>}
                      {(p.toolsLeft ?? 0) > 0 && (
                        <span className="adm2-left-pill" title={`Left, but still has ${p.toolsLeft} ${p.toolsLeft === 1 ? "tool" : "tools"}. Open them to offboard.`}>
                          {WARN_ICON}Offboarded, access left
                        </span>
                      )}
                    </span>
                  </span>
                </td>
                <td><AccessChip person={p} canSet={canSetAccess && !p.exited && !(p.isMe && p.access === "ADMIN")} isMe={p.isMe} /></td>
                <td><ManagersCell person={p} names={managerNames} onEdit={onManagers} /></td>
                <td>
                  <span className="adm2-mails">
                    <span className="adm2-mail"><span className="adm2-mail-t" title={p.email}>{p.email}</span><CopyButton text={p.email} /></span>
                    {p.personalEmail
                      ? <span className="adm2-mail soft"><span className="adm2-mail-t" title={p.personalEmail}>{p.personalEmail}</span><CopyButton text={p.personalEmail} /></span>
                      : <span className="soft">-</span>}
                  </span>
                </td>
                <td>{p.joined ?? "-"}</td>
                <td>{(last === "left" ? p.left : p.birthday) ?? "-"}</td>
                <td><RowMenu id={p.id} name={p.name} rights={canOpen} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ManagersCell({ person, names, onEdit }: { person: PersonRow; names: Record<string, string>; onEdit?: (p: PersonRow) => void }) {
  if (person.managerIds.length === 0) {
    return onEdit ? <button type="button" className="adm2-lnk" onClick={() => onEdit(person)}>+ Add manager</button> : <span>-</span>;
  }
  return (
    <button type="button" className="adm2-mgrs" disabled={!onEdit} onClick={() => onEdit?.(person)}
      aria-label={onEdit ? `Change managers for ${person.name}` : undefined} title={onEdit ? "Change managers" : undefined}>
      {person.managerIds.map((id) => <span key={id} className="adm2-mgr">{firstName(names[id] ?? "Unknown")}</span>)}
    </button>
  );
}

/** Pick who approves this person's Leave / WFH requests (any number, or none). */
function ManagersDialog({ person, options, onClose }: { person: PersonRow; options: ManagerOption[]; onClose: () => void }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Set<string>>(() => new Set(person.managerIds));
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const [pending, startT] = useTransition();
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  const query = q.trim().toLowerCase();
  const shown = options.filter((o) => !query || `${o.name} ${o.email}`.toLowerCase().includes(query));
  const toggle = (id: string) => setPicked((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const save = () => startT(async () => {
    setError("");
    // Keep the existing order; new picks go after.
    const ids = [...person.managerIds.filter((id) => picked.has(id)), ...[...picked].filter((id) => !person.managerIds.includes(id))];
    const res = await setEmployeeManagersAction(person.id, ids);
    if (!res.ok) { setError(res.message || "Couldn't save."); return; }
    onClose();
    router.refresh();
  });
  return createPortal(
    <div className="ops-scrim" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="dlg-mgrs" className="adm2-dlg" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
        <div className="adm2-dlg-head">
          <h3 id="dlg-mgrs">Managers for {firstName(person.name)}</h3>
          <button type="button" className="adm2-x" onClick={onClose} aria-label="Close">{X_ICON}</button>
        </div>
        <div className="adm2-dlg-body">
          <p style={{ margin: 0, fontSize: 13, color: "#64748B" }}>Their Leave and WFH requests go to these people for approval.</p>
          <label className="adm2-search" style={{ width: "100%" }}>
            {SEARCH_ICON}
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people" aria-label="Search people" autoComplete="off" />
          </label>
          <div className="adm2-mgr-list">
            {shown.length === 0 && <div className="adm2-mgr-opt" style={{ color: "#64748B", cursor: "default" }}>No one matches.</div>}
            {shown.map((o) => (
              <label key={o.id} className="adm2-mgr-opt">
                <input type="checkbox" className="adm2-cb" checked={picked.has(o.id)} onChange={() => toggle(o.id)} />
                <span>{o.name}</span>
                <small>{o.email}</small>
              </label>
            ))}
          </div>
          {error && <div className="adm2-alert" role="alert">{error}</div>}
        </div>
        <div className="adm2-dlg-foot">
          <button type="button" className="pg-btn" onClick={onClose} disabled={pending}>Cancel</button>
          <button type="button" className="pg-btn primary" onClick={save} disabled={pending}>{pending ? "Saving…" : "Save"}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

const SHIELD = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6z" /></svg>;
const PERSON = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4.5-6 8-6s7 2 8 6" /></svg>;
const DOWN = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>;

/** Admin (shield) or Employee (person), all the same width. Click to switch, where allowed. */
export function AccessChip({ person, canSet, isMe = false }: { person: { id: string; access: Access }; canSet: boolean; isMe?: boolean }) {
  const router = useRouter();
  const [access, setAccess] = useState<Access>(person.access);
  useEffect(() => setAccess(person.access), [person.access]);
  const [menu, setMenu] = useState<{ top: number; left: number } | null>(null);
  const [, startT] = useTransition();
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    document.addEventListener("keydown", esc);
    return () => { window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); document.removeEventListener("keydown", esc); };
  }, [menu]);

  const cls = `adm2-acc ${access === "ADMIN" ? "admin" : "employee"}`;
  const inner = <>{access === "ADMIN" ? SHIELD : PERSON}<span>{access === "ADMIN" ? "Admin" : "Employee"}</span></>;
  if (!canSet) return <span className={cls}>{inner}</span>;

  const pick = (to: Access) => {
    setMenu(null);
    if (to === access) return;
    const before = access;
    setAccess(to);
    startT(async () => {
      const res = await setUserAccessAction(person.id, to);
      if (!res.ok) { setAccess(before); alert(res.message || "Couldn't change access."); return; }
      router.refresh();
    });
  };
  return (
    <>
      <button type="button" className={`${cls} is-btn`} aria-haspopup="menu" aria-expanded={!!menu} title="Change access"
        onClick={(e) => {
          if (menu) { setMenu(null); return; }
          const r = e.currentTarget.getBoundingClientRect();
          setMenu({ top: r.bottom + 118 > window.innerHeight ? r.top - 118 : r.bottom + 6, left: Math.max(8, Math.min(r.left, window.innerWidth - 228)) });
        }}>
        {inner}{DOWN}
      </button>
      {menu && createPortal(
        <>
          <div onClick={() => setMenu(null)} style={{ position: "fixed", inset: 0, zIndex: 79 }} />
          <div role="menu" aria-label="Access" className="adm2-menu" style={{ top: menu.top, left: menu.left, width: 220 }}>
            {(["ADMIN", "EMPLOYEE"] as const).map((k) => (
              <button key={k} type="button" role="menuitemradio" aria-checked={access === k} onClick={() => pick(k)}
                disabled={isMe && k === "EMPLOYEE" && access === "ADMIN"}>
                <span className="adm2-menu-ico">{k === "ADMIN" ? SHIELD16 : PERSON16}</span>
                <span className="adm2-menu-txt">
                  <span>{k === "ADMIN" ? "Admin" : "Employee"}</span>
                  <small>{k === "ADMIN" ? "Full admin access" : "Standard access"}</small>
                </span>
                {access === k && <span className="adm2-menu-tick">{TICK16}</span>}
              </button>
            ))}
          </div>
        </>,
        document.body
      )}
    </>
  );
}

const SHIELD16 = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6z" /></svg>;
const PERSON16 = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4.5-6 8-6s7 2 8 6" /></svg>;
const TICK16 = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg>;
const EDIT16 = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>;
const ID16 = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="9" cy="12" r="2.5" /><path d="M14 10h4M14 14h4" /></svg>;
const TOOLS16 = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>;

/** ⋯ on a row: jump to a section of the person's page (only the ones the viewer may use). */
function RowMenu({ id, name, rights }: { id: string; name: string; rights: RowMenuRights }) {
  const [menu, setMenu] = useState<{ top: number; left: number } | null>(null);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    document.addEventListener("keydown", esc);
    return () => { window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); document.removeEventListener("keydown", esc); };
  }, [menu]);
  const items = ([
    ["details", "Edit details", EDIT16, rights.details],
    ["kyc", "KYC details", ID16, rights.kyc],
    ["permissions", "Permissions", SHIELD16, rights.permissions],
    ["tools", "Tools access", TOOLS16, rights.tools],
  ] as const).filter((i) => i[3]);
  if (items.length === 0) return null;
  const h = items.length * 36 + 8 + (items.length - 1) * 2;
  return (
    <>
      <button type="button" className="adm2-more" aria-label={`Options for ${name}`} title="Options" aria-haspopup="menu" aria-expanded={!!menu}
        onClick={(e) => {
          if (menu) { setMenu(null); return; }
          const r = e.currentTarget.getBoundingClientRect();
          setMenu({ top: r.bottom + h + 6 > window.innerHeight ? r.top - h - 6 : r.bottom + 6, left: Math.max(8, r.right - 200) });
        }}>
        {DOTS}
      </button>
      {menu && createPortal(
        <>
          <div onClick={() => setMenu(null)} style={{ position: "fixed", inset: 0, zIndex: 79 }} />
          <div role="menu" aria-label={`Options for ${name}`} className="adm2-menu" style={{ top: menu.top, left: menu.left, width: 200 }}>
            {items.map(([hash, label, icon]) => (
              <Link key={hash} role="menuitem" href={`/admin/employees/${id}#${hash}`} onClick={() => setMenu(null)}>
                <span className="adm2-menu-ico">{icon}</span>
                <span className="adm2-menu-txt"><span>{label}</span></span>
              </Link>
            ))}
          </div>
        </>,
        document.body
      )}
    </>
  );
}

/** Admin / Employee, side by side, for the Add form. */
export function AccessPicker({ value, onChange }: { value: Access; onChange: (a: Access) => void }) {
  return (
    <div className="adm2-pick" role="radiogroup" aria-label="Access">
      {(["EMPLOYEE", "ADMIN"] as const).map((k) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} onClick={() => onChange(k)}
          className={`adm2-acc${value === k && k === "ADMIN" ? " admin" : ""}`}>
          {k === "ADMIN" ? SHIELD : PERSON}
          {k === "ADMIN" ? "Admin" : "Employee"}
        </button>
      ))}
    </div>
  );
}

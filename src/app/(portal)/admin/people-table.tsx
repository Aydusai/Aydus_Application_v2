"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { setUserAccessAction } from "@/app/actions";
import { PersonAvatar } from "../avatar";

export type Access = "ADMIN" | "EMPLOYEE";
export type PersonRow = {
  id: string;
  name: string;
  email: string;
  personalEmail: string | null;
  /** FULL_TIME | INTERNSHIP | FREELANCE, or null. */
  type: string | null;
  joined: string | null;
  birthday: string | null;
  left: string | null;
  exited: boolean;
  access: Access;
  /** The viewer: they can raise themselves to Admin, never lower themselves. */
  isMe: boolean;
};

export const TYPE_LABEL: Record<string, string> = { FULL_TIME: "Full time", INTERNSHIP: "Internship", FREELANCE: "Freelance" };
const TYPE_CLASS: Record<string, string> = { FULL_TIME: "ft", INTERNSHIP: "in", FREELANCE: "fl" };

/**
 * Administration's people list: search, a filter per employment type, and a
 * table of name (with type), access, both emails, joined and birthday. People
 * who've left fold away underneath.
 */
export function PeopleSection({ people, canOpen, canSetAccess }: { people: PersonRow[]; canOpen: boolean; canSetAccess: boolean }) {
  const [q, setQ] = useState("");
  const [type, setType] = useState<string>("all");
  const [showExited, setShowExited] = useState(false);
  const active = people.filter((p) => !p.exited);
  const exited = people.filter((p) => p.exited);
  const query = q.trim().toLowerCase();
  const match = (p: PersonRow) =>
    (type === "all" || p.type === type) &&
    (!query || `${p.name} ${p.email} ${p.personalEmail ?? ""}`.toLowerCase().includes(query));
  const chips = [["all", "All", active.length] as const, ...Object.keys(TYPE_LABEL).map((k) => [k, TYPE_LABEL[k], active.filter((p) => p.type === k).length] as const)];

  return (
    <section className="studio-card adm-card">
      <div className="adm-bar">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <h2 className="studio-card-title">Employees</h2>
          <span className="studio-count">{active.length}</span>
        </div>
        <label className="adm-search">
          <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input type="search" autoComplete="off" autoCorrect="off" spellCheck={false} data-1p-ignore data-lpignore="true"
            value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people" aria-label="Search people" />
        </label>
      </div>
      <div className="adm-chips" role="group" aria-label="Employment type">
        {chips.map(([k, label, n]) => (
          <button key={k} type="button" aria-pressed={type === k} onClick={() => setType(type === k && k !== "all" ? "all" : k)}>
            {label}<em>{n}</em>
          </button>
        ))}
      </div>
      <Table rows={active.filter(match)} canOpen={canOpen} canSetAccess={canSetAccess} last="birthday" empty={query || type !== "all" ? "No one matches." : "No one here yet."} />
      {exited.length > 0 && (
        <>
          <button type="button" className="adm-fold" aria-expanded={showExited} onClick={() => setShowExited((v) => !v)}>
            <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" style={{ transform: showExited ? "rotate(90deg)" : "none", transition: "transform .15s" }}><path d="m9 6 6 6-6 6" /></svg>
            Exited <span className="studio-count" style={{ background: "#fff" }}>{exited.length}</span>
          </button>
          {showExited && <Table rows={exited.filter(match)} canOpen={canOpen} canSetAccess={false} last="left" empty="No one matches." />}
        </>
      )}
    </section>
  );
}

function Table({ rows, canOpen, canSetAccess, last, empty }: { rows: PersonRow[]; canOpen: boolean; canSetAccess: boolean; last: "birthday" | "left"; empty: string }) {
  return (
    <div className="adm-scroll">
      <table className="adm-table">
        <colgroup>
          {/* The name keeps a fixed width; the email column takes what's left. */}
          <col style={{ width: 240 }} /><col style={{ width: 150 }} /><col /><col style={{ width: 112 }} /><col style={{ width: 112 }} /><col style={{ width: 56 }} />
        </colgroup>
        <thead>
          <tr><th>Name</th><th className="c">Access</th><th className="c">Email</th><th className="c">Joined</th><th className="c">{last === "left" ? "Left" : "Birthday"}</th><th><span className="sr-only">Options</span></th></tr>
        </thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={6} className="adm-empty">{empty}</td></tr>}
          {rows.map((p) => (
            <tr key={p.id} className="adm-row">
              <td>
                <span className="adm-who">
                  <PersonAvatar name={p.name} size={32} />
                  <span>
                    <b>{p.name}</b>
                    {p.type && <span className={`adm-type ${p.exited ? "ex" : TYPE_CLASS[p.type] ?? ""}`}>{TYPE_LABEL[p.type] ?? p.type}</span>}
                  </span>
                </span>
              </td>
              <td className="c"><AccessChip person={p} canSet={canSetAccess && !p.exited && !(p.isMe && p.access === "ADMIN")} isMe={p.isMe} /></td>
              <td>
                <span className="adm-mails">
                  <span>{p.email}</span>
                  {p.personalEmail && <span className="soft">{p.personalEmail}</span>}
                </span>
              </td>
              <td className="c">{p.joined ?? <span className="faint">-</span>}</td>
              <td className="c">{(last === "left" ? p.left : p.birthday) ?? <span className="faint">-</span>}</td>
              <td className="r">{canOpen && <RowMenu id={p.id} name={p.name} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const SHIELD = <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6z" /></svg>;
const PERSON = <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>;
const DOWN = <svg aria-hidden="true" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="m6 9 6 6 6-6" /></svg>;

/** Admin (shield) or Employee (person). Click to switch, where allowed. */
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

  const cls = `adm-acc ${access === "ADMIN" ? "admin" : "employee"}`;
  const inner = <>{access === "ADMIN" ? SHIELD : PERSON}{access === "ADMIN" ? "Admin" : "Employee"}</>;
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
          setMenu({ top: r.bottom + 98 > window.innerHeight ? r.top - 98 : r.bottom + 6, left: Math.max(8, Math.min(r.left, window.innerWidth - 188)) });
        }}>
        {inner}{DOWN}
      </button>
      {menu && createPortal(
        <>
          <div onClick={() => setMenu(null)} style={{ position: "fixed", inset: 0, zIndex: 79 }} />
          <div role="menu" className="adm-menu" style={{ top: menu.top, left: menu.left }}>
            {(["ADMIN", "EMPLOYEE"] as const).map((k) => (
              <button key={k} type="button" role="menuitemradio" aria-checked={access === k} onClick={() => pick(k)}
                disabled={isMe && k === "EMPLOYEE" && access === "ADMIN"}>
                <span className="adm-radio" aria-hidden="true" />
                {k === "ADMIN" ? "Admin" : "Employee"}
              </button>
            ))}
          </div>
        </>,
        document.body
      )}
    </>
  );
}

function RowMenu({ id, name }: { id: string; name: string }) {
  const [menu, setMenu] = useState<{ top: number; left: number } | null>(null);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => { window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); };
  }, [menu]);
  return (
    <>
      <button type="button" className="row-dots" aria-label={`Options for ${name}`} aria-haspopup="menu" aria-expanded={!!menu}
        onClick={(e) => {
          if (menu) { setMenu(null); return; }
          const r = e.currentTarget.getBoundingClientRect();
          setMenu({ top: r.bottom + 54 > window.innerHeight ? r.top - 54 : r.bottom + 6, left: Math.max(8, r.right - 180) });
        }}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
      </button>
      {menu && createPortal(
        <>
          <div onClick={() => setMenu(null)} style={{ position: "fixed", inset: 0, zIndex: 79 }} />
          <div role="menu" className="adm-menu" style={{ top: menu.top, left: menu.left, width: 180 }}>
            <Link role="menuitem" href={`/admin/employees/${id}`} onClick={() => setMenu(null)}>
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
              Edit details
            </Link>
          </div>
        </>,
        document.body
      )}
    </>
  );
}

/** Admin / Employee, side by side, for the Add and Invite forms. */
export function AccessPicker({ value, onChange }: { value: Access; onChange: (a: Access) => void }) {
  return (
    <div className="adm-pick" role="radiogroup" aria-label="Access">
      {(["EMPLOYEE", "ADMIN"] as const).map((k) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} onClick={() => onChange(k)}>
          <span className="adm-radio" aria-hidden="true" />
          {k === "ADMIN" ? SHIELD : PERSON}
          {k === "ADMIN" ? "Admin" : "Employee"}
        </button>
      ))}
    </div>
  );
}

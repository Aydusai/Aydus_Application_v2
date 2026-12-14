"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createCampaignAction, renameCampaignAction, deleteCampaignAction } from "@/app/actions";
import { createPortal } from "react-dom";
import { CampaignMembersModal } from "../campaign-members";
import { ConfirmDialog } from "../confirm";

/** Where a project stands, read off its goals. */
export type ProjectStatus = "ON_TRACK" | "AT_RISK" | "NO_GOALS" | "DONE";

export type ProjectCard = {
  id: string;
  name: string;
  href: string;
  kind: "CAMPAIGN" | "DIVISION";
  status: ProjectStatus;
  /** Finished goals as a share of all goals, 0-100. */
  pct: number;
  openGoals: number;
  totalGoals: number;
  members: number;
  /** When the space was made, e.g. "8 Aug 2026". */
  created: string;
};


/**
 * Every space you're in, as a calm list. Status comes from the space's goals -
 * at risk once an open goal is past its deadline - so it never needs setting
 * by hand.
 */
export function ProjectsGrid({ projects, canCreate }: { projects: ProjectCard[]; canCreate: boolean }) {
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const router = useRouter();

  const q = query.trim().toLowerCase();
  const shown = projects.filter((p) => !q || p.name.toLowerCase().includes(q));

  return (
    <div className="fl-page sp">
      <header className="fl-head sp-head">
        <div className="sp-titlewrap">
          <h1 className="fl-title">Spaces</h1>
          <span className="sp-total">{projects.length} space{projects.length === 1 ? "" : "s"}</span>
        </div>
        {projects.length > 0 && (
          <label className="sp-search">
            <span className="sp-sr">Search spaces</span>
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#A8A49C" strokeWidth="2" strokeLinecap="round"><path d="M11 19a8 8 0 100-16 8 8 0 000 16zM21 21l-4.3-4.3" /></svg>
            <input autoComplete="off" autoCorrect="off" spellCheck={false} data-1p-ignore data-lpignore="true"
              type="search"
              className="fl-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                // One match: Enter opens it. Down arrow moves into the list (then Tab / arrows).
                if (e.key === "Enter" && q && shown.length >= 1) { e.preventDefault(); router.push(shown[0].href); }
                if (e.key === "ArrowDown" && shown.length) { e.preventDefault(); document.querySelector<HTMLAnchorElement>(".sp-link")?.focus(); }
              }}
              placeholder="Search"
            />
          </label>
        )}
        {canCreate && (
          <button type="button" className="fl-btn sp-new" onClick={() => setCreating(true)}>
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
            New space
          </button>
        )}
      </header>

      {projects.length === 0 ? (
        <div className="fl-empty">
          <p style={{ margin: "0 0 4px", fontWeight: 500, color: "var(--kf-1C1B1A)" }}>No spaces yet.</p>
          <p style={{ margin: 0 }}>{canCreate ? "Start one with New space." : "Ask someone in a space to add you to it."}</p>
        </div>
      ) : shown.length === 0 ? (
        <p className="fl-empty">No space matches.</p>
      ) : (
        <section aria-label="All spaces">
          <div className="sp-cols" aria-hidden="true">
            <span className="sp-c-name">Name</span>
            <span className="sp-c-goals">Open goals</span>
            <span className="sp-c-members">Members</span>
            <span className="sp-c-created">Created</span>
            <span className="sp-c-tools" />
          </div>
          <div
            className="sp-list"
            onKeyDown={(e) => {
              if (!["ArrowDown", "ArrowUp"].includes(e.key)) return;
              const rows = [...document.querySelectorAll<HTMLAnchorElement>(".sp-link")];
              const i = rows.indexOf(document.activeElement as HTMLAnchorElement);
              if (i < 0) return;
              e.preventDefault();
              const step = e.key === "ArrowDown" ? 1 : -1;
              rows[Math.max(0, Math.min(rows.length - 1, i + step))]?.focus();
            }}
          >
            {shown.map((p) => (
              <ProjectTile key={p.id} p={p} canDelete={canCreate} />
            ))}
          </div>
        </section>
      )}

      {creating && <NewProjectModal onClose={() => setCreating(false)} />}
    </div>
  );
}

function ProjectTile({ p, canDelete }: { p: ProjectCard; canDelete: boolean }) {
  const router = useRouter();
  const [menu, setMenu] = useState<{ top: number; left: number } | null>(null);
  const [people, setPeople] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, startT] = useTransition();
  const goals = p.totalGoals === 0 ? "No goals" : p.openGoals === 0 ? "All done" : `${p.openGoals} open`;
  return (
    <div className={`sp-row${menu ? " is-open" : ""}`}>
      <Link href={p.href} className="sp-link">
        <span aria-hidden="true" className="sp-initial">{p.name.trim().charAt(0).toUpperCase()}</span>
        <span className="sp-name">{p.name}</span>
      </Link>
      <span className={`sp-c-goals${p.status === "AT_RISK" ? " fl-late" : p.openGoals === 0 ? " fl-muted" : ""}`}
        title={p.status === "AT_RISK" ? "An open goal is past its deadline" : undefined}>
        {goals}
      </span>
      <span className="sp-c-members"><span className="sp-mlabel">Members </span>{p.members}</span>
      <span className="sp-c-created">{p.created}</span>
      <span className="sp-c-tools sp-tools">
        <button type="button" className="fl-icon-btn" aria-label={`People in ${p.name}`} title="People" onClick={() => setPeople(true)}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>
        </button>
        <button type="button" className="fl-icon-btn" aria-label={`More for ${p.name}`} title="More" aria-haspopup="menu" aria-expanded={!!menu} onClick={(e) => {
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          setMenu({ top: r.bottom + 6, left: Math.max(8, r.right - 168) });
        }}>
          <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>
        </button>
      </span>
      {menu && createPortal(
        <>
          <div onClick={() => setMenu(null)} style={{ position: "fixed", inset: 0, zIndex: 79 }} />
          <div role="menu" aria-label={`${p.name} options`} className="sp-menu" style={{ top: menu.top, left: menu.left }}>
            <button type="button" role="menuitem" onClick={() => { setMenu(null); setRenaming(true); }}>
              <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9M16.38 3.62a1 1 0 013 3L7.37 18.64a2 2 0 01-.86.5l-2.87.84a.5.5 0 01-.62-.62l.84-2.87a2 2 0 01.5-.86z" /></svg>
              Rename
            </button>
            {canDelete && (
              <button type="button" role="menuitem" className="is-danger" onClick={() => { setMenu(null); setDeleting(true); }}>
                <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2M10 11v6M14 11v6" /></svg>
                Delete space
              </button>
            )}
          </div>
        </>,
        document.body
      )}
      {people && <CampaignMembersModal campaign={{ id: p.id, name: p.name }} onClose={() => setPeople(false)} />}
      {renaming && <RenameModal name={p.name} onClose={() => setRenaming(false)} onSave={async (n) => {
        const res = await renameCampaignAction(p.id, n);
        if (res.ok) { setRenaming(false); router.refresh(); }
        return res;
      }} />}
      {deleting && (
        <ConfirmDialog
          title={`Delete ${p.name}?`}
          body={<>Its goals, links and notes go with it. This can&apos;t be undone.</>}
          confirmLabel="Delete space"
          pending={busy}
          onCancel={() => setDeleting(false)}
          onConfirm={() => startT(async () => {
            const res = await deleteCampaignAction(p.id);
            if (!res.ok) { alert(res.message || "Couldn't delete the space."); return; }
            setDeleting(false);
            router.refresh();
          })}
        />
      )}
    </div>
  );
}

function RenameModal({ name, onClose, onSave }: { name: string; onClose: () => void; onSave: (n: string) => Promise<{ ok: boolean; message?: string }> }) {
  const [value, setValue] = useState(name);
  const [err, setErr] = useState("");
  const [pending, startT] = useTransition();
  const submit = () => {
    const n = value.trim();
    if (!n || n === name) { onClose(); return; }
    startT(async () => { const res = await onSave(n); if (!res.ok) setErr(res.message || "Couldn't rename it."); });
  };
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "var(--kb-14161F-a04)", animation: "ui-scrim-in .2s ease", zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
      <div role="dialog" aria-modal="true" aria-label="Rename space" onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 420, background: "var(--kb-FFFFFF)", borderRadius: 16, padding: 24, animation: "ui-sheet-in .3s var(--ease-out)", boxSizing: "border-box" }}>
        <h2 style={{ margin: "0 0 14px", fontSize: 18, fontWeight: 600 }}>Rename space</h2>
        <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <label className="fl-label" style={{ marginBottom: 6 }} htmlFor="rename-space">Name</label>
          <input id="rename-space" className="fl-input" autoFocus value={value} onChange={(e) => setValue(e.target.value)} maxLength={80} onKeyDown={(e) => { if (e.key === "Escape") onClose(); }} />
          {err && <div className="fl-error" style={{ marginTop: 10 }}>{err}</div>}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 18 }}>
            <button type="button" className="fl-btn ghost" onClick={onClose}>Cancel</button>
            <button type="submit" className="fl-btn" disabled={pending || !value.trim()}>{pending ? "Saving…" : "Save"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function NewProjectModal({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  const [pending, startT] = useTransition();

  function create() {
    setErr("");
    startT(async () => {
      const res = await createCampaignAction(name, "DIVISION");
      if (!res.ok) { setErr(res.message); return; }
      router.push(res.href);
      router.refresh();
    });
  }

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "var(--kb-14161F-a04)", animation: "ui-scrim-in .2s ease", zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div role="dialog" aria-modal="true" aria-labelledby="new-space-title" onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 440, background: "var(--kb-FFFFFF)", borderRadius: 16, padding: 24, animation: "ui-sheet-in .3s var(--ease-out)" }}>
        <h2 id="new-space-title" style={{ margin: "0 0 16px", fontSize: 18, fontWeight: 600 }}>New space</h2>
        <form onSubmit={(e) => { e.preventDefault(); create(); }} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div>
            <label className="fl-label" style={{ marginBottom: 6 }} htmlFor="new-project-name">Name</label>
            <input id="new-project-name" className="fl-input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Higgsfield, Finance" maxLength={80} />
          </div>
          {err && <div className="fl-error">{err}</div>}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 4 }}>
            <button type="button" className="fl-btn ghost" onClick={onClose} disabled={pending}>Cancel</button>
            <button type="submit" className="fl-btn" disabled={pending || !name.trim()}>{pending ? "Creating…" : "Create space"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

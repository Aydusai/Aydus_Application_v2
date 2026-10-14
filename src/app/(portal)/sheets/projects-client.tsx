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
 * Every space you're in, as cards. Status comes from the space's goals - at
 * risk once an open goal is past its deadline, done when every goal is - so it
 * never needs setting by hand.
 */
export function ProjectsGrid({ projects, canCreate }: { projects: ProjectCard[]; canCreate: boolean }) {
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const router = useRouter();

  const q = query.trim().toLowerCase();
  const shown = projects.filter((p) => !q || p.name.toLowerCase().includes(q));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 14, flexWrap: "wrap", padding: "6px 4px 0" }}>
        <h1 style={{ margin: 0, fontSize: "clamp(36px, 4vw, 52px)", fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1 }}>Spaces</h1>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", flex: "1 1 auto", justifyContent: "flex-end" }}>
          {projects.length > 0 && (
            <div style={{ position: "relative", flex: "1 1 150px", maxWidth: 300 }}>
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ position: "absolute", left: 15, top: "50%", transform: "translateY(-50%)", color: "var(--studio-faint)" }}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              <input autoComplete="off" autoCorrect="off" spellCheck={false} data-1p-ignore data-lpignore="true"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  // One match: Enter opens it. Down arrow moves into the cards (then Tab / arrows).
                  if (e.key === "Enter" && q && shown.length >= 1) { e.preventDefault(); router.push(shown[0].href); }
                  if (e.key === "ArrowDown" && shown.length) { e.preventDefault(); document.querySelector<HTMLAnchorElement>(".project-tile")?.focus(); }
                }}
                placeholder="Search"
                aria-label="Search spaces"
                style={{ width: "100%", boxSizing: "border-box", minHeight: 44, padding: "0 16px 0 40px", border: 0, borderRadius: 999, background: "#fff", fontFamily: "var(--font-studio)", fontSize: 14.5, color: "var(--studio-ink)", outline: "none" }}
              />
            </div>
          )}
          {canCreate && (
            <button
              type="button"
              onClick={() => setCreating(true)}
              style={{ display: "inline-flex", alignItems: "center", gap: 8, minHeight: 44, padding: "0 20px", border: 0, borderRadius: 999, background: "var(--studio-blue)", color: "#fff", fontFamily: "var(--font-studio)", fontSize: 15, fontWeight: 700, cursor: "pointer", flexShrink: 0 }}
            >
              <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
              New space
            </button>
          )}
        </div>
      </div>

      {projects.length === 0 ? (
        <div className="studio-card" style={{ padding: "40px 24px", textAlign: "center" }}>
          <p style={{ fontSize: 16, fontWeight: 600, margin: "0 0 4px" }}>No spaces yet.</p>
          <p style={{ fontSize: 14.5, color: "var(--soft)", margin: 0 }}>
            {canCreate ? "Start one with New space." : "Ask someone in a space to add you to it."}
          </p>
        </div>
      ) : shown.length === 0 ? (
        <p style={{ fontSize: 15, color: "var(--soft)", margin: "8px 4px" }}>No space matches.</p>
      ) : (
        <div
          style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(260px, 100%), 1fr))", gap: 14 }}
          onKeyDown={(e) => {
            if (!["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"].includes(e.key)) return;
            const tiles = [...document.querySelectorAll<HTMLAnchorElement>(".project-tile")];
            const i = tiles.indexOf(document.activeElement as HTMLAnchorElement);
            if (i < 0) return;
            e.preventDefault();
            const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
            tiles[Math.max(0, Math.min(tiles.length - 1, i + step))]?.focus();
          }}
        >
          {shown.map((p) => (
            <ProjectTile key={p.id} p={p} canDelete={canCreate} />
          ))}
        </div>
      )}

      {creating && <NewProjectModal onClose={() => setCreating(false)} />}
    </div>
  );
}

const TILE_TINTS = [
  { bg: "var(--studio-peach)", fg: "#8A3A0E" },
  { bg: "var(--studio-mint)", fg: "var(--studio-mint-ink)" },
  { bg: "var(--studio-blue-tint)", fg: "var(--studio-blue-ink)" },
];

function ProjectTile({ p, canDelete }: { p: ProjectCard; canDelete: boolean }) {
  const router = useRouter();
  const [menu, setMenu] = useState<{ top: number; left: number } | null>(null);
  const [people, setPeople] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, startT] = useTransition();
  const tint = TILE_TINTS[[...p.id].reduce((n, c) => n + c.charCodeAt(0), 0) % TILE_TINTS.length];
  const sub = [
    p.totalGoals ? `${p.openGoals} open goal${p.openGoals === 1 ? "" : "s"}` : null,
    `${p.members} member${p.members === 1 ? "" : "s"}`,
  ].filter(Boolean).join(" · ");
  return (
    <div style={{ position: "relative" }}>
    <Link
      href={p.href}
      className="project-tile"
      style={{ display: "flex", flexDirection: "column", gap: 8, minHeight: 170, padding: "20px 22px", borderRadius: 22, background: "#fff", color: "var(--studio-ink)", textDecoration: "none", boxSizing: "border-box" }}
    >
      <span aria-hidden="true" style={{ width: 44, height: 44, borderRadius: 14, background: tint.bg, color: tint.fg, display: "grid", placeItems: "center", fontFamily: "var(--font-studio-display)", fontSize: 19, fontWeight: 800, marginBottom: 6 }}>
        {p.name.trim().charAt(0).toUpperCase()}
      </span>
      <div style={{ fontFamily: "var(--font-studio-display)", fontSize: 22, fontWeight: 700, letterSpacing: "-0.015em", lineHeight: 1.15, overflowWrap: "anywhere" }}>{p.name}</div>
      <div style={{ fontSize: 13.5, color: "var(--studio-soft)" }}>{sub}</div>
      <div style={{ marginTop: "auto", paddingTop: 10, fontSize: 13, fontWeight: 600, color: "var(--studio-faint)" }}>Created {p.created}</div>
    </Link>
      <div className="tile-actions">
        <button type="button" aria-label={`People in ${p.name}`} title="People" onClick={() => setPeople(true)}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>
        </button>
        <button type="button" aria-label={`More for ${p.name}`} title="More" onClick={(e) => {
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          setMenu({ top: r.bottom + 6, left: Math.max(8, r.right - 180) });
        }}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
        </button>
      </div>
      {menu && createPortal(
        <>
          <div onClick={() => setMenu(null)} style={{ position: "fixed", inset: 0, zIndex: 79 }} />
          <div role="menu" className="board-menu" style={{ top: menu.top, left: menu.left }}>
            <button type="button" onClick={() => { setMenu(null); setRenaming(true); }}>Rename</button>
            <button type="button" onClick={() => { setMenu(null); setPeople(true); }}>People</button>
            {canDelete && <button type="button" style={{ color: "var(--err)" }} onClick={() => { setMenu(null); setDeleting(true); }}>Delete</button>}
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
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(20,22,31,.4)", animation: "ui-scrim-in .2s ease", zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
      <div role="dialog" aria-modal="true" aria-label="Rename space" onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 420, background: "#fff", borderRadius: 22, padding: 24, animation: "ui-sheet-in .3s var(--ease-out)", boxSizing: "border-box" }}>
        <h2 style={{ margin: "0 0 14px", fontSize: 22 }}>Rename space</h2>
        <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <label className="studio-label" htmlFor="rename-space">Name</label>
          <input id="rename-space" className="studio-input" autoFocus value={value} onChange={(e) => setValue(e.target.value)} maxLength={80} onKeyDown={(e) => { if (e.key === "Escape") onClose(); }} />
          {err && <div className="badge-err" style={{ display: "block", marginTop: 10, padding: "8px 12px", borderRadius: 12, fontSize: 13.5, textTransform: "none", letterSpacing: 0 }}>{err}</div>}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 18 }}>
            <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn" disabled={pending || !value.trim()}>{pending ? "Saving…" : "Save"}</button>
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
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(20,22,31,.4)", animation: "ui-scrim-in .2s ease", zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div role="dialog" aria-modal="true" aria-labelledby="new-space-title" onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 440, background: "#fff", borderRadius: 22, padding: 24, animation: "ui-sheet-in .3s var(--ease-out)" }}>
        <h2 id="new-space-title" style={{ margin: "0 0 16px", fontSize: 22 }}>New space</h2>
        <form onSubmit={(e) => { e.preventDefault(); create(); }} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div>
            <label className="studio-label" htmlFor="new-project-name">Name</label>
            <input id="new-project-name" className="studio-input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Higgsfield, Finance" maxLength={80} />
          </div>
          {err && <div className="badge-err" style={{ display: "block", padding: "10px 13px", borderRadius: 12, fontSize: 14, textTransform: "none", letterSpacing: 0 }}>{err}</div>}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 4 }}>
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={pending}>Cancel</button>
            <button type="submit" className="btn" disabled={pending || !name.trim()}>{pending ? "Creating…" : "Create space"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

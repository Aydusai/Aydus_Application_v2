"use client";

import { useState, useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addLinkAction, updateLinkFieldAction, deleteSheetAction } from "@/app/actions";
import type { GoalItem } from "./goals-client";
import { BoardStudio, LogsPanel } from "../[person]/board-studio";
import type { BoardTask } from "../kanban/kanban-client";
import type { GoalStatus } from "../weekly-goals/weekly-goals-client";
import { ExternalPanel, type ExternalMeta } from "./external-client";
import { CreatorsPanel, type CreatorItem } from "./creators-client";
import { CallsPanel, type InterviewItem, type ApplicationItem } from "./calls-client";
import { ConfirmDialog } from "../confirm";
import { CampaignMembersModal } from "../campaign-members";
import { ensureUrl } from "./table-cells";

export type SheetItem = {
  id: string;
  title: string;
  url: string;
};

type Section = "goals" | "creators" | "calls" | "sheets" | "external";

/**
 * Creators and Applicants are switched off for now: hidden from every project,
 * with their data, actions and screens left exactly as they were. Set this to
 * true to bring both tabs back on Campaign-type projects.
 */
const SHOW_CAMPAIGN_TABS = false;

// One project: Goals · Links · Notes. Creators and Applicants are extra tabs on
// a CAMPAIGN-kind project when SHOW_CAMPAIGN_TABS is on - tracking content
// creators and interview candidates has nothing to do with a division's work.
export function CampaignView({
  campaignId,
  campaignName,
  kind,
  sheets,
  goals,
  board,
  people,
  externalNotes,
  externalMeta,
  creators,
  interviews,
  applications,
  canDelete = false,
}: {
  campaignId: string;
  campaignName: string;
  kind: string;
  sheets: SheetItem[];
  goals: GoalItem[];
  /** The space's Board: its goals and tasks. */
  board: {
    boardId: string; viewerName: string; open: number; people: { id: string; name: string }[];
    goals: { boardId: string; tasks: BoardTask[]; priorities: GoalStatus[]; canEditPriorities: boolean };
    tasks: { boardId: string; canEdit: boolean; tasks: BoardTask[]; priorities: GoalStatus[]; canEditStatuses: boolean } | null;
  };
  people: string[];
  externalNotes: string;
  externalMeta: ExternalMeta | null;
  creators: CreatorItem[];
  interviews: InterviewItem[];
  applications: ApplicationItem[];
  /** May delete the project (the "Create spaces" permission). */
  canDelete?: boolean;
}) {
  const [section, setSection] = useState<Section>("goals");
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [logsOpen, setLogsOpen] = useState(false);
  const isCampaign = SHOW_CAMPAIGN_TABS && kind === "CAMPAIGN";

  const tabs: { id: Section; label: string; count?: number }[] = [
    { id: "goals", label: "Board", count: board.open || undefined },
    ...(isCampaign ? [{ id: "creators" as Section, label: "Creators", count: creators.length || undefined }] : []),
    // No count here - the tab now covers two separate lists (Applications
    // and Interviews), each with its own count on its own toggle below.
    ...(isCampaign ? [{ id: "calls" as Section, label: "Applicants" }] : []),
    { id: "sheets", label: "Links", count: sheets.length || undefined },
    { id: "external", label: "Notes" },
  ];

  return (
    <div className="studio-page fl-page sp-space">
      <>
        {/* One header row, as on the board: back to all spaces, the name, then the tools. */}
        <header className="fl-head">
          <div className="sp-space-title">
            <a href="/spaces" className="sp-back" aria-label="All spaces" title="All spaces">
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
            </a>
            <h1 className="fl-title">{campaignName}</h1>
          </div>
          {/* Section switcher on the header row: Board · Links · Notes */}
          <div className="fl-tabs sp-sections" role="tablist" aria-label="Space sections">
            {tabs.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={section === t.id} onClick={() => setSection(t.id)}>
                {t.label}
                {t.count != null && <em className="fl-count">{t.count}</em>}
              </button>
            ))}
          </div>
          <div className="fl-actions">
            {section === "goals" && (
              <button type="button" className="fl-icon-btn" title="Logs" aria-label="Logs" onClick={() => setLogsOpen(true)}>
                <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5M12 7v5l3 2" /></svg>
              </button>
            )}
            <button type="button" className="fl-icon-btn" title="People" aria-label="People" onClick={() => setPeopleOpen(true)}>
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>
            </button>
            {section === "goals" && (
              <button type="button" className="fl-btn" onClick={() => window.dispatchEvent(new CustomEvent("aydus:quick-add", { detail: { spaceId: campaignId } }))}>
                <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
                Add
              </button>
            )}
          </div>
        </header>
      </>
      {logsOpen && <LogsPanel boardId={board.boardId} title={campaignName} onClose={() => setLogsOpen(false)} />}
      {peopleOpen && (
        <CampaignMembersModal campaign={{ id: campaignId, name: campaignName }} onClose={() => setPeopleOpen(false)} />
      )}

      {section === "goals" && (
        <BoardStudio embedded title={campaignName} ownerName={campaignName} ownerId="" viewerName={board.viewerName}
          boardId={board.boardId} switcher={null} goals={board.goals} tasks={board.tasks} people={board.people} />
      )}
      {section === "sheets" && <LinksPanel campaignId={campaignId} links={sheets} />}
      {section !== "goals" && section !== "sheets" && <section className="sp-panel">
      {section === "external" && <ExternalPanel campaignId={campaignId} notes={externalNotes} meta={externalMeta} />}
      {isCampaign && section === "creators" && <CreatorsPanel campaignId={campaignId} creators={creators} />}
      {isCampaign && section === "calls" && <CallsPanel campaignId={campaignId} interviews={interviews} applications={applications} />}
      </section>}
    </div>
  );
}

// One width per column - Link Name, Link, delete. Fixed and narrow: these
// are short values, and letting them stretch across the full row width (the
// old CSS-grid "1fr 2fr" did exactly that) just put a lot of empty space
// between a short name, "Link", and the × all the way at the far right.
/**
 * A space's links: a white row each - its number, its name, and the link
 * (click to open) with a copy button beside it. Click the name to rename,
 * change the link or delete it.
 */
function LinksPanel({ campaignId, links }: { campaignId: string; links: SheetItem[] }) {
  const [editing, setEditing] = useState<SheetItem | "new" | null>(null);
  return (
    <div className="lk2">
      {links.map((l, i) => (
        <div key={l.id} className="lk2-row">
          <span className="lk2-num">{i + 1}</span>
          <button type="button" className="lk2-name" title="Rename, change or delete" onClick={() => setEditing(l)}>
            {l.title || <span style={{ color: "var(--faint)", fontWeight: 500 }}>Untitled</span>}
          </button>
          <span className="lk2-link">
            {l.url ? (
              <>
                <a href={ensureUrl(l.url)} target="_blank" rel="noopener noreferrer" title={l.url}>{l.url.replace(/^https?:\/\/(www\.)?/i, "")}</a>
                <CopyButton text={ensureUrl(l.url)} />
              </>
            ) : (
              <button type="button" className="lk2-empty" onClick={() => setEditing(l)}>Add link…</button>
            )}
          </span>
        </div>
      ))}
      <button type="button" className="lk2-add" onClick={() => setEditing("new")}>+ Add a link</button>
      {editing && <LinkModal campaignId={campaignId} link={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className={`lk2-copy${done ? " is-done" : ""}`} title="Copy link" aria-label="Copy link"
      onClick={() => {
        navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1200); }).catch(() => {});
      }}>
      {done
        ? <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
        : <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a1 1 0 0 1 1-1h10" /></svg>}
      <span className="lk2-tip">Copied</span>
    </button>
  );
}

/** Add a link, or rename / change / delete one. */
function LinkModal({ campaignId, link, onClose }: { campaignId: string; link: SheetItem | null; onClose: () => void }) {
  const router = useRouter();
  const [title, setTitle] = useState(link?.title ?? "");
  const [url, setUrl] = useState(link?.url ?? "");
  const [err, setErr] = useState("");
  const [pending, startT] = useTransition();
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  function save() {
    if (!title.trim() && !url.trim()) { setErr("Give it a name or a link."); return; }
    if (url.trim() && !/^(https?:\/\/)?[^\s/.]+\.[^\s]{2,}$/i.test(url.trim())) { setErr("That link doesn't look right. Paste the full address, like https://docs.google.com/…"); return; }
    setErr("");
    startT(async () => {
      let id = link?.id;
      if (!id) {
        const made = await addLinkAction(campaignId);
        if (!made.ok) { setErr(made.message || "Couldn’t add that."); return; }
        id = made.id;
      }
      const saves = [];
      if (title.trim() !== (link?.title ?? "")) saves.push(updateLinkFieldAction(id, "title", title.trim()));
      if (url.trim() !== (link?.url ?? "")) saves.push(updateLinkFieldAction(id, "url", url.trim()));
      const failed = (await Promise.all(saves)).find((r) => !r.ok);
      if (failed) { setErr(failed.message || "Couldn’t save that."); return; }
      router.refresh();
      onClose();
    });
  }

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "var(--kb-14161F-a04)", zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center", padding: 20, animation: "ui-scrim-in .2s ease" }}>
      <div role="dialog" aria-modal="true" aria-label={link ? "Edit link" : "Add a link"} onClick={(e) => e.stopPropagation()}
        style={{ width: "min(480px, 100%)", boxSizing: "border-box", background: "var(--kb-FFFFFF)", borderRadius: 16, padding: 24, animation: "ui-sheet-in .3s var(--ease-out)", fontFamily: "var(--font-studio)" }}>
        <h3 style={{ margin: "0 0 16px", fontSize: 18, fontWeight: 600 }}>{link ? "Edit link" : "Add a link"}</h3>
        <label className="fl-label" style={{ marginBottom: 6 }} htmlFor="lk-name">Name</label>
        <input id="lk-name" autoFocus className="fl-input" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. P&L 2026"
          onKeyDown={(e) => { if (e.key === "Enter") save(); }} />
        <label className="fl-label" htmlFor="lk-url" style={{ marginTop: 14, marginBottom: 6 }}>Link</label>
        <input id="lk-url" className="fl-input" value={url} onChange={(e) => setUrl(e.target.value.replace(/\s/g, ""))} placeholder="https://…" inputMode="url"
          onKeyDown={(e) => { if (e.key === "Enter") save(); }} />
        {err && <div style={{ marginTop: 10, fontSize: 13, color: "var(--err)" }}>{err}</div>}
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 20 }}>
          {link && <button type="button" className="fl-btn quiet" style={{ color: "var(--kf-C2392F)" }} onClick={() => setDeleting(true)}>Delete</button>}
          <span style={{ flex: 1 }} />
          <button type="button" className="fl-btn ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="fl-btn" disabled={pending} onClick={save}>{pending ? "Saving…" : link ? "Save" : "Add"}</button>
        </div>
      </div>
      {deleting && link && (
        <ConfirmDialog title="Delete this link?" body={<>&ldquo;{link.title || link.url || "This link"}&rdquo; will be removed. This can&rsquo;t be undone.</>}
          confirmLabel="Delete" pending={pending} onCancel={() => setDeleting(false)}
          onConfirm={() => startT(async () => {
            const res = await deleteSheetAction(link.id);
            if (!res.ok) { setErr(res.message || "Couldn’t delete that."); setDeleting(false); return; }
            router.refresh();
            onClose();
          })} />
      )}
    </div>
  );
}

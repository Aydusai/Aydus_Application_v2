"use client";

import { useState, useEffect, useRef, useTransition } from "react";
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
import { StudioHead } from "../studio";
import { Th, td, TextCell, cellInputStyle, ensureUrl } from "./table-cells";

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
    { id: "goals", label: "Goals", count: board.open || undefined },
    ...(isCampaign ? [{ id: "creators" as Section, label: "Creators", count: creators.length || undefined }] : []),
    // No count here - the tab now covers two separate lists (Applications
    // and Interviews), each with its own count on its own toggle below.
    ...(isCampaign ? [{ id: "calls" as Section, label: "Applicants" }] : []),
    { id: "sheets", label: "Links", count: sheets.length || undefined },
    { id: "external", label: "Notes" },
  ];

  return (
    <div className="studio-page" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <StudioHead title={campaignName} tint={kind === "CAMPAIGN" ? "peach" : "mint"} back={{ href: "/spaces", label: "All spaces" }}>
        {/* Section switcher: Goals · Links · Notes */}
        <div className="studio-tabs" role="tablist" aria-label="Space sections">
          {tabs.map((t) => {
            const on = section === t.id;
            return (
              <button key={t.id} type="button" role="tab" aria-selected={on} onClick={() => setSection(t.id)} className={`studio-tab${on ? " is-active" : ""}`} style={{ border: 0, cursor: "pointer", fontFamily: "inherit", background: on ? undefined : "transparent" }}>
                {t.label}
                {t.count != null && <span style={{ marginLeft: 7, opacity: 0.7, fontWeight: 600 }}>{t.count}</span>}
              </button>
            );
          })}
        </div>
        {section === "goals" && (
          <button type="button" className="btn btn-ghost" style={{ border: 0 }} onClick={() => setLogsOpen(true)}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5M12 7v5l3 2" /></svg>
            Logs
          </button>
        )}
        <button type="button" className="btn btn-ghost" onClick={() => setPeopleOpen(true)}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>
          People
        </button>
        {section === "goals" && (
          <button type="button" className="btn" style={{ background: "var(--studio-blue)" }} onClick={() => window.dispatchEvent(new Event("aydus:space-add"))}>
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
            Add
          </button>
        )}
      </StudioHead>
      {logsOpen && <LogsPanel boardId={board.boardId} title={campaignName} onClose={() => setLogsOpen(false)} />}
      {peopleOpen && (
        <CampaignMembersModal campaign={{ id: campaignId, name: campaignName }} onClose={() => setPeopleOpen(false)} />
      )}

      {section === "goals" && (
        <BoardStudio embedded title={campaignName} ownerName={campaignName} ownerId="" viewerName={board.viewerName}
          boardId={board.boardId} switcher={null} goals={board.goals} tasks={board.tasks} people={board.people} />
      )}
      {section !== "goals" && <section className="studio-card">
      {section === "sheets" && <LinksPanel campaignId={campaignId} links={sheets} />}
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
const LINK_COLUMN_WIDTHS = [220, 90, 40];

// ── Links section: a plain Link Name / Link table, "+ Add" appends a blank row ──
function LinksPanel({ campaignId, links }: { campaignId: string; links: SheetItem[] }) {
  const router = useRouter();
  const [adding, startAdd] = useTransition();

  function addRow() {
    startAdd(async () => {
      const res = await addLinkAction(campaignId);
      if (!res.ok) alert(res.message || "Couldn’t add that.");
      else router.refresh();
    });
  }

  return (
    <div>
      {links.length > 0 && (
        <table style={{ borderCollapse: "collapse", width: "auto", tableLayout: "fixed", marginBottom: 14 }}>
          <colgroup>
            {LINK_COLUMN_WIDTHS.map((w, i) => <col key={i} style={{ width: w }} />)}
          </colgroup>
          <thead>
            <tr style={{ fontSize: 11, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--soft)" }}>
              <Th>Link Name</Th>
              <Th>Link</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {links.map((l) => (
              <LinkRow key={l.id} link={l} />
            ))}
          </tbody>
        </table>
      )}
      {links.length === 0 && (
        <div style={{ padding: "26px 20px", marginBottom: 14, borderRadius: 16, background: "var(--panel)", textAlign: "center" }}>
          <div style={{ fontSize: 15.5, fontWeight: 700, marginBottom: 4 }}>No links yet</div>
          <div style={{ fontSize: 14, color: "var(--soft)" }}>Keep this space&rsquo;s sheets, docs and dashboards one click away.</div>
        </div>
      )}
      <button type="button" className="btn" onClick={addRow} disabled={adding}>
        {adding ? "Adding…" : "+ Add link"}
      </button>
    </div>
  );
}

function LinkRow({ link }: { link: SheetItem }) {
  const router = useRouter();
  const [, startSave] = useTransition();
  const [deleting, setDeleting] = useState(false);
  const [pending, startDelete] = useTransition();

  function save(field: "title" | "url", value: string) {
    startSave(async () => {
      const res = await updateLinkFieldAction(link.id, field, value);
      if (!res.ok) alert(res.message || "Couldn’t save that.");
      else router.refresh();
    });
  }

  function remove() {
    startDelete(async () => {
      const res = await deleteSheetAction(link.id);
      if (!res.ok) { alert(res.message || "Couldn’t delete that."); return; }
      setDeleting(false);
      router.refresh();
    });
  }

  return (
    <tr style={{ borderTop: "1px solid var(--line)" }}>
      <td style={{ ...td, overflow: "hidden" }}>
        <TextCell value={link.title} placeholder="Name" onSave={(v) => save("title", v)} />
      </td>
      <td style={td}>
        <LinkCell value={link.url} onSave={(v) => save("url", v)} />
      </td>
      <td style={td}>
        <button
          type="button"
          onClick={() => setDeleting(true)}
          title="Delete this link"
          style={{ background: "none", border: 0, cursor: "pointer", color: "var(--faint)", fontSize: 16, padding: "0 4px", lineHeight: 1 }}
        >
          ×
        </button>
        {deleting && (
          <ConfirmDialog
            title="Delete this link?"
            body={<>&ldquo;{link.title || link.url || "This row"}&rdquo; will be removed. This can&rsquo;t be undone.</>}
            confirmLabel="Delete"
            pending={pending}
            onCancel={() => setDeleting(false)}
            onConfirm={remove}
          />
        )}
      </td>
    </tr>
  );
}

/** Plain text (or "Add link…") until clicked, then a box - same click-to-edit
 *  convention as everywhere else, so a saved link reads as a clickable link
 *  instead of staying an open input box. */
function LinkCell({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => { if (!editing) setDraft(value); }, [value, editing]);
  useEffect(() => { if (editing) ref.current?.focus(); }, [editing]);

  function commit() {
    setEditing(false);
    if (draft !== value) onSave(draft);
  }

  if (editing) {
    return (
      <input
        ref={ref}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") ref.current?.blur();
          if (e.key === "Escape") { setDraft(value); setEditing(false); }
        }}
        placeholder="https://…"
        style={cellInputStyle}
      />
    );
  }

  if (!value) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        style={{ all: "unset", cursor: "text", fontSize: 13.5, color: "var(--faint)" }}
        title="Click to add a link"
      >
        Add link…
      </button>
    );
  }

  return (
    <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <a
        href={ensureUrl(value)}
        target="_blank"
        rel="noopener noreferrer"
        style={{ fontSize: 13.5, fontWeight: 600, color: "var(--link, #4b3fd6)" }}
      >
        Link
      </a>
      <button
        type="button"
        onClick={() => setEditing(true)}
        title="Click to edit"
        style={{ all: "unset", cursor: "pointer", color: "var(--faint)", fontSize: 12, lineHeight: 1 }}
      >
        ✎
      </button>
    </span>
  );
}

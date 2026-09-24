"use client";

import { useState, useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addLinkAction, updateLinkFieldAction, deleteSheetAction } from "@/app/actions";
import { SpaceGoalsTable, activeGoalCount, type GoalItem } from "./goals-client";
import { ExternalPanel, type ExternalMeta } from "./external-client";
import { CreatorsPanel, type CreatorItem } from "./creators-client";
import { CallsPanel, type InterviewItem, type ApplicationItem } from "./calls-client";
import { ConfirmDialog } from "../confirm";
import { Th, td, TextCell, cellInputStyle, ensureUrl } from "./table-cells";

export type SheetItem = {
  id: string;
  title: string;
  url: string;
};

type Section = "goals" | "creators" | "calls" | "sheets" | "external";

// One campaign, with Goals · Links · Notes always, and Creators/Calls as two
// more tabs only for a CAMPAIGN-kind space — tracking content creators and
// interview candidates has nothing to do with an internal Division's work.
export function CampaignView({
  campaignId,
  campaignName,
  kind,
  sheets,
  goals,
  people,
  externalNotes,
  externalMeta,
  creators,
  interviews,
  applications,
}: {
  campaignId: string;
  campaignName: string;
  kind: string;
  sheets: SheetItem[];
  goals: GoalItem[];
  people: string[];
  externalNotes: string;
  externalMeta: ExternalMeta | null;
  creators: CreatorItem[];
  interviews: InterviewItem[];
  applications: ApplicationItem[];
}) {
  const [section, setSection] = useState<Section>("goals");
  const isCampaign = kind === "CAMPAIGN";

  const tabs: { id: Section; label: string; count?: number }[] = [
    { id: "goals", label: "Goals", count: activeGoalCount(goals) || undefined },
    ...(isCampaign ? [{ id: "creators" as Section, label: "Creators", count: creators.length || undefined }] : []),
    // No count here — the tab now covers two separate lists (Applications
    // and Interviews), each with its own count on its own toggle below.
    ...(isCampaign ? [{ id: "calls" as Section, label: "Applicants" }] : []),
    { id: "sheets", label: "Links", count: sheets.length || undefined },
    { id: "external", label: "Notes" },
  ];

  return (
    <div>
      {/* Space names are set in capitals wherever they appear — the sidebar, the
          goals table, here — so one space reads the same on every screen. */}
      <h1 style={{ fontSize: "clamp(26px,4.4vw,38px)", marginBottom: 16, letterSpacing: "0.01em", textTransform: "uppercase" }}>{campaignName}</h1>

      {/* Section switcher: Goals · Creators · Calls · Links · Notes */}
      <div style={{ display: "flex", gap: 26, borderBottom: "1px solid var(--line)", marginBottom: 26 }}>
        {tabs.map((t) => {
          const on = section === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setSection(t.id)}
              style={{
                fontFamily: "var(--font-sans)", fontSize: 15, fontWeight: on ? 700 : 500,
                cursor: "pointer", background: "none", border: "none", padding: "6px 0 12px",
                color: on ? "var(--ink)" : "var(--soft)",
                borderBottom: `2px solid ${on ? "var(--ink)" : "transparent"}`, marginBottom: -1,
              }}
            >
              {t.label}
              {t.count != null && (
                <span className="faint" style={{ fontSize: 12, marginLeft: 7, fontWeight: 500 }}>{t.count}</span>
              )}
            </button>
          );
        })}
      </div>

      {section === "goals" && (
        <SpaceGoalsTable campaignId={campaignId} goals={goals} people={people} />
      )}
      {section === "sheets" && <LinksPanel campaignId={campaignId} links={sheets} />}
      {section === "external" && <ExternalPanel campaignId={campaignId} notes={externalNotes} meta={externalMeta} />}
      {isCampaign && section === "creators" && <CreatorsPanel campaignId={campaignId} creators={creators} />}
      {isCampaign && section === "calls" && <CallsPanel campaignId={campaignId} interviews={interviews} applications={applications} />}
    </div>
  );
}

// One width per column — Link Name, Link, delete. Fixed and narrow: these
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
      <button type="button" className="btn btn-ghost" style={{ padding: "9px 18px", fontSize: 13 }} onClick={addRow} disabled={adding}>
        {adding ? "Adding…" : "+ Add"}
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

/** Plain text (or "Add link…") until clicked, then a box — same click-to-edit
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

"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { createCreatorAction, updateCreatorFieldAction, deleteCreatorAction } from "@/app/actions";
import { ConfirmDialog } from "../confirm";
import { Chevron } from "../chevron";
import { TONE, PillSelect } from "../pill";

export type CreatorItem = {
  id: string;
  name: string;
  handleLinks: string; // raw text, one link per line
  remarks: string;
  contentStatus: string;
  contract: string;
  trackerTool: string;
  autoDm: string;
  payoutStructure: string;
  credentials: string;
  followups: string;
  /** Pre-formatted server-side — "23 Sep 2026" — from Creator.updatedAt. */
  updatedAtLabel: string;
};

// "Posting" was one status covering three real stages of a creator's own
// progress — replaced by Test, Trial, Core so the table shows which one
// they're actually at.
const CONTENT_STATUS_OPTIONS: { value: string; label: string; tone: keyof typeof TONE }[] = [
  { value: "TO_START", label: "To Start", tone: "blue" },
  { value: "WARMUP", label: "Warmup", tone: "amber" },
  { value: "TEST", label: "Test", tone: "teal" },
  { value: "TRIAL", label: "Trial", tone: "purple" },
  { value: "CORE", label: "Core", tone: "green" },
  { value: "MIA", label: "MIA", tone: "orange" },
  { value: "DROPPED_OUT", label: "Dropped Out", tone: "red" },
  { value: "TERMINATED", label: "Terminated", tone: "red" },
];
const CONTRACT_OPTIONS: { value: string; label: string; tone: keyof typeof TONE }[] = [
  { value: "TO_SEND", label: "To Send", tone: "amber" },
  { value: "SIGNED", label: "Signed", tone: "green" },
  { value: "NOT_SIGNED", label: "Not Signed", tone: "red" },
];
const TRACKER_OPTIONS: { value: string; label: string; tone: keyof typeof TONE }[] = [
  { value: "ADDED", label: "Added", tone: "green" },
  { value: "NOT_ADDED", label: "Not Added", tone: "red" },
];
const AUTODM_OPTIONS: { value: string; label: string; tone: keyof typeof TONE }[] = [
  { value: "ENABLED", label: "Enabled", tone: "green" },
  { value: "NOT_ENABLED", label: "Not enabled", tone: "red" },
];
// How many follow-ups it's taken to get a response — 1 reads as good (green),
// climbing to 3 reads as a real concern (red), same green→red arc as every
// other status pill in this table.
const FOLLOWUPS_OPTIONS: { value: string; label: string; tone: keyof typeof TONE }[] = [
  { value: "1", label: "1", tone: "green" },
  { value: "2", label: "2", tone: "amber" },
  { value: "3", label: "3", tone: "red" },
];

// One width per column, in table order — the source of truth for the
// <colgroup>. Last updated, Remarks, Name, Handle links, Content Status,
// Contract, Tracker tool, AutoDM, Payout structure, Credentials, Followups, menu.
const COLUMN_WIDTHS = [120, 220, 170, 190, 144, 122, 114, 128, 180, 180, 100, 70];

/** Dropped Out and Terminated are the two "no longer active" content statuses. */
function isInactiveStatus(status: string): boolean {
  return status === "DROPPED_OUT" || status === "TERMINATED";
}

// The order each toggle's rows sort into automatically. Anything not listed
// (there's nothing else on either side today) falls after the named ranks
// rather than disappearing, so an unrecognized status is never hidden.
const ACTIVE_RANK: Record<string, number> = { CORE: 0, TRIAL: 1, TEST: 2, WARMUP: 3, TO_START: 4, MIA: 5 };
const INACTIVE_RANK: Record<string, number> = { DROPPED_OUT: 0, TERMINATED: 1 };
function byStatusRank(rank: Record<string, number>) {
  return (a: CreatorItem, b: CreatorItem) =>
    (rank[a.contentStatus] ?? 99) - (rank[b.contentStatus] ?? 99) ||
    Number(a.contract === "NOT_SIGNED") - Number(b.contract === "NOT_SIGNED") ||
    a.name.localeCompare(b.name);
}

/**
 * The Creators tab on a space — styled like the Employees list (plain rows,
 * a hairline between them, uppercase column labels) rather than the Goals
 * table's boxed/resizable look, which read as busier than this data needs.
 * Every cell still edits in place: plain text becomes a box on click, the
 * four status columns are always a live dropdown. "Last updated" is the one
 * column nobody can touch directly — it's Prisma's own @updatedAt, bumped on
 * any other write to the row, so it's always really the last touch.
 */
export function CreatorsPanel({ campaignId, creators }: { campaignId: string; creators: CreatorItem[] }) {
  const router = useRouter();
  const [adding, startAdd] = useTransition();
  const [view, setView] = useState<"active" | "inactive">("active");
  // A brand-new row has no Content Status/Contract set yet, so the rank sort
  // would drop it wherever "To Start" happens to fall rather than right where
  // you're about to type into it. Pinned here (newest first) until you
  // actually set one of those two — at which point it's unpinned and the
  // normal sort takes over, "reordering" it into place.
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);

  function addRow() {
    startAdd(async () => {
      const res = await createCreatorAction(campaignId);
      if (!res.ok) { alert(res.message || "Couldn’t add that."); return; }
      setPinnedIds((prev) => [res.id, ...prev]);
      router.refresh();
    });
  }

  function settle(id: string) {
    setPinnedIds((prev) => prev.filter((p) => p !== id));
  }

  // Dropped Out / Terminated fall out of the main "Active creators" view
  // entirely rather than just sinking toward the bottom of one long table —
  // the two toggles are that grouping, made explicit and switchable.
  // Sort is stable, so two creators sharing a status keep whatever order
  // they were already in relative to each other. Pinned (unsettled) rows are
  // pulled out first, newest on top, ahead of everything the rank sort orders.
  function orderWithPinned(list: CreatorItem[], rank: Record<string, number>) {
    const pinned = pinnedIds.map((id) => list.find((c) => c.id === id)).filter((c): c is CreatorItem => Boolean(c));
    const pinnedIdSet = new Set(pinned.map((c) => c.id));
    const rest = list.filter((c) => !pinnedIdSet.has(c.id)).sort(byStatusRank(rank));
    return [...pinned, ...rest];
  }
  const activeCreators = orderWithPinned(creators.filter((c) => !isInactiveStatus(c.contentStatus)), ACTIVE_RANK);
  const inactiveCreators = orderWithPinned(creators.filter((c) => isInactiveStatus(c.contentStatus)), INACTIVE_RANK);
  const shown = view === "active" ? activeCreators : inactiveCreators;

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 18 }}>
        <div style={{ display: "flex", gap: 10 }}>
          <ToggleTab
            label="Active creators"
            count={activeCreators.length}
            tone="green"
            active={view === "active"}
            onClick={() => setView("active")}
          />
          <ToggleTab
            label="Inactive creators"
            count={inactiveCreators.length}
            tone="red"
            active={view === "inactive"}
            onClick={() => setView("inactive")}
          />
        </div>
        <button type="button" className="btn" style={{ padding: "10px 20px", fontSize: 13 }} onClick={addRow} disabled={adding}>
          {adding ? "Adding…" : "+ Add creator"}
        </button>
      </div>

      {shown.length === 0 ? (
        <div className="card" style={{ padding: "34px 24px", textAlign: "center" }}>
          <p className="serif muted" style={{ fontSize: 18, margin: "0 0 4px" }}>
            {creators.length === 0 ? "No creators yet." : view === "active" ? "No active creators." : "No inactive creators."}
          </p>
          <p className="faint" style={{ fontSize: 14, margin: 0 }}>
            {creators.length === 0
              ? <>Add the first one with <strong>+ Add creator</strong>.</>
              : "Nothing to show in this view yet."}
          </p>
        </div>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ borderCollapse: "collapse", width: "100%", minWidth: COLUMN_WIDTHS.reduce((a, b) => a + b, 0), tableLayout: "fixed" }}>
            {/* table-layout: fixed makes these the real, final column widths —
                a cell's own min/max-width isn't reliably honored under the
                browser's default "auto" layout, which is free to widen a
                column to fit whatever the longest cell in it turns out to be.
                A colgroup is the one way to guarantee a column truly can't
                grow past this, no matter how long a Remarks entry gets. */}
            <colgroup>
              {COLUMN_WIDTHS.map((w, i) => <col key={i} style={{ width: w }} />)}
            </colgroup>
            <thead>
              <tr style={{ fontSize: 11, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--soft)" }}>
                <Th>Last updated</Th>
                <Th>Remarks</Th>
                <Th>Name</Th>
                <Th>Handle links</Th>
                <Th>Content Status</Th>
                <Th>Contract</Th>
                <Th>Tracker tool</Th>
                <Th>AutoDM</Th>
                <Th>Payout structure</Th>
                <Th>Credentials</Th>
                <Th>Followups</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => (
                <CreatorRow key={c.id} creator={c} onSettle={settle} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/**
 * The Active/Inactive switch — a caret beside a colored badge, matching the
 * status pills used inside the table (and the ACTIVE/EXITED badge on the
 * Employees list) rather than the plain dark pill used for other toggles
 * elsewhere in the portal.
 */
function ToggleTab({
  label, count, tone, active, onClick,
}: {
  label: string; count: number; tone: keyof typeof TONE; active: boolean; onClick: () => void;
}) {
  const t = TONE[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      style={{
        display: "inline-flex", alignItems: "center", gap: 6,
        fontFamily: "var(--font-sans)", fontSize: 11, fontWeight: 700,
        textTransform: "uppercase", letterSpacing: ".04em",
        padding: "6px 12px", borderRadius: 999, cursor: "pointer", whiteSpace: "nowrap",
        border: `1px solid ${active ? "transparent" : "var(--line)"}`,
        background: active ? t.bg : "var(--sheet)",
        color: active ? t.fg : "var(--soft)",
      }}
    >
      <Chevron color={active ? t.fg : "var(--soft)"} rotate={active ? 0 : -90} />
      {label}
      <span style={{ opacity: 0.75, fontWeight: 600 }}>{count}</span>
    </button>
  );
}

function Th({ children }: { children?: React.ReactNode }) {
  return (
    <th style={{ textAlign: "left", padding: "0 16px 12px 0", fontWeight: 600, whiteSpace: "nowrap" }}>
      {children}
    </th>
  );
}
// Every cell now renders single-line (long text previews on hover instead of
// growing the row), so the row can afford to sit noticeably thinner than it
// did when a 3-line Remarks entry decided how tall the whole row was.
const td: React.CSSProperties = { padding: "7px 16px 7px 0", fontSize: 14, verticalAlign: "middle" };

function CreatorRow({ creator, onSettle }: { creator: CreatorItem; onSettle?: (id: string) => void }) {
  const router = useRouter();
  const [, startSave] = useTransition();
  const [deleting, setDeleting] = useState(false);
  const [pending, startDelete] = useTransition();

  function save(field: string, value: string) {
    startSave(async () => {
      const res = await updateCreatorFieldAction(creator.id, field, value);
      if (!res.ok) { alert(res.message || "Couldn’t save that."); return; }
      // Content Status and Contract are the two fields the sort actually
      // reads — setting either means this row is ready to take its real
      // place in the list instead of staying pinned at the top.
      if (field === "contentStatus" || field === "contract") onSettle?.(creator.id);
      router.refresh();
    });
  }

  function remove() {
    startDelete(async () => {
      const res = await deleteCreatorAction(creator.id);
      if (!res.ok) { alert(res.message || "Couldn’t delete that."); return; }
      setDeleting(false);
      router.refresh();
    });
  }

  // Fixed column widths (the colgroup on the table) mean a cell's own
  // min/max-width no longer does anything — only overflow:hidden is still
  // needed here, to actually clip the text now that the column genuinely
  // can't grow past it.
  return (
    <tr style={{ borderTop: "1px solid var(--line)" }}>
      <td style={{ ...td, color: "var(--faint)", whiteSpace: "nowrap" }}>{creator.updatedAtLabel}</td>
      <td style={{ ...td, overflow: "hidden" }}>
        <TextCell value={creator.remarks} placeholder="—" multiline onSave={(v) => save("remarks", v)} />
      </td>
      <td style={{ ...td, overflow: "hidden" }}>
        <TextCell value={creator.name} placeholder="Name" bold onSave={(v) => save("name", v)} />
      </td>
      <td style={td}>
        <HandleLinksCell value={creator.handleLinks} onSave={(v) => save("handleLinks", v)} />
      </td>
      <td style={td}>
        <PillSelect value={creator.contentStatus} options={CONTENT_STATUS_OPTIONS} onChange={(v) => save("contentStatus", v)} />
      </td>
      <td style={td}>
        <PillSelect value={creator.contract} options={CONTRACT_OPTIONS} onChange={(v) => save("contract", v)} />
      </td>
      <td style={td}>
        <PillSelect value={creator.trackerTool} options={TRACKER_OPTIONS} onChange={(v) => save("trackerTool", v)} />
      </td>
      <td style={td}>
        <PillSelect value={creator.autoDm} options={AUTODM_OPTIONS} onChange={(v) => save("autoDm", v)} />
      </td>
      <td style={{ ...td, overflow: "hidden" }}>
        <PayoutCell value={creator.payoutStructure} onSave={(v) => save("payoutStructure", v)} />
      </td>
      <td style={{ ...td, overflow: "hidden" }}>
        <CredentialsCell value={creator.credentials} onSave={(v) => save("credentials", v)} />
      </td>
      <td style={td}>
        <PillSelect value={creator.followups} options={FOLLOWUPS_OPTIONS} onChange={(v) => save("followups", v)} />
      </td>
      <td style={td}>
        <button
          type="button"
          onClick={() => setDeleting(true)}
          className="link"
          style={{ fontSize: 13, color: "var(--err)", background: "none", border: 0, cursor: "pointer", padding: 0 }}
        >
          Delete
        </button>
        {/* Nested inside this <td> rather than as a <tr> sibling — a real
            <table> only accepts <td>/<th> as row children, and this renders
            as a fixed full-screen overlay regardless of where in the DOM it
            sits. */}
        {deleting && (
          <ConfirmDialog
            title="Delete this creator?"
            body={<>&ldquo;{creator.name || "This row"}&rdquo; and everything on it will be removed. This can&rsquo;t be undone.</>}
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

const cellInputStyle: React.CSSProperties = {
  width: "100%", fontFamily: "var(--font-sans)", fontSize: 13.5, color: "var(--ink)",
  background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 7,
  padding: "6px 8px", outline: "none", minWidth: 0, resize: "vertical",
};

/** Plain text until clicked, then a box; saves on blur, Escape cancels. */
function TextCell({
  value, placeholder, multiline = false, bold = false, center = false, onSave,
}: {
  value: string; placeholder: string; multiline?: boolean; bold?: boolean; center?: boolean; onSave: (v: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [hover, setHover] = useState(false);
  const [previewPos, setPreviewPos] = useState<{ top: number; left: number } | null>(null);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const ref = useRef<HTMLTextAreaElement & HTMLInputElement>(null);

  useEffect(() => { if (!editing) setDraft(value); }, [value, editing]);
  useEffect(() => { if (editing) ref.current?.focus(); }, [editing]);

  function commit() {
    setEditing(false);
    if (draft !== value) onSave(draft);
  }

  if (!editing) {
    return (
      <>
        <button
          ref={anchorRef}
          type="button"
          onClick={() => setEditing(true)}
          onMouseEnter={() => {
            if (!multiline || !value) return;
            const r = anchorRef.current?.getBoundingClientRect();
            if (r) setPreviewPos({ top: r.bottom + 6, left: r.left });
            setHover(true);
          }}
          onMouseLeave={() => setHover(false)}
          style={{
            all: "unset", cursor: "text", fontSize: bold ? 14.5 : 13.5, fontWeight: bold ? 500 : 400,
            minWidth: 0, maxWidth: "100%",
            // Centering a full-width, left-aligned block just moves where the
            // text starts, not the text itself — an inline-block that shrinks
            // to its own content is what a parent <td>'s text-align:center
            // actually centers.
            display: center ? "inline-block" : "block", width: center ? "auto" : "100%", textAlign: "left",
            color: value ? "var(--ink)" : "var(--faint)", whiteSpace: "nowrap",
            overflow: "hidden", textOverflow: "ellipsis", lineHeight: 1.4,
          }}
          title={multiline ? undefined : "Click to edit"}
        >
          {value || placeholder}
        </button>
        {/* A fixed row height means a long Remarks/Payout entry can't just
            grow the cell — the full text shows on hover instead, the same
            way a goal's description does, and via a portal so it isn't
            clipped by this table's own horizontal scrollbar. */}
        {multiline && hover && value && previewPos && typeof document !== "undefined" && createPortal(
          <div
            style={{
              position: "fixed", top: previewPos.top, left: previewPos.left, zIndex: 90,
              width: 260, maxWidth: "70vw", background: "var(--sheet)", color: "var(--ink)",
              border: "1px solid var(--line)", borderRadius: 10, padding: "10px 12px",
              fontSize: 13.5, lineHeight: 1.5, whiteSpace: "pre-wrap", wordBreak: "break-word",
              maxHeight: 220, overflowY: "auto", boxShadow: "0 14px 34px rgba(23,21,15,.14)",
              pointerEvents: "none",
            }}
          >
            {value}
          </div>,
          document.body
        )}
      </>
    );
  }

  return multiline ? (
    <textarea
      ref={ref}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === "Escape") { setDraft(value); setEditing(false); } }}
      rows={3}
      style={cellInputStyle}
    />
  ) : (
    <input
      ref={ref}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") ref.current?.blur();
        if (e.key === "Escape") { setDraft(value); setEditing(false); }
      }}
      style={cellInputStyle}
    />
  );
}

/** "https://x" -> as typed; "instagram.com/x" -> "https://instagram.com/x". */
function ensureUrl(link: string): string {
  return /^https?:\/\//i.test(link) ? link : `https://${link}`;
}

/** A full profile URL reads as a short platform label instead — IG, TT, YT,
 *  FB — so a creator with several links stays a one-line row rather than
 *  stacking a URL per link. Anything that isn't one of the four known
 *  platforms still shows, as "Link", so nothing typed in ever just vanishes. */
function detectPlatform(link: string): string {
  const l = link.toLowerCase();
  if (l.includes("instagram.com")) return "IG";
  if (l.includes("tiktok.com")) return "TT";
  if (l.includes("youtube.com") || l.includes("youtu.be")) return "YT";
  if (l.includes("facebook.com") || l.includes("fb.watch")) return "FB";
  return "Link";
}

/**
 * IG / TikTok / YouTube — one link per line. Reads as a stack of clickable
 * links; an "Edit" line underneath opens the same box a plain text cell
 * would, pre-filled one line per link.
 */
function HandleLinksCell({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLTextAreaElement>(null);
  const lines = value.split("\n").map((l) => l.trim()).filter(Boolean);

  useEffect(() => { if (!editing) setDraft(value); }, [value, editing]);
  useEffect(() => { if (editing) ref.current?.focus(); }, [editing]);

  function commit() {
    setEditing(false);
    if (draft !== value) onSave(draft);
  }

  if (editing) {
    return (
      <textarea
        ref={ref}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Escape") { setDraft(value); setEditing(false); } }}
        placeholder={"One link per line"}
        rows={3}
        style={cellInputStyle}
      />
    );
  }

  if (lines.length === 0) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        style={{ all: "unset", cursor: "text", fontSize: 13.5, color: "var(--faint)" }}
        title="Click to add links"
      >
        Add links…
      </button>
    );
  }

  return (
    // Clicking the row (not a link itself) opens the editor — same
    // click-to-edit convention as every other cell. Links sit side by side
    // as short platform labels rather than stacked full URLs, so a creator
    // with three or four links doesn't stretch the whole row taller.
    // inline-flex (not flex) so the parent <td>'s text-align:center can
    // actually center this as a block, rather than it always filling the
    // full column width regardless of how many links there are.
    <span
      onClick={() => setEditing(true)}
      style={{ display: "inline-flex", flexWrap: "wrap", gap: 10, maxWidth: "100%", cursor: "text" }}
      title="Click to edit links"
    >
      {lines.map((l, i) => (
        <a
          key={i}
          href={ensureUrl(l)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          title={l}
          style={{ fontSize: 13, fontWeight: 600, color: "var(--link, #4b3fd6)", whiteSpace: "nowrap" }}
        >
          {detectPlatform(l)}
        </a>
      ))}
    </span>
  );
}

// -- Credentials: a small structured record, not free text --

const CREDENTIAL_PLATFORMS = ["Email", "IG", "TT", "YT", "FB"] as const;
type CredentialPlatform = (typeof CREDENTIAL_PLATFORMS)[number];
type CredentialsMap = Partial<Record<CredentialPlatform, { id: string; password: string }>>;

/** Stored as JSON in the same free-text column every other cell here uses —
 *  no schema change needed. Anything that isn't valid JSON (there's no
 *  legacy data in this column yet) is just treated as empty. */
function parseCredentials(raw: string): CredentialsMap {
  if (!raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

const credInputStyle: React.CSSProperties = {
  width: "100%", fontFamily: "var(--font-sans)", fontSize: 13.5, color: "var(--ink)",
  background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 8,
  padding: "8px 10px", outline: "none",
};

/**
 * The Credentials cell — reads as a plain list of which platforms have
 * something saved (just the names, one per line, same convention as Handle
 * links), and opens a small form on click: one row per platform, an ID box
 * and a Password box beside it.
 */
function CredentialsCell({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const map = parseCredentials(value);
  const filled = CREDENTIAL_PLATFORMS.filter((p) => (map[p]?.id || "").trim() || (map[p]?.password || "").trim());

  function handleSave(next: CredentialsMap) {
    // Only platforms with something actually in them get stored — keeps the
    // saved JSON (and so the "which platforms are filled" list) honest.
    const cleaned: CredentialsMap = {};
    for (const p of CREDENTIAL_PLATFORMS) {
      const id = (next[p]?.id || "").trim();
      const password = (next[p]?.password || "").trim();
      if (id || password) cleaned[p] = { id, password };
    }
    setOpen(false);
    onSave(JSON.stringify(cleaned));
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        // inline-block, not a full-width block — the parent <td>'s
        // text-align:center only has something to center once this shrinks
        // to its own content instead of always filling the column.
        style={{ all: "unset", cursor: "pointer", display: "inline-block", maxWidth: "100%" }}
        title="Click to edit credentials"
      >
        {filled.length === 0 ? (
          <span style={{ fontSize: 13.5, color: "var(--faint)" }}>—</span>
        ) : (
          // Side by side, same as Handle links — a row stays one line no
          // matter how many platforms are filled in for this creator.
          <span style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            {filled.map((p) => (
              <span key={p} style={{ fontSize: 13, fontWeight: 600, color: "var(--ink)" }}>{p}</span>
            ))}
          </span>
        )}
      </button>
      {open && <CredentialsModal initial={map} onClose={() => setOpen(false)} onSave={handleSave} />}
    </>
  );
}

function CredentialsModal({
  initial, onClose, onSave,
}: {
  initial: CredentialsMap; onClose: () => void; onSave: (m: CredentialsMap) => void;
}) {
  const [draft, setDraft] = useState<CredentialsMap>(() => {
    const d: CredentialsMap = {};
    for (const p of CREDENTIAL_PLATFORMS) d[p] = { id: initial[p]?.id ?? "", password: initial[p]?.password ?? "" };
    return d;
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  function setField(p: CredentialPlatform, field: "id" | "password", v: string) {
    setDraft((prev) => ({ ...prev, [p]: { id: prev[p]?.id ?? "", password: prev[p]?.password ?? "", [field]: v } }));
  }

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed", inset: 0, background: "rgba(23,21,15,.4)", zIndex: 80,
        display: "flex", alignItems: "center", justifyContent: "center", padding: 24,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        style={{
          background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 16,
          padding: "24px 24px 20px", width: "100%", maxWidth: 460, textAlign: "left",
        }}
      >
        <h3 style={{ fontSize: 18, margin: "0 0 16px", lineHeight: 1.3 }}>Credentials</h3>

        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "grid", gridTemplateColumns: "52px 1fr 1fr", gap: 8, fontSize: 11, textTransform: "uppercase", letterSpacing: ".06em", color: "var(--soft)", fontWeight: 700 }}>
            <span />
            <span>ID</span>
            <span>Password</span>
          </div>
          {CREDENTIAL_PLATFORMS.map((p) => (
            <div key={p} style={{ display: "grid", gridTemplateColumns: "52px 1fr 1fr", gap: 8, alignItems: "center" }}>
              <span style={{ fontSize: 13.5, fontWeight: 600 }}>{p}</span>
              <input
                value={draft[p]?.id ?? ""}
                onChange={(e) => setField(p, "id", e.target.value)}
                placeholder="ID"
                style={credInputStyle}
              />
              <input
                value={draft[p]?.password ?? ""}
                onChange={(e) => setField(p, "password", e.target.value)}
                placeholder="Password"
                style={credInputStyle}
              />
            </div>
          ))}
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 20 }}>
          <button type="button" className="btn btn-ghost" style={{ padding: "9px 16px", fontSize: 13 }} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn" style={{ padding: "9px 18px", fontSize: 13 }} onClick={() => onSave(draft)}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

// -- Payout structure: a base pay plus a table of view-count bonus tiers --

type PayoutBonus = { views: string; bonus: string };
type PayoutData = { basePay: string; bonuses: PayoutBonus[] };

// What a creator's payout looks like before anyone has actually set one —
// shown pre-filled in the popup so most creators need zero typing, not
// written to the cell until Save is actually pressed.
const DEFAULT_PAYOUT: PayoutData = {
  basePay: "$1000",
  bonuses: [
    { views: "100K", bonus: "$100" },
    { views: "500K", bonus: "$200" },
    { views: "1M", bonus: "$500" },
  ],
};

/** Same convention as Credentials: JSON in the free-text column, nothing
 *  parseable treated as never-set (so the cell shows "—", not a stray "0"). */
function parsePayout(raw: string): PayoutData | null {
  if (!raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && typeof parsed.basePay === "string" && Array.isArray(parsed.bonuses)) {
      return parsed as PayoutData;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * The Payout structure cell — reads as just the base pay ("$1000 Base"),
 * since that's the one number that matters at a glance; the bonus tiers only
 * show inside the popup, same click-to-edit pattern as Credentials.
 */
function PayoutCell({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const saved = parsePayout(value);

  function handleSave(next: PayoutData) {
    const cleaned: PayoutData = {
      basePay: next.basePay.trim(),
      bonuses: next.bonuses
        .map((b) => ({ views: b.views.trim(), bonus: b.bonus.trim() }))
        .filter((b) => b.views || b.bonus),
    };
    setOpen(false);
    onSave(JSON.stringify(cleaned));
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        style={{ all: "unset", cursor: "pointer", display: "inline-block", maxWidth: "100%" }}
        title="Click to edit payout structure"
      >
        {saved?.basePay ? (
          <span style={{ fontSize: 13.5, color: "var(--ink)" }}>{saved.basePay} Base</span>
        ) : (
          <span style={{ fontSize: 13.5, color: "var(--faint)" }}>—</span>
        )}
      </button>
      {open && (
        <PayoutModal
          initial={saved ?? DEFAULT_PAYOUT}
          onClose={() => setOpen(false)}
          onSave={handleSave}
        />
      )}
    </>
  );
}

function PayoutModal({
  initial, onClose, onSave,
}: {
  initial: PayoutData; onClose: () => void; onSave: (v: PayoutData) => void;
}) {
  const [basePay, setBasePay] = useState(initial.basePay);
  const [bonuses, setBonuses] = useState<PayoutBonus[]>(initial.bonuses.length > 0 ? initial.bonuses : [{ views: "", bonus: "" }]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  function setBonusField(i: number, field: "views" | "bonus", v: string) {
    setBonuses((prev) => prev.map((b, idx) => (idx === i ? { ...b, [field]: v } : b)));
  }
  function addTier() {
    setBonuses((prev) => [...prev, { views: "", bonus: "" }]);
  }
  function removeTier(i: number) {
    setBonuses((prev) => prev.filter((_, idx) => idx !== i));
  }

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed", inset: 0, background: "rgba(23,21,15,.4)", zIndex: 80,
        display: "flex", alignItems: "center", justifyContent: "center", padding: 24,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        style={{
          background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 16,
          padding: "24px 24px 20px", width: "100%", maxWidth: 460, textAlign: "left",
        }}
      >
        <h3 style={{ fontSize: 18, margin: "0 0 16px", lineHeight: 1.3 }}>Payout structure</h3>

        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 18 }}>
          <label style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: ".06em", color: "var(--soft)", fontWeight: 700 }}>
            Base pay
          </label>
          <input
            value={basePay}
            onChange={(e) => setBasePay(e.target.value)}
            placeholder="$1000"
            style={credInputStyle}
          />
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 28px", gap: 8, fontSize: 11, textTransform: "uppercase", letterSpacing: ".06em", color: "var(--soft)", fontWeight: 700 }}>
            <span>Views</span>
            <span>Bonus</span>
            <span />
          </div>
          {bonuses.map((b, i) => (
            <div key={i} style={{ display: "grid", gridTemplateColumns: "1fr 1fr 28px", gap: 8, alignItems: "center" }}>
              <input
                value={b.views}
                onChange={(e) => setBonusField(i, "views", e.target.value)}
                placeholder="100K"
                style={credInputStyle}
              />
              <input
                value={b.bonus}
                onChange={(e) => setBonusField(i, "bonus", e.target.value)}
                placeholder="$100"
                style={credInputStyle}
              />
              <button
                type="button"
                onClick={() => removeTier(i)}
                title="Remove tier"
                style={{ all: "unset", cursor: "pointer", color: "var(--soft)", fontSize: 16, textAlign: "center" }}
              >
                ×
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={addTier}
            className="link"
            style={{ fontSize: 13, background: "none", border: 0, cursor: "pointer", padding: 0, textAlign: "left", width: "fit-content" }}
          >
            + Add tier
          </button>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 20 }}>
          <button type="button" className="btn btn-ghost" style={{ padding: "9px 16px", fontSize: 13 }} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn" style={{ padding: "9px 18px", fontSize: 13 }} onClick={() => onSave({ basePay, bonuses })}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

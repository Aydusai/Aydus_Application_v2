"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createCreatorAction, updateCreatorFieldAction, deleteCreatorAction } from "@/app/actions";
import { ConfirmDialog } from "../confirm";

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
  /** Pre-formatted server-side — "23 Sep 2026" — from Creator.updatedAt. */
  updatedAtLabel: string;
};

/** A clean, bold dropdown chevron — Google Sheets' own arrow, not a tiny
 *  glyph that reads differently across fonts and sizes. */
function Chevron({ size = 11, color = "currentColor", rotate = 0 }: { size?: number; color?: string; rotate?: number }) {
  return (
    <svg width={size} height={size * 0.6} viewBox="0 0 10 6" fill="none" style={{ transform: `rotate(${rotate}deg)`, flexShrink: 0 }}>
      <path d="M1 1L5 5L9 1" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// Every dropdown reads as a colored pill rather than a plain box — green and
// red are the two anchors given (#d4edbc / #ffcfc9); everything in between
// (pending, warming up, a concern short of fully lost) gets a pastel in the
// same soft family rather than a jarring bright color.
const TONE = {
  green:  { bg: "#d4edbc", fg: "#2f6b2a" },
  red:    { bg: "#ffcfc9", fg: "#9a352a" },
  amber:  { bg: "#ffe8b8", fg: "#8a6414" },
  orange: { bg: "#ffdcb8", fg: "#8a4a14" },
  blue:   { bg: "#d6e4f7", fg: "#2f4f8a" },
} as const;

const CONTENT_STATUS_OPTIONS: { value: string; label: string; tone: keyof typeof TONE }[] = [
  { value: "TO_START", label: "To Start", tone: "blue" },
  { value: "WARMUP", label: "Warmup", tone: "amber" },
  { value: "POSTING", label: "Posting", tone: "green" },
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

/** Dropped Out and Terminated are the two "no longer active" content statuses. */
function isInactiveStatus(status: string): boolean {
  return status === "DROPPED_OUT" || status === "TERMINATED";
}

// The order each toggle's rows sort into automatically. Anything not listed
// (there's nothing else on either side today) falls after the named ranks
// rather than disappearing, so an unrecognized status is never hidden.
const ACTIVE_RANK: Record<string, number> = { POSTING: 0, WARMUP: 1, TO_START: 2, MIA: 3 };
const INACTIVE_RANK: Record<string, number> = { TERMINATED: 0, DROPPED_OUT: 1 };
function byStatusRank(rank: Record<string, number>) {
  return (a: CreatorItem, b: CreatorItem) =>
    (rank[a.contentStatus] ?? 99) - (rank[b.contentStatus] ?? 99);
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

  function addRow() {
    startAdd(async () => {
      const res = await createCreatorAction(campaignId);
      if (!res.ok) alert(res.message || "Couldn’t add that.");
      else router.refresh();
    });
  }

  // Dropped Out / Terminated fall out of the main "Active creators" view
  // entirely rather than just sinking toward the bottom of one long table —
  // the two toggles are that grouping, made explicit and switchable.
  // Sort is stable, so two creators sharing a status keep whatever order
  // they were already in relative to each other.
  const activeCreators = creators.filter((c) => !isInactiveStatus(c.contentStatus)).sort(byStatusRank(ACTIVE_RANK));
  const inactiveCreators = creators.filter((c) => isInactiveStatus(c.contentStatus)).sort(byStatusRank(INACTIVE_RANK));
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
          <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 1400 }}>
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
                <Th />
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => (
                <CreatorRow key={c.id} creator={c} />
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
        display: "inline-flex", alignItems: "center", gap: 8,
        fontFamily: "var(--font-sans)", fontSize: 12, fontWeight: 700,
        textTransform: "uppercase", letterSpacing: ".04em",
        padding: "8px 16px", borderRadius: 999, cursor: "pointer", whiteSpace: "nowrap",
        border: `1px solid ${active ? "transparent" : "var(--line)"}`,
        background: active ? t.bg : "var(--sheet)",
        color: active ? t.fg : "var(--soft)",
      }}
    >
      <Chevron size={12} color={active ? t.fg : "var(--soft)"} rotate={active ? 0 : -90} />
      {label}
      <span style={{ opacity: 0.75, fontWeight: 600 }}>{count}</span>
    </button>
  );
}

function Th({ children }: { children?: React.ReactNode }) {
  return <th style={{ textAlign: "left", padding: "0 16px 12px 0", fontWeight: 600, whiteSpace: "nowrap" }}>{children}</th>;
}
const td: React.CSSProperties = { padding: "14px 16px 14px 0", fontSize: 14, verticalAlign: "top" };

function CreatorRow({ creator }: { creator: CreatorItem }) {
  const router = useRouter();
  const [, startSave] = useTransition();
  const [deleting, setDeleting] = useState(false);
  const [pending, startDelete] = useTransition();

  function save(field: string, value: string) {
    startSave(async () => {
      const res = await updateCreatorFieldAction(creator.id, field, value);
      if (!res.ok) alert(res.message || "Couldn’t save that.");
      else router.refresh();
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

  return (
    <tr style={{ borderTop: "1px solid var(--line)" }}>
      <td style={{ ...td, color: "var(--faint)", whiteSpace: "nowrap" }}>{creator.updatedAtLabel}</td>
      <td style={{ ...td, minWidth: 180 }}>
        <TextCell value={creator.remarks} placeholder="—" multiline onSave={(v) => save("remarks", v)} />
      </td>
      <td style={{ ...td, minWidth: 160 }}>
        <TextCell value={creator.name} placeholder="Name" bold onSave={(v) => save("name", v)} />
      </td>
      <td style={{ ...td, minWidth: 200 }}>
        <HandleLinksCell value={creator.handleLinks} onSave={(v) => save("handleLinks", v)} />
      </td>
      <td style={{ ...td, minWidth: 130 }}>
        <SelectCell value={creator.contentStatus} options={CONTENT_STATUS_OPTIONS} onSave={(v) => save("contentStatus", v)} />
      </td>
      <td style={{ ...td, minWidth: 118 }}>
        <SelectCell value={creator.contract} options={CONTRACT_OPTIONS} onSave={(v) => save("contract", v)} />
      </td>
      <td style={{ ...td, minWidth: 118 }}>
        <SelectCell value={creator.trackerTool} options={TRACKER_OPTIONS} onSave={(v) => save("trackerTool", v)} />
      </td>
      <td style={{ ...td, minWidth: 110 }}>
        <SelectCell value={creator.autoDm} options={AUTODM_OPTIONS} onSave={(v) => save("autoDm", v)} />
      </td>
      <td style={{ ...td, minWidth: 160 }}>
        <TextCell value={creator.payoutStructure} placeholder="—" multiline onSave={(v) => save("payoutStructure", v)} />
      </td>
      <td style={{ ...td, minWidth: 160 }}>
        <TextCell value={creator.credentials} placeholder="—" multiline onSave={(v) => save("credentials", v)} />
      </td>
      <td style={{ ...td, paddingRight: 0, textAlign: "right" }}>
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
  value, placeholder, multiline = false, bold = false, onSave,
}: {
  value: string; placeholder: string; multiline?: boolean; bold?: boolean; onSave: (v: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLTextAreaElement & HTMLInputElement>(null);

  useEffect(() => { if (!editing) setDraft(value); }, [value, editing]);
  useEffect(() => { if (editing) ref.current?.focus(); }, [editing]);

  function commit() {
    setEditing(false);
    if (draft !== value) onSave(draft);
  }

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        style={{
          all: "unset", cursor: "text", fontSize: bold ? 14.5 : 13.5, fontWeight: bold ? 500 : 400,
          minWidth: 0, width: "100%", textAlign: "left",
          color: value ? "var(--ink)" : "var(--faint)", whiteSpace: multiline ? "pre-wrap" : "nowrap",
          overflow: "hidden", textOverflow: "ellipsis",
          display: multiline ? "-webkit-box" : "block",
          WebkitLineClamp: multiline ? 3 : undefined, WebkitBoxOrient: multiline ? "vertical" : undefined,
          lineHeight: 1.4,
        }}
        title="Click to edit"
      >
        {value || placeholder}
      </button>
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
        style={{ all: "unset", cursor: "text", fontSize: 13.5, color: "var(--faint)", width: "100%", textAlign: "left" }}
        title="Click to add links"
      >
        Add links…
      </button>
    );
  }

  return (
    // Clicking the stack (not a link itself) opens the editor — same
    // click-to-edit convention as every other cell, just without a visible
    // "Edit" label taking up its own line underneath.
    <span
      onClick={() => setEditing(true)}
      style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0, cursor: "text" }}
      title="Click to edit links"
    >
      {lines.map((l, i) => (
        <a
          key={i}
          href={ensureUrl(l)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          style={{ fontSize: 13, color: "var(--link, #4b3fd6)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
        >
          {l}
        </a>
      ))}
    </span>
  );
}

/**
 * A native <select>, colored as a pill matching its current value — the
 * browser's own dropdown behavior (keyboard, click-to-open, accessibility)
 * stays intact; only its paint job changes. The arrow is a separate element
 * laid over the real one, since a select's native arrow can't be recolored.
 */
function SelectCell({
  value, options, onSave,
}: {
  value: string; options: { value: string; label: string; tone: keyof typeof TONE }[]; onSave: (v: string) => void;
}) {
  const current = options.find((o) => o.value === value);
  const tone = TONE[current?.tone ?? "blue"];
  return (
    <span style={{ position: "relative", display: "inline-block", width: "100%" }}>
      <select
        value={value}
        onChange={(e) => onSave(e.target.value)}
        style={{
          appearance: "none", WebkitAppearance: "none", MozAppearance: "none",
          width: "100%", fontFamily: "var(--font-sans)", fontSize: 13.5, fontWeight: 600,
          color: tone.fg, background: tone.bg, border: "none", borderRadius: 999,
          padding: "7px 30px 7px 14px", outline: "none", cursor: "pointer",
        }}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} style={{ color: "#000", background: "#fff" }}>{o.label}</option>
        ))}
      </select>
      <span style={{ position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }}>
        <Chevron size={13} color={tone.fg} />
      </span>
    </span>
  );
}

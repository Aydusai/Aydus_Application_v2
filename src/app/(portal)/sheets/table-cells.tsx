"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Shared building blocks for the portal's fixed-width data tables (Creators,
 * Interviews, …) - one Th/td/TextCell/HandleLinksCell so every such table
 * reads and behaves identically instead of each screen growing its own
 * slightly-different copy.
 */

/** Left-aligned, small-caps header cell. */
export function Th({ children }: { children?: React.ReactNode }) {
  return (
    <th style={{ textAlign: "left", padding: "0 16px 12px 0", fontWeight: 600, whiteSpace: "nowrap" }}>
      {children}
    </th>
  );
}

// Every cell renders single-line - long text previews on hover instead of
// growing the row - so a row stays a fixed, thin height regardless of content.
export const td: React.CSSProperties = { padding: "7px 16px 7px 0", fontSize: 14, verticalAlign: "middle" };

export const cellInputStyle: React.CSSProperties = {
  width: "100%", fontFamily: "var(--font-sans)", fontSize: 13.5, color: "var(--ink)",
  background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 7,
  padding: "6px 8px", outline: "none", minWidth: 0, resize: "vertical",
};

/** Plain text until clicked, then a box; saves on blur, Escape cancels. */
export function TextCell({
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
            // text starts, not the text itself - an inline-block that shrinks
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
        {/* A fixed row height means a long entry can't just grow the cell -
            the full text shows on hover instead, via a portal so it isn't
            clipped by this table's own horizontal scrollbar. */}
        {multiline && hover && value && previewPos && typeof document !== "undefined" && createPortal(
          <div
            style={{
              position: "fixed", top: previewPos.top, left: previewPos.left, zIndex: 90,
              width: 260, maxWidth: "70vw", background: "var(--sheet)", color: "var(--ink)",
              border: "1px solid var(--line)", borderRadius: 10, padding: "10px 12px",
              fontSize: 13.5, lineHeight: 1.5, whiteSpace: "pre-wrap", wordBreak: "break-word",
              maxHeight: 220, overflowY: "auto", boxShadow: "0 14px 34px rgba(23,21,15,.14)", animation: "ui-pop-in .18s var(--ease-out)", transformOrigin: "top center",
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
export function ensureUrl(link: string): string {
  return /^https?:\/\//i.test(link) ? link : `https://${link}`;
}

/** A full profile URL reads as a short platform label instead - IG, TT, YT,
 *  FB - so a row with several links stays a one-line row rather than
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
 * IG / TikTok / YouTube - one link per line. Reads as short platform labels
 * side by side; clicking the row (not a link itself) opens the same box a
 * plain text cell would, pre-filled one line per link.
 */
export function HandleLinksCell({ value, onSave }: { value: string; onSave: (v: string) => void }) {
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
    // Every link itself stops the click from opening the editor (it should
    // navigate, not edit) - which used to leave nothing else to click, since
    // an inline-flex span shrinks to exactly its own content with no empty
    // area beside a short "IG" or "Link" label. A small pencil after the
    // links is a real, visible target instead of relying on stray cell space.
    <span style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 10, maxWidth: "100%" }}>
      {lines.map((l, i) => (
        <a
          key={i}
          href={ensureUrl(l)}
          target="_blank"
          rel="noopener noreferrer"
          title={l}
          style={{ fontSize: 13, fontWeight: 600, color: "var(--link, var(--kf-4B3FD6))", whiteSpace: "nowrap" }}
        >
          {detectPlatform(l)}
        </a>
      ))}
      <button
        type="button"
        onClick={() => setEditing(true)}
        title="Click to edit links"
        style={{ all: "unset", cursor: "pointer", color: "var(--faint)", fontSize: 12, lineHeight: 1, flexShrink: 0 }}
      >
        ✎
      </button>
    </span>
  );
}

"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveExternalNotesAction } from "@/app/actions";

export type ExternalMeta = { by: string | null; at: string };

// A freeform notes page per campaign: click to edit, blur to save. URLs render
// as clickable links; line breaks are preserved.
export function ExternalPanel({
  campaignId,
  notes,
  meta,
}: {
  campaignId: string;
  notes: string;
  meta: ExternalMeta | null;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(notes);
  const [pending, startT] = useTransition();
  const [justSaved, setJustSaved] = useState(false);

  function commit() {
    setEditing(false);
    if (text === notes) return; // nothing changed
    startT(async () => {
      const res = await saveExternalNotesAction(campaignId, text);
      if (!res.ok) { alert(res.message || "Couldn’t save your notes."); return; }
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 1800);
      router.refresh();
    });
  }

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 12, minHeight: 22 }}>
        <span className="faint" style={{ fontSize: 12.5 }}>
          {meta ? `Last edited by ${meta.by || "someone"} · ${when(meta.at)}` : "A blank page for notes, links, and anything else."}
        </span>
        <span className="faint" style={{ fontSize: 12 }}>
          {pending ? "Saving…" : justSaved ? "Saved ✓" : editing ? "Click outside to save" : ""}
        </span>
      </div>

      {editing ? (
        <textarea
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          placeholder="Write anything… paste document links, meeting notes, to-dos. Links become clickable when you click out."
          style={{
            width: "100%", minHeight: "60vh", resize: "vertical",
            fontFamily: "var(--font-serif, Georgia, serif)", fontSize: 16.5, lineHeight: 1.6, color: "var(--ink)",
            background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 12, padding: "20px 22px", outline: "none",
          }}
        />
      ) : (
        <div
          onClick={() => setEditing(true)}
          style={{
            minHeight: "60vh", cursor: "text",
            background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 12, padding: "20px 22px",
            fontFamily: "var(--font-serif, Georgia, serif)", fontSize: 16.5, lineHeight: 1.6,
            whiteSpace: "pre-wrap", wordBreak: "break-word",
          }}
        >
          {text.trim() ? renderNotes(text) : (
            <span className="faint" style={{ fontStyle: "italic" }}>Click to write notes, paste document links, anything…</span>
          )}
        </div>
      )}
    </div>
  );
}

// Split text into plain runs + clickable links (no HTML injection).
function renderNotes(text: string): React.ReactNode[] {
  return text.split(/(https?:\/\/[^\s]+)/g).map((part, i) => {
    if (/^https?:\/\//.test(part)) {
      return (
        <a key={i} href={part} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent, #4b3fd6)", wordBreak: "break-all" }}>
          {part}
        </a>
      );
    }
    return <span key={i}>{part}</span>;
  });
}

function when(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

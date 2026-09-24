"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveExternalNotesAction } from "@/app/actions";
import { DocEditor } from "../knowledge/editor";

export type ExternalMeta = { by: string | null; at: string };

// A freeform notes page per campaign, the same rich editor the Knowledge base
// uses (headings, bold/italic, lists, links…) rather than a plain textarea.
// Saved on blur, same as before — there's no separate Save button.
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
  // Both start from the same converted value — comparing against the raw,
  // pre-conversion `notes` here would make legacy plain text look "changed"
  // before anyone touched it, so just opening and clicking away could save
  // a "last edited by" that was really nobody editing anything.
  const [content, setContent] = useState(() => toEditorContent(notes));
  const [saved, setSaved] = useState(content);
  const [pending, startT] = useTransition();
  const [justSaved, setJustSaved] = useState(false);

  function commit() {
    if (content === saved) return; // nothing changed
    startT(async () => {
      const res = await saveExternalNotesAction(campaignId, content);
      if (!res.ok) { alert(res.message || "Couldn’t save your notes."); return; }
      setSaved(content);
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 1800);
      router.refresh();
    });
  }

  return (
    <div>
      {/* Fires only when focus leaves the whole editor + toolbar, not on every
          click of a toolbar button (each of which is itself a child here). */}
      <div onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) commit(); }}>
        <DocEditor content={content} editable onChange={(json) => setContent(json)} />
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginTop: 14 }}>
        <span className="faint" style={{ fontSize: 12.5 }}>
          {meta ? `Last edited by ${meta.by || "someone"} · ${when(meta.at)}` : "A blank page for notes, links, and anything else."}
        </span>
        <span className="faint" style={{ fontSize: 12 }}>
          {pending ? "Saving…" : justSaved ? "Saved ✓" : ""}
        </span>
      </div>
    </div>
  );
}

/**
 * Notes saved before this editor existed are plain text, not the rich
 * editor's JSON — loading one in as-is would collapse every line break into
 * one paragraph and drop the auto-linked URLs. Converted once, on load: one
 * paragraph per line, any bare URL kept as a real link.
 */
function toEditorContent(raw: string): string {
  if (!raw.trim()) return "";
  try {
    JSON.parse(raw);
    return raw; // already the rich editor's own document
  } catch {
    // legacy plain text — fall through and convert it below
  }

  const urlRe = /(https?:\/\/[^\s]+)/g;
  const doc = {
    type: "doc",
    content: raw.split("\n").map((line) => {
      if (!line) return { type: "paragraph" };
      const nodes: { type: "text"; text: string; marks?: { type: string; attrs: { href: string } }[] }[] = [];
      let last = 0;
      for (const m of line.matchAll(urlRe)) {
        const idx = m.index ?? 0;
        if (idx > last) nodes.push({ type: "text", text: line.slice(last, idx) });
        nodes.push({ type: "text", text: m[0], marks: [{ type: "link", attrs: { href: m[0] } }] });
        last = idx + m[0].length;
      }
      if (last < line.length) nodes.push({ type: "text", text: line.slice(last) });
      return { type: "paragraph", content: nodes };
    }),
  };
  return JSON.stringify(doc);
}

function when(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

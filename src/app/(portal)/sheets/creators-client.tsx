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

const CONTENT_STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: "TO_START", label: "To Start" },
  { value: "WARMUP", label: "Warmup" },
  { value: "POSTING", label: "Posting" },
  { value: "MIA", label: "MIA" },
  { value: "DROPPED_OUT", label: "Dropped Out" },
  { value: "TERMINATED", label: "Terminated" },
];
const CONTRACT_OPTIONS: { value: string; label: string }[] = [
  { value: "TO_SEND", label: "To Send" },
  { value: "SIGNED", label: "Signed" },
  { value: "NOT_SIGNED", label: "Not Signed" },
];
const TRACKER_OPTIONS: { value: string; label: string }[] = [
  { value: "ADDED", label: "Added" },
  { value: "NOT_ADDED", label: "Not Added" },
];
const AUTODM_OPTIONS: { value: string; label: string }[] = [
  { value: "ENABLED", label: "Enabled" },
  { value: "NOT_ENABLED", label: "Not enabled" },
];

// column key -> default pixel width, in table order.
const COLUMNS: { key: keyof CreatorItem | "menu"; label: string; width: number }[] = [
  { key: "updatedAtLabel", label: "Last updated", width: 126 },
  { key: "remarks", label: "Remarks", width: 200 },
  { key: "name", label: "Name", width: 170 },
  { key: "handleLinks", label: "Handle links", width: 220 },
  { key: "contentStatus", label: "Content Status", width: 132 },
  { key: "contract", label: "Contract", width: 118 },
  { key: "trackerTool", label: "Tracker tool", width: 120 },
  { key: "autoDm", label: "AutoDM", width: 118 },
  { key: "payoutStructure", label: "Payout structure", width: 180 },
  { key: "credentials", label: "Credentials", width: 180 },
  { key: "menu", label: "", width: 30 },
];
const WIDTHS_KEY = "aydus.creators.columns";
const MIN_WIDTH = 70;
const GAP = 10;

function useColumnWidths() {
  const defaults = COLUMNS.map((c) => c.width);
  const [widths, setWidths] = useState<number[]>(defaults);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(WIDTHS_KEY) || "null");
      if (Array.isArray(saved) && saved.length === defaults.length && saved.every((n) => typeof n === "number")) {
        setWidths(saved);
      }
    } catch { /* private browsing, or nothing saved yet */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function startResize(index: number, startX: number) {
    const startWidth = widths[index];
    const move = (e: MouseEvent) => {
      const next = [...widths];
      next[index] = Math.max(MIN_WIDTH, Math.round(startWidth + (e.clientX - startX)));
      setWidths(next);
    };
    const up = () => {
      document.removeEventListener("mousemove", move);
      document.removeEventListener("mouseup", up);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      setWidths((w) => {
        try { localStorage.setItem(WIDTHS_KEY, JSON.stringify(w)); } catch { /* private browsing */ }
        return w;
      });
    };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    document.addEventListener("mousemove", move);
    document.addEventListener("mouseup", up);
  }

  return {
    widths,
    template: widths.map((w) => `${w}px`).join(" "),
    total: widths.reduce((a, b) => a + b, 0) + GAP * (widths.length - 1),
    startResize,
  };
}

const cellInputStyle: React.CSSProperties = {
  width: "100%", fontFamily: "var(--font-sans)", fontSize: 13, color: "var(--ink)",
  background: "var(--sheet)", border: "1px solid var(--ink)", borderRadius: 6,
  padding: "5px 7px", outline: "none", minWidth: 0, resize: "vertical",
};

/**
 * The Creators tab on a space — every cell edits in place. Text reads as
 * plain text and becomes a box the moment it's clicked, the same convention
 * the Goals and Tasks tables already use; the four dropdown columns are
 * always a live control since there's nothing plainer than a select to click
 * into. "Last updated" is the one cell nobody can touch directly — it's
 * Prisma's own @updatedAt, so it moves the instant any other cell here is
 * edited, with no extra code required to keep it honest.
 */
export function CreatorsPanel({ campaignId, creators }: { campaignId: string; creators: CreatorItem[] }) {
  const router = useRouter();
  const [adding, startAdd] = useTransition();
  const { widths, template, startResize } = useColumnWidths();

  function addRow() {
    startAdd(async () => {
      const res = await createCreatorAction(campaignId);
      if (!res.ok) alert(res.message || "Couldn’t add that.");
      else router.refresh();
    });
  }

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 10 }}>
        <button type="button" className="btn" style={{ padding: "10px 20px", fontSize: 13 }} onClick={addRow} disabled={adding}>
          {adding ? "Adding…" : "+ Add creator"}
        </button>
      </div>

      {creators.length === 0 ? (
        <div className="card" style={{ padding: "34px 24px", textAlign: "center" }}>
          <p className="serif muted" style={{ fontSize: 18, margin: "0 0 4px" }}>No creators yet.</p>
          <p className="faint" style={{ fontSize: 14, margin: 0 }}>
            Add the first one with <strong>+ Add creator</strong>.
          </p>
        </div>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <div style={{ minWidth: widths.reduce((a, b) => a + b, 0) + GAP * (widths.length - 1) }}>
            <div
              className="data-head"
              style={{ display: "grid", gridTemplateColumns: template, gap: GAP, alignItems: "center" }}
            >
              {COLUMNS.map((c, i) => (
                <span key={c.key} style={{ position: "relative", minWidth: 0, fontSize: 11, textTransform: "uppercase", letterSpacing: ".06em", color: "var(--soft)", fontWeight: 700 }}>
                  <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.label}</span>
                  {i < COLUMNS.length - 1 && (
                    <span
                      onMouseDown={(e) => startResize(i, e.clientX)}
                      title="Drag to resize"
                      style={{ position: "absolute", top: -8, bottom: -8, right: -9, width: 12, cursor: "col-resize", userSelect: "none" }}
                    />
                  )}
                </span>
              ))}
            </div>

            {creators.map((c, i) => (
              <CreatorRow key={c.id} creator={c} template={template} last={i === creators.length - 1} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function CreatorRow({ creator, template, last }: { creator: CreatorItem; template: string; last: boolean }) {
  const router = useRouter();
  const [, startSave] = useTransition();
  const [deleting, setDeleting] = useState(false);
  const [menu, setMenu] = useState(false);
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
    <div
      className="data-row"
      style={{
        display: "grid", gridTemplateColumns: template, gap: GAP, alignItems: "start",
        padding: "10px 0", borderBottom: last ? "none" : "1px solid var(--line)",
      }}
    >
      <span style={{ fontSize: 12.5, color: "var(--faint)", paddingTop: 6, minWidth: 0 }}>{creator.updatedAtLabel}</span>
      <TextCell value={creator.remarks} placeholder="Notes…" multiline onSave={(v) => save("remarks", v)} />
      <TextCell value={creator.name} placeholder="Name" onSave={(v) => save("name", v)} />
      <HandleLinksCell value={creator.handleLinks} onSave={(v) => save("handleLinks", v)} />
      <SelectCell value={creator.contentStatus} options={CONTENT_STATUS_OPTIONS} onSave={(v) => save("contentStatus", v)} />
      <SelectCell value={creator.contract} options={CONTRACT_OPTIONS} onSave={(v) => save("contract", v)} />
      <SelectCell value={creator.trackerTool} options={TRACKER_OPTIONS} onSave={(v) => save("trackerTool", v)} />
      <SelectCell value={creator.autoDm} options={AUTODM_OPTIONS} onSave={(v) => save("autoDm", v)} />
      <TextCell value={creator.payoutStructure} placeholder="—" multiline onSave={(v) => save("payoutStructure", v)} />
      <TextCell value={creator.credentials} placeholder="—" multiline onSave={(v) => save("credentials", v)} />

      <span style={{ position: "relative", paddingTop: 4 }}>
        <button
          type="button"
          onClick={() => setMenu((m) => !m)}
          title="Creator options"
          style={{ background: "none", border: 0, cursor: "pointer", color: "var(--faint)", fontSize: 15, padding: 0, lineHeight: 1 }}
        >
          ⋯
        </button>
        {menu && (
          <>
            <span onClick={() => setMenu(false)} style={{ position: "fixed", inset: 0, zIndex: 39 }} />
            <span
              style={{
                position: "absolute", top: "100%", right: 0, marginTop: 6, minWidth: 150, zIndex: 40,
                background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 10,
                boxShadow: "0 12px 30px rgba(23,21,15,.14)", overflow: "hidden", display: "block",
              }}
            >
              <button
                type="button"
                onClick={() => { setMenu(false); setDeleting(true); }}
                style={{ display: "block", width: "100%", textAlign: "left", background: "none", border: 0, cursor: "pointer", padding: "10px 14px", fontFamily: "var(--font-sans)", fontSize: 13.5, color: "var(--err)" }}
              >
                Delete creator
              </button>
            </span>
          </>
        )}
      </span>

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
    </div>
  );
}

/** Plain text until clicked, then a box; saves on blur, Escape cancels. */
function TextCell({
  value, placeholder, multiline = false, onSave,
}: {
  value: string; placeholder: string; multiline?: boolean; onSave: (v: string) => void;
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
          all: "unset", cursor: "text", fontSize: 13, minWidth: 0, width: "100%", textAlign: "left",
          color: value ? "var(--ink)" : "var(--faint)", whiteSpace: multiline ? "pre-wrap" : "nowrap",
          overflow: "hidden", textOverflow: "ellipsis", display: multiline ? "-webkit-box" : "block",
          WebkitLineClamp: multiline ? 3 : undefined, WebkitBoxOrient: multiline ? "vertical" : undefined,
          paddingTop: 6, lineHeight: 1.4,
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
 * links; clicking anywhere but a link opens the same box a plain text cell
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
        style={{ all: "unset", cursor: "text", fontSize: 13, color: "var(--faint)", paddingTop: 6, width: "100%", textAlign: "left" }}
        title="Click to add links"
      >
        Add links…
      </button>
    );
  }

  return (
    <span style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0, paddingTop: 6 }}>
      {lines.map((l, i) => (
        <a
          key={i}
          href={ensureUrl(l)}
          target="_blank"
          rel="noopener noreferrer"
          style={{ fontSize: 12.5, color: "var(--link, #4b3fd6)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
          onClick={(e) => e.stopPropagation()}
        >
          {l}
        </a>
      ))}
      <button
        type="button"
        onClick={() => setEditing(true)}
        style={{ all: "unset", cursor: "text", fontSize: 11, color: "var(--faint)", marginTop: 1 }}
        title="Click to edit links"
      >
        Edit
      </button>
    </span>
  );
}

function SelectCell({
  value, options, onSave,
}: {
  value: string; options: { value: string; label: string }[]; onSave: (v: string) => void;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onSave(e.target.value)}
      style={{ ...cellInputStyle, cursor: "pointer", marginTop: 3 }}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  );
}

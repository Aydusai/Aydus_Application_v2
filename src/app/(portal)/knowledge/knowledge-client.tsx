"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createDocAction, updateDocAction, deleteDocAction, setDocAccessAction } from "@/app/actions";
import { DocEditor } from "./editor";
import { ConfirmDialog } from "../confirm";

export type Person = { id: string; label: string };
export type DocMemberRow = { userId: string; role: "VIEW" | "EDIT" };
export type OrgAccess = "NONE" | "VIEW" | "EDIT";

export function NewDocButton() {
  const router = useRouter();
  const [pending, startT] = useTransition();

  function create() {
    startT(async () => {
      const res = await createDocAction({ title: "Untitled document", content: "", excerpt: "" });
      if (!res.ok) { alert(res.message); return; }
      router.push(`/knowledge/${res.id}`);
    });
  }

  return (
    <button type="button" className="btn" onClick={create} disabled={pending}>
      {pending ? "Creating…" : "+ New document"}
    </button>
  );
}

/**
 * One document. The same component serves readers and writers - a reader gets
 * the identical rendering with the toolbar and the title field removed, so the
 * two can't drift into looking like different documents.
 *
 * Saving is explicit rather than on every keystroke: an autosave racing a slow
 * database would be a good way to lose a paragraph.
 */
export function DocView({
  id,
  initialTitle,
  initialContent,
  canEdit,
  canManage,
  people,
  members,
  orgAccess,
}: {
  id: string;
  initialTitle: string;
  initialContent: string;
  canEdit: boolean;
  canManage: boolean;
  people: Person[];
  members: DocMemberRow[];
  orgAccess: OrgAccess;
}) {
  const router = useRouter();
  const [title, setTitle] = useState(initialTitle);
  const [content, setContent] = useState(initialContent);
  const [text, setText] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState("");
  const [pending, startT] = useTransition();
  const [sharing, setSharing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // Opening a document you can edit used to drop you straight into edit
  // mode - the title as an input, the full toolbar, a Save button, every
  // time, even just to read it. Now it opens exactly like a viewer's copy,
  // and editing is a deliberate step behind its own button.
  const [editing, setEditing] = useState(false);

  function save() {
    setErr("");
    startT(async () => {
      const res = await updateDocAction(id, { title, content, excerpt: text.slice(0, 400) });
      if (!res.ok) { setErr(res.message || "Couldn’t save."); return; }
      setDirty(false);
      setSaved(true);
      router.refresh();
    });
  }

  function remove() {
    startT(async () => {
      const res = await deleteDocAction(id);
      if (!res.ok) { setErr(res.message || "Couldn’t delete."); setConfirming(false); return; }
      router.push("/knowledge");
    });
  }

  return (
    <div className="studio-page" style={{ maxWidth: 980, margin: "0 auto" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 14, flexWrap: "wrap", marginBottom: 14 }}>
        <Link href="/knowledge" style={{ display: "inline-flex", alignItems: "center", gap: 8, minHeight: 40, padding: "0 16px 0 12px", borderRadius: 999, background: "var(--kb-FFFFFF)", textDecoration: "none", color: "var(--ink)", fontSize: 14, fontWeight: 600 }}>
          <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
          Knowledge Base
        </Link>

        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          {editing && (
            <span className="faint" style={{ fontSize: 13.5 }}>
              {pending ? "Saving…" : dirty ? "Unsaved changes" : saved ? "Saved" : ""}
            </span>
          )}
          {canManage && (
            <button type="button" className="btn btn-ghost" onClick={() => setSharing(true)}>
              Share
            </button>
          )}
          {editing ? (
            <>
              <button type="button" className="btn" onClick={save} disabled={pending || !dirty}>
                Save
              </button>
              <button
                type="button"
                onClick={() => setEditing(false)}
                style={{ minHeight: 42, padding: "0 16px", background: "none", border: "none", cursor: "pointer", fontFamily: "var(--font-sans)", fontSize: 14, fontWeight: 600, color: "var(--soft)" }}
              >
                Done
              </button>
            </>
          ) : (
            canEdit && (
              <button type="button" className="btn btn-ghost" onClick={() => setEditing(true)}>
                Edit
              </button>
            )
          )}
          {canManage && (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              style={{ minHeight: 42, padding: "0 16px", border: 0, borderRadius: 999, background: "var(--err-bg)", cursor: "pointer", fontFamily: "var(--font-sans)", fontSize: 14, fontWeight: 600, color: "var(--err)" }}
            >
              Delete
            </button>
          )}
        </div>
      </div>

      {err && (
        <div className="badge-err" style={{ display: "block", padding: "10px 13px", borderRadius: 9, fontSize: 13.5, marginBottom: 16, textTransform: "none", letterSpacing: 0, fontWeight: 400 }}>
          {err}
        </div>
      )}

      <article className="studio-card" style={{ padding: "clamp(22px, 4vw, 44px) clamp(18px, 5vw, 56px)", minHeight: 420 }}>
      {editing ? (
        <input
          value={title}
          onChange={(e) => { setTitle(e.target.value); setDirty(true); setSaved(false); }}
          placeholder="Untitled document"
          style={{
            width: "100%", fontFamily: "var(--font-studio-display)", fontSize: "clamp(28px,4.5vw,40px)",
            fontWeight: 800, letterSpacing: "-.01em", color: "var(--ink)",
            background: "transparent", border: 0, outline: "none", padding: 0, marginBottom: 16,
          }}
        />
      ) : (
        <h1 style={{ fontSize: "clamp(28px,4.5vw,40px)", fontWeight: 800, letterSpacing: "-0.02em", margin: "0 0 16px" }}>{title}</h1>
      )}

      <DocEditor
        content={initialContent}
        editable={editing}
        onChange={(json, plain) => { setContent(json); setText(plain); setDirty(true); setSaved(false); }}
      />
      </article>

      {sharing && (
        <ShareModal id={id} people={people} members={members} orgAccess={orgAccess} onClose={() => setSharing(false)} />
      )}

      {confirming && (
        <ConfirmDialog
          title="Delete this document?"
          body={<>“{title}” and everything in it will be removed. This can’t be undone.</>}
          confirmLabel="Delete document"
          pending={pending}
          onCancel={() => setConfirming(false)}
          onConfirm={remove}
        />
      )}
    </div>
  );
}

/** Who can read it, and who can change it. */
function ShareModal({
  id,
  people,
  members,
  orgAccess,
  onClose,
}: {
  id: string;
  people: Person[];
  members: DocMemberRow[];
  orgAccess: OrgAccess;
  onClose: () => void;
}) {
  const router = useRouter();
  const [org, setOrg] = useState<OrgAccess>(orgAccess);
  const [rows, setRows] = useState<Record<string, OrgAccess>>(() => {
    const next: Record<string, OrgAccess> = {};
    for (const p of people) next[p.id] = "NONE";
    for (const m of members) next[m.userId] = m.role;
    return next;
  });
  const [query, setQuery] = useState("");
  const [err, setErr] = useState("");
  const [pending, startT] = useTransition();

  const q = query.trim().toLowerCase();
  const shown = q ? people.filter((p) => p.label.toLowerCase().includes(q)) : people;

  function save() {
    setErr("");
    startT(async () => {
      const picked = Object.entries(rows)
        .filter(([, role]) => role !== "NONE")
        .map(([userId, role]) => ({ userId, role }));
      const res = await setDocAccessAction(id, { orgAccess: org, members: picked });
      if (!res.ok) { setErr(res.message || "Couldn’t save."); return; }
      onClose();
      router.refresh();
    });
  }

  return (
    <div onClick={onClose} style={overlay}>
      <div onClick={(e) => e.stopPropagation()} style={modal}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <h3 style={{ fontSize: 22, margin: 0 }}>Share document</h3>
          <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", fontSize: 15, color: "var(--soft)" }} aria-label="Close">✕</button>
        </div>

        {err && (
          <div className="badge-err" style={{ display: "block", padding: "9px 12px", borderRadius: 8, fontSize: 13, marginBottom: 14, textTransform: "none", letterSpacing: 0, fontWeight: 400 }}>
            {err}
          </div>
        )}

        <SectionTitle>Anyone in Aydus</SectionTitle>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "12px 12px 12px 16px", borderRadius: 16, background: "var(--studio-ground)" }}>
          <span className="muted" style={{ fontSize: 14.5 }}>
            {org === "NONE"
              ? "Only the people named below."
              : org === "VIEW"
                ? "Everyone on the team can read this."
                : "Everyone on the team can read and change this."}
          </span>
          <AccessSelect value={org} onChange={setOrg} />
        </div>

        <SectionTitle style={{ marginTop: 22 }}>Custom access</SectionTitle>
        <p className="faint" style={{ fontSize: 12.5, margin: "0 0 12px", lineHeight: 1.5 }}>
          Give named people more than everyone else gets. Naming someone only ever adds
          to what they already have.
        </p>

        <input autoComplete="off" autoCorrect="off" spellCheck={false} data-1p-ignore data-lpignore="true"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search names…"
          className="studio-input"
          style={{ marginBottom: 10 }}
        />

        <div style={{ maxHeight: 260, overflowY: "auto", display: "flex", flexDirection: "column", gap: 2 }}>
          {people.length === 0 && (
            <div className="faint" style={{ fontSize: 13, padding: "10px 2px" }}>Nobody else to share with yet.</div>
          )}
          {people.length > 0 && shown.length === 0 && (
            <div className="faint" style={{ fontSize: 13, padding: "10px 2px" }}>No one matches “{query}”.</div>
          )}
          {shown.map((p) => (
            <div key={p.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "6px 2px", borderBottom: "1px solid var(--line)" }}>
              <span style={{ fontSize: 14, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.label}</span>
              <AccessSelect value={rows[p.id] ?? "NONE"} onChange={(v) => setRows((r) => ({ ...r, [p.id]: v }))} quiet />
            </div>
          ))}
        </div>

        <p className="faint" style={{ fontSize: 12, margin: "14px 0 0", lineHeight: 1.5 }}>
          Editors can change the words. Only you can delete it or change who sees it.
        </p>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 20 }}>
          <button className="btn btn-ghost" onClick={onClose} disabled={pending}>Cancel</button>
          <button className="btn" onClick={save} disabled={pending}>{pending ? "Saving…" : "Save"}</button>
        </div>
      </div>
    </div>
  );
}

function SectionTitle({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div
      className="faint"
      style={{ fontSize: 11, letterSpacing: ".16em", textTransform: "uppercase", fontWeight: 700, marginBottom: 10, ...style }}
    >
      {children}
    </div>
  );
}

function AccessSelect({ value, onChange, quiet = false }: { value: OrgAccess; onChange: (v: OrgAccess) => void; quiet?: boolean }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as OrgAccess)}
      style={{
        fontFamily: "var(--font-studio)", fontSize: 13.5, fontWeight: 600, color: "var(--studio-ink)", background: quiet ? "var(--studio-ground)" : "#fff",
        border: 0, borderRadius: 999, padding: "8px 12px", outline: "none", flexShrink: 0, cursor: "pointer",
      }}
    >
      <option value="NONE">No access</option>
      <option value="VIEW">Can view</option>
      <option value="EDIT">Can edit</option>
    </select>
  );
}

const overlay: React.CSSProperties = {
  position: "fixed", inset: 0, background: "var(--kb-14161F-a04)", animation: "ui-scrim-in .2s ease", zIndex: 70,
  display: "flex", alignItems: "center", justifyContent: "center", padding: 24,
};
const modal: React.CSSProperties = {
  animation: "ui-sheet-in .3s var(--ease-out)",
  background: "var(--kb-FFFFFF)", borderRadius: 22, boxSizing: "border-box",
  padding: "24px 24px", width: "100%", maxWidth: 480, maxHeight: "88vh", overflowY: "auto",
};

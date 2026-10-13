"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createTicketAction, setTicketStatusAction, deleteTicketAction, addTicketCommentAction } from "@/app/actions";
import { DatePicker } from "../timeoff/timeoff-client";

export type TicketStatus = "UNRESOLVED" | "RESOLVED";

export type TicketItem = {
  id: string;
  title: string;
  description: string | null;
  deadline: string | null; // pre-formatted, e.g. "1 Nov 2025"
  status: TicketStatus;
  /** What was done, once it's closed. */
  resolution: string | null;
  raisedBy: string;
  raisedOn: string;
  /** Raiser or assignee: may resolve / reopen. */
  canChange: boolean;
  /** Only the raiser may delete. */
  canDelete: boolean;
  comments: { id: string; author: string; body: string; when: string }[];
};


export function RaiseTicketButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
        Open ticket
      </button>
      {open && <TicketModal onClose={() => setOpen(false)} />}
    </>
  );
}

function TicketModal({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [deadline, setDeadline] = useState("");
  const [err, setErr] = useState("");
  const [pending, startT] = useTransition();

  function submit() {
    setErr("");
    startT(async () => {
      const res = await createTicketAction({ title, description, deadline, assigneeIds: [] });
      if (!res.ok) { setErr(res.message || "Couldn’t raise the ticket."); return; }
      onClose();
      router.refresh();
    });
  }

  return (
    <div onClick={onClose} style={overlay}>
      <div onClick={(e) => e.stopPropagation()} style={modal}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <h3 style={{ fontSize: 19, margin: 0 }}>Open ticket</h3>
          <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", fontSize: 15, color: "var(--soft)" }} aria-label="Close">✕</button>
        </div>

        {err && (
          <div className="badge-err" style={{ display: "block", padding: "9px 12px", borderRadius: 8, fontSize: 13, marginBottom: 14, textTransform: "none", letterSpacing: 0, fontWeight: 400 }}>
            {err}
          </div>
        )}

        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <Labeled label="Name">
            <input style={fInp} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What needs attention?" autoFocus />
          </Labeled>
          <Labeled label="Description (optional)">
            <textarea
              style={{ ...fInp, minHeight: 76, resize: "vertical", lineHeight: 1.5 }}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Any detail that helps"
            />
          </Labeled>
          <Labeled label="Deadline (optional)">
            <DatePicker value={deadline} onChange={setDeadline} />
          </Labeled>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 22 }}>
          <button className="btn btn-ghost" onClick={onClose} disabled={pending}>Cancel</button>
          <button className="btn" onClick={submit} disabled={pending}>{pending ? "Opening…" : "Open ticket"}</button>
        </div>
      </div>
    </div>
  );
}

/** Resolve/reopen inline - a ticket nobody can close isn't much use. */
export function TicketRow({ ticket, highlighted = false }: { ticket: TicketItem; highlighted?: boolean }) {
  const router = useRouter();
  // Opened from the dashboard's Action items: scroll to it and flash it.
  const rowRef = useRef<HTMLDivElement>(null);
  const [flash, setFlash] = useState(highlighted);
  useEffect(() => {
    if (!highlighted) return;
    window.history.replaceState(null, "", window.location.pathname);
    rowRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    setFlash(true);
    const t = setTimeout(() => setFlash(false), 2600);
    return () => clearTimeout(t);
  }, [highlighted]);
  const [pending, startT] = useTransition();
  const resolved = ticket.status === "RESOLVED";

  // Closing asks what was done first; reopening is immediate.
  const [closing, setClosing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);

  function reopen() {
    startT(async () => {
      const res = await setTicketStatusAction(ticket.id, "UNRESOLVED");
      if (!res.ok) alert(res.message || "Couldn’t update the ticket.");
      else router.refresh();
    });
  }

  function close(resolution: string) {
    startT(async () => {
      const res = await setTicketStatusAction(ticket.id, "RESOLVED", resolution);
      if (!res.ok) { alert(res.message || "Couldn’t update the ticket."); return; }
      setClosing(false);
      router.refresh();
    });
  }

  function remove() {
    if (!confirm(`Delete “${ticket.title}”? This can’t be undone.`)) return;
    startT(async () => {
      const res = await deleteTicketAction(ticket.id);
      if (!res.ok) alert(res.message || "Couldn’t delete the ticket.");
      else router.refresh();
    });
  }

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  return (
    <div
      ref={rowRef}
      onClick={() => setExpanded((v) => !v)}
      style={{
        transition: "background 1.2s ease",
        background: flash ? "#fff1c2" : "var(--panel)", border: 0, borderRadius: 16,
        padding: "14px 16px", cursor: "pointer", opacity: resolved ? 0.85 : 1,
        boxShadow: "none",
      }}
    >
      {/* Top: name + description | Resolve + ⋯ */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 14 }}>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 15.5, fontWeight: 700, textDecoration: resolved ? "line-through" : "none", wordBreak: "break-word" }}>
            {ticket.title}
          </div>
          {ticket.description && (
            <div className="muted" style={{ fontSize: 14, marginTop: 4, whiteSpace: "pre-wrap", wordBreak: "break-word", lineHeight: 1.5 }}>{ticket.description}</div>
          )}
        </div>
        <div onClick={stop} style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
          {ticket.canChange && (
            <button
              className="btn btn-ghost"
              style={{ minHeight: 32, padding: "0 14px", fontSize: 13 }}
              onClick={() => (resolved ? reopen() : setClosing(true))}
              disabled={pending}
            >
              {resolved ? "Reopen" : "Resolve"}
            </button>
          )}
          {ticket.canDelete && (
            <div style={{ position: "relative" }}>
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                disabled={pending}
                title="More"
                aria-label="More options"
                style={{ background: "none", border: "none", cursor: "pointer", color: "var(--soft)", fontSize: 18, lineHeight: 1, padding: "4px 6px" }}
              >
                ⋯
              </button>
              {menuOpen && (
                <>
                  <div onClick={() => setMenuOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 40 }} />
                  <div style={{ position: "absolute", top: "100%", right: 0, marginTop: 4, zIndex: 41, minWidth: 140, background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 10, boxShadow: "0 12px 30px rgba(23,21,15,.14)", animation: "ui-pop-in .18s var(--ease-out)", transformOrigin: "top center", overflow: "hidden" }}>
                    <button
                      type="button"
                      onClick={() => { setMenuOpen(false); remove(); }}
                      style={{ display: "block", width: "100%", textAlign: "left", background: "none", border: "none", cursor: "pointer", padding: "10px 14px", fontFamily: "var(--font-sans)", fontSize: 13.5, color: "var(--err)" }}
                    >
                      Delete ticket
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {resolved && ticket.resolution && (
        <div style={{ fontSize: 14, marginTop: 10, padding: "10px 12px", background: "#fff", borderRadius: 12 }}>
          <span style={{ fontSize: 11.5, letterSpacing: ".08em", textTransform: "uppercase", fontWeight: 700, display: "block", marginBottom: 3, color: "var(--studio-mint-ink)" }}>
            Resolution
          </span>
          <span className="serif" style={{ whiteSpace: "pre-wrap" }}>{ticket.resolution}</span>
        </div>
      )}

      {/* Bottom: raised by | deadline */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 14, marginTop: 10, paddingTop: 10, borderTop: "1px solid #E3E6EE", flexWrap: "wrap" }}>
        <div className="faint" style={{ fontSize: 12.5 }}>
          Raised by {ticket.raisedBy} · {ticket.raisedOn}
          {ticket.comments.length > 0 && <span> · {ticket.comments.length} comment{ticket.comments.length === 1 ? "" : "s"}</span>}
        </div>
        {ticket.deadline && (
          <span style={{ display: "inline-flex", alignItems: "center", height: 24, padding: "0 10px", borderRadius: 999, background: "#fff", fontSize: 12.5, fontWeight: 600, color: "var(--soft)" }}>
            Due&nbsp;<span style={{ color: "var(--ink)", fontWeight: 700 }}>{ticket.deadline}</span>
          </span>
        )}
      </div>

      {expanded && (
        <div onClick={(e) => { e.stopPropagation(); setExpanded(false); }} style={overlay}>
          <div onClick={(e) => e.stopPropagation()} style={{ ...modal, cursor: "default" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 6 }}>
              <h3 className="serif" style={{ fontSize: 20, margin: 0, wordBreak: "break-word" }}>{ticket.title}</h3>
              <button onClick={() => setExpanded(false)} style={{ background: "none", border: "none", cursor: "pointer", fontSize: 15, color: "var(--soft)" }} aria-label="Close">✕</button>
            </div>
            {ticket.description && (
              <div className="muted serif" style={{ fontSize: 15, whiteSpace: "pre-wrap", wordBreak: "break-word", marginBottom: 8 }}>{ticket.description}</div>
            )}
            <div className="faint" style={{ fontSize: 12.5 }}>
              Raised by {ticket.raisedBy} · {ticket.raisedOn}{ticket.deadline ? ` · Due ${ticket.deadline}` : ""}{resolved ? " · Resolved" : ""}
            </div>
            {resolved && ticket.resolution && (
              <div style={{ fontSize: 14, marginTop: 10, padding: "9px 12px", background: "var(--panel)", borderRadius: 8 }}>
                <span className="faint" style={{ fontSize: 10.5, letterSpacing: ".14em", textTransform: "uppercase", fontWeight: 700, display: "block", marginBottom: 3 }}>Resolution</span>
                <span className="serif" style={{ whiteSpace: "pre-wrap" }}>{ticket.resolution}</span>
              </div>
            )}
            <TicketComments ticketId={ticket.id} comments={ticket.comments} canComment={ticket.canChange} />
          </div>
        </div>
      )}

      {closing && <ResolveModal title={ticket.title} pending={pending} onCancel={() => setClosing(false)} onConfirm={close} />}
    </div>
  );
}

function TicketComments({
  ticketId, comments, canComment,
}: {
  ticketId: string;
  comments: TicketItem["comments"];
  canComment: boolean;
}) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [pending, startT] = useTransition();

  function post() {
    if (!text.trim()) return;
    setErr("");
    startT(async () => {
      const res = await addTicketCommentAction(ticketId, text);
      if (!res.ok) { setErr(res.message || "Couldn’t post that."); return; }
      setText("");
      router.refresh();
    });
  }

  return (
    <div onClick={(e) => e.stopPropagation()} style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid var(--line)", cursor: "default" }}>
      <div className="faint" style={{ fontSize: 10.5, letterSpacing: ".14em", textTransform: "uppercase", fontWeight: 700, marginBottom: 8 }}>Comments</div>
      {comments.length === 0 && <p className="serif muted" style={{ fontSize: 14.5, margin: "0 0 10px" }}>No comments yet.</p>}
      <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: canComment ? 12 : 0 }}>
        {comments.map((c) => (
          <div key={c.id} style={{ background: "var(--panel)", borderRadius: 12, padding: "10px 13px" }}>
            <div style={{ fontSize: 12, marginBottom: 3 }}>
              <strong style={{ fontWeight: 600 }}>{c.author}</strong> <span className="faint">· {c.when}</span>
            </div>
            <div className="serif" style={{ fontSize: 14.5, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{c.body}</div>
          </div>
        ))}
      </div>
      {canComment && (
        <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
          <textarea
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); post(); } }}
            placeholder="Add a comment… (Enter to post, Shift+Enter for a new line)"
            rows={2}
            disabled={pending}
            style={{ ...fInp, flex: 1, resize: "vertical", lineHeight: 1.5, fontSize: 14 }}
          />
          <button className="btn" onClick={post} disabled={pending || !text.trim()} style={{ padding: "9px 16px", fontSize: 13 }}>
            {pending ? "Posting…" : "Post"}
          </button>
        </div>
      )}
      {err && <div style={{ color: "var(--err)", fontSize: 12.5, marginTop: 6 }}>{err}</div>}
    </div>
  );
}

/**
 * Closing a ticket without saying what was done leaves nothing behind for
 * whoever raised it, so the note is asked for rather than offered.
 */
function ResolveModal({
  title,
  pending,
  onCancel,
  onConfirm,
}: {
  title: string;
  pending: boolean;
  onCancel: () => void;
  onConfirm: (resolution: string) => void;
}) {
  const [text, setText] = useState("");
  const [err, setErr] = useState("");

  function submit() {
    if (!text.trim()) { setErr("Say how it was resolved."); return; }
    onConfirm(text.trim());
  }

  return (
    <div onClick={onCancel} style={overlay}>
      <div onClick={(e) => e.stopPropagation()} style={modal}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 6 }}>
          <h3 style={{ fontSize: 19, margin: 0 }}>Close ticket</h3>
          <button onClick={onCancel} style={{ background: "none", border: "none", cursor: "pointer", fontSize: 15, color: "var(--soft)" }} aria-label="Close">✕</button>
        </div>
        <p className="muted serif" style={{ fontSize: 15, margin: "0 0 16px" }}>{title}</p>

        {err && (
          <div className="badge-err" style={{ display: "block", padding: "9px 12px", borderRadius: 8, fontSize: 13, marginBottom: 14, textTransform: "none", letterSpacing: 0, fontWeight: 400 }}>
            {err}
          </div>
        )}

        <Labeled label="Ticket resolution">
          <textarea
            autoFocus
            value={text}
            onChange={(e) => { setText(e.target.value); setErr(""); }}
            placeholder="What was done?"
            style={{ ...fInp, minHeight: 96, resize: "vertical", lineHeight: 1.5 }}
          />
        </Labeled>
        <p className="faint" style={{ fontSize: 12, margin: "8px 0 0", lineHeight: 1.5 }}>
          Everyone on the ticket is emailed this.
        </p>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 20 }}>
          <button className="btn btn-ghost" onClick={onCancel} disabled={pending}>Cancel</button>
          <button className="btn" onClick={submit} disabled={pending}>{pending ? "Closing…" : "Close ticket"}</button>
        </div>
      </div>
    </div>
  );
}

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div style={{ fontSize: 11, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--soft)", fontWeight: 600, marginBottom: 7 }}>
        {label}
      </div>
      {children}
    </div>
  );
}

const overlay: React.CSSProperties = {
  position: "fixed", inset: 0, background: "rgba(23,21,15,.4)", animation: "ui-scrim-in .2s ease", zIndex: 60,
  display: "flex", alignItems: "center", justifyContent: "center", padding: 24,
};
const modal: React.CSSProperties = {
  animation: "ui-sheet-in .3s var(--ease-out)",
  background: "var(--sheet)", border: 0, borderRadius: 22,
  padding: "24px 24px", width: "100%", maxWidth: 520, maxHeight: "88vh", overflowY: "auto",
};
const fInp: React.CSSProperties = {
  width: "100%", fontFamily: "var(--font-sans)", fontSize: 14.5, color: "var(--ink)",
  background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 12, minHeight: 42, padding: "9px 13px", outline: "none",
};

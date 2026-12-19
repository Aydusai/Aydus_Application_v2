"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createTicketAction, setTicketStatusAction, deleteTicketAction, addTicketCommentAction } from "@/app/actions";
import { DatePicker } from "../timeoff/timeoff-client";
import { PersonAvatar } from "../avatar";

export type TicketStatus = "UNRESOLVED" | "RESOLVED";

export type TicketItem = {
  id: string;
  title: string;
  description: string | null;
  deadline: string | null; // pre-formatted, e.g. "1 Nov 2025"
  /** The same date, shorter: "22 Dec" this year. */
  deadlineShort: string | null;
  /** Still open and past its deadline. */
  overdue: boolean;
  status: TicketStatus;
  /** What was done, once it's closed. */
  resolution: string | null;
  raisedBy: string;
  /** Full name, for the avatar. */
  raisedByName: string;
  /** For the raiser's photo. */
  raisedById?: string;
  raisedOn: string;
  /** Raiser or assignee: may resolve / reopen. */
  canChange: boolean;
  /** Only the raiser may delete. */
  canDelete: boolean;
  comments: { id: string; authorId?: string; author: string; body: string; when: string }[];
};


export function RaiseTicketButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="pg-btn primary" onClick={() => setOpen(true)}>
        <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
        Open ticket
      </button>
      {open && <TicketModal onClose={() => setOpen(false)} />}
    </>
  );
}

const X_ICON = <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18M6 6l12 12" /></svg>;
const DOTS_ICON = <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>;
const CHECK_ICON = <svg aria-hidden="true" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
const COMMENT_ICON = <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z" /></svg>;

function DialogHead({ id, title, onClose, gap = 18 }: { id: string; title: string; onClose: () => void; gap?: number }) {
  return (
    <div className="ops-dialog-head" style={{ marginBottom: gap }}>
      <h3 id={id}>{title}</h3>
      <button type="button" className="ops-x" onClick={onClose} aria-label="Close">{X_ICON}</button>
    </div>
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
      if (!res.ok) { setErr(res.message || "Couldn't raise the ticket."); return; }
      onClose();
      router.refresh();
    });
  }

  return (
    <div onClick={onClose} className="ops-scrim">
      <div role="dialog" aria-modal="true" aria-labelledby="dlg-open" onClick={(e) => e.stopPropagation()} className="ops-dialog">
        <DialogHead id="dlg-open" title="Open ticket" onClose={onClose} />

        {err && <div className="ops-alert" role="alert">{err}</div>}

        <div className="ops-fields">
          <label>
            <span className="ops-label">Name</span>
            <input className="fl-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What needs attention?" autoFocus />
          </label>
          <label>
            <span className="ops-label">Description <span className="opt">(optional)</span></span>
            <textarea className="fl-input" style={{ minHeight: 84 }} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Any detail that helps" />
          </label>
          <div>
            <span className="ops-label">Deadline <span className="opt">(optional)</span></span>
            <DatePicker clearable value={deadline} onChange={setDeadline} />
          </div>
        </div>

        <div className="ops-dialog-foot">
          <button type="button" className="fl-btn ghost" onClick={onClose} disabled={pending}>Cancel</button>
          <button type="button" className="fl-btn" onClick={submit} disabled={pending}>{pending ? "Opening…" : "Open ticket"}</button>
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
      if (!res.ok) alert(res.message || "Couldn't update the ticket.");
      else router.refresh();
    });
  }

  function close(resolution: string) {
    startT(async () => {
      const res = await setTicketStatusAction(ticket.id, "RESOLVED", resolution);
      if (!res.ok) { alert(res.message || "Couldn't update the ticket."); return; }
      setClosing(false);
      router.refresh();
    });
  }

  function remove() {
    if (!confirm(`Delete "${ticket.title}"? This can't be undone.`)) return;
    startT(async () => {
      const res = await deleteTicketAction(ticket.id);
      if (!res.ok) alert(res.message || "Couldn't delete the ticket.");
      else router.refresh();
    });
  }

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const toggleStatus = () => (resolved ? reopen() : setClosing(true));
  const n = ticket.comments.length;

  return (
    <div
      ref={rowRef}
      onClick={() => setExpanded((v) => !v)}
      className={`ops-tk${resolved ? " closed" : ""}${flash ? " is-flash" : ""}`}
    >
      {ticket.canChange ? (
        <button
          type="button"
          onClick={(e) => { stop(e); toggleStatus(); }}
          disabled={pending}
          className={`ops-tk-check${resolved ? " done" : ""}`}
          aria-label={`${resolved ? "Reopen" : "Resolve"} ${ticket.title}`}
          title={resolved ? "Reopen" : "Resolve"}
        >
          {resolved && CHECK_ICON}
        </button>
      ) : (
        <span className={`ops-tk-check${resolved ? " done" : ""}`} aria-hidden="true" style={{ cursor: "inherit" }}>{resolved && CHECK_ICON}</span>
      )}

      <span className="ops-tk-body">
        <span className="ops-tk-title">{ticket.title}</span>
        {!resolved && ticket.description && <span className="ops-tk-desc">{ticket.description}</span>}
        <span className="ops-tk-meta">
          <PersonAvatar name={ticket.raisedByName} userId={ticket.raisedById} size={20} />
          Raised by {ticket.raisedBy} · {ticket.raisedOn}
          {n > 0 && <span className="c" aria-label={`${n} comment${n === 1 ? "" : "s"}`}>{COMMENT_ICON}{n}</span>}
        </span>
      </span>

      <span className="ops-tk-end" onClick={stop}>
        {(ticket.canChange || ticket.canDelete) && (
          <span className={`ops-tk-actions${menuOpen ? " is-open" : ""}`}>
            {ticket.canChange && (
              <button type="button" className="ops-small-btn" onClick={toggleStatus} disabled={pending}>
                {resolved ? "Reopen" : "Resolve"}
              </button>
            )}
            {ticket.canDelete && (
              <span style={{ position: "relative" }}>
                <button type="button" className="ops-dots" onClick={() => setMenuOpen((v) => !v)} disabled={pending}
                  title="More" aria-label="More options" aria-haspopup="menu" aria-expanded={menuOpen}>
                  {DOTS_ICON}
                </button>
                {menuOpen && (
                  <>
                    <div onClick={() => setMenuOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 40 }} />
                    <div role="menu" className="ops-pop">
                      <button type="button" role="menuitem" className="danger" onClick={() => { setMenuOpen(false); remove(); }}>
                        Delete ticket
                      </button>
                    </div>
                  </>
                )}
              </span>
            )}
          </span>
        )}
        {!resolved && ticket.deadline && (
          <span className={`tk-due${ticket.overdue ? " is-late" : ""}`} aria-label={`Due ${ticket.deadline}${ticket.overdue ? ", overdue" : ""}`}>
            {ticket.overdue ? `Overdue · ${ticket.deadlineShort}` : `Due ${ticket.deadlineShort}`}
          </span>
        )}
      </span>
      {resolved && ticket.resolution && (
        <span className="tk-res">Resolution · {ticket.resolution}</span>
      )}

      {expanded && (
        <div onClick={(e) => { e.stopPropagation(); setExpanded(false); }} className="ops-scrim">
          <div role="dialog" aria-modal="true" aria-labelledby={`dlg-detail-${ticket.id}`} onClick={(e) => e.stopPropagation()} className="ops-dialog tk-dlg">
            <div className="tk-dlg-head">
              {ticket.canChange ? (
                <button type="button" onClick={toggleStatus} disabled={pending}
                  className={`ops-tk-check${resolved ? " done" : ""}`}
                  aria-label={`${resolved ? "Reopen" : "Resolve"} ${ticket.title}`} title={resolved ? "Reopen" : "Resolve"}>
                  {resolved && CHECK_ICON}
                </button>
              ) : (
                <span className={`ops-tk-check${resolved ? " done" : ""}`} aria-hidden="true">{resolved && CHECK_ICON}</span>
              )}
              <div className="tk-dlg-main">
                <h3 id={`dlg-detail-${ticket.id}`} className="tk-dlg-title">{ticket.title}</h3>
                <div className="tk-dlg-meta">
                  Raised by {ticket.raisedBy} · {ticket.raisedOn}
                  {resolved
                    ? <span className="tk-due is-done">Resolved</span>
                    : ticket.deadline && (
                      <span className={`tk-due${ticket.overdue ? " is-late" : ""}`}>
                        {ticket.overdue ? `Overdue · ${ticket.deadlineShort}` : `Due ${ticket.deadlineShort}`}
                      </span>
                    )}
                </div>
                {ticket.description && <p className="tk-dlg-desc">{ticket.description}</p>}
                {resolved && ticket.resolution && <div className="tk-res tk-dlg-res">Resolution · {ticket.resolution}</div>}
              </div>
              <button type="button" className="tk-dlg-x" onClick={() => setExpanded(false)} aria-label="Close">{X_ICON}</button>
            </div>
            <TicketComments
              ticketId={ticket.id}
              comments={ticket.comments}
              canComment={ticket.canChange}
              side={ticket.canChange ? (
                <button type="button" className="pg-btn" onClick={toggleStatus} disabled={pending}>
                  {resolved ? "Reopen" : (
                    <>
                      <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="m8.5 12.5 2.5 2.5 4.5-5" /></svg>
                      Resolve…
                    </>
                  )}
                </button>
              ) : null}
            />
          </div>
        </div>
      )}

      {closing && <ResolveModal title={ticket.title} pending={pending} onCancel={() => setClosing(false)} onConfirm={close} />}
    </div>
  );
}

function TicketComments({
  ticketId, comments, canComment, side,
}: {
  ticketId: string;
  comments: TicketItem["comments"];
  canComment: boolean;
  /** Shown at the left of the Post row, e.g. Resolve. */
  side?: React.ReactNode;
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
      if (!res.ok) { setErr(res.message || "Couldn't post that."); return; }
      setText("");
      router.refresh();
    });
  }

  return (
    <div onClick={(e) => e.stopPropagation()} className="tk-dlg-body">
      <h4 className="tk-dlg-h">Comments</h4>
      {comments.length === 0 && <p className="tk-dlg-none">No comments yet.</p>}
      {comments.map((c) => (
        <div key={c.id} className="tk-cmt">
          <PersonAvatar name={c.author} userId={c.authorId} size={26} />
          <span style={{ flex: 1, minWidth: 0 }}>
            <span className="ops-comment-who"><b>{c.author}</b> <span>· {c.when}</span></span>
            <span className="ops-comment-body">{c.body}</span>
          </span>
        </div>
      ))}
      {canComment && (
        <label className="tk-dlg-compose">
          <span className="tk-dlg-hint">Add a comment</span>
          <textarea
            autoFocus
            className="fl-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); post(); } }}
            placeholder="Add a comment… (Enter to post, Shift+Enter for a new line)"
            rows={3}
            disabled={pending}
          />
        </label>
      )}
      {err && <div className="fl-error">{err}</div>}
      {(canComment || side) && (
        <div className="tk-dlg-foot">
          <span>{side}</span>
          {canComment && (
            <button type="button" className="pg-btn primary" onClick={post} disabled={pending || !text.trim()}>
              {pending ? "Posting…" : "Post"}
            </button>
          )}
        </div>
      )}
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
    <div onClick={(e) => { e.stopPropagation(); onCancel(); }} className="ops-scrim">
      <div role="dialog" aria-modal="true" aria-labelledby="dlg-close" onClick={(e) => e.stopPropagation()} className="ops-dialog">
        <DialogHead id="dlg-close" title="Close ticket" onClose={onCancel} gap={4} />
        <p style={{ margin: "0 0 18px", fontSize: 12.5, color: "#64748B", overflowWrap: "anywhere" }}>{title}</p>

        {err && <div className="ops-alert" role="alert">{err}</div>}

        <label>
          <span className="ops-label">Ticket resolution</span>
          <textarea
            autoFocus
            className={`fl-input${err ? " is-error" : ""}`}
            style={{ minHeight: 100 }}
            value={text}
            onChange={(e) => { setText(e.target.value); setErr(""); }}
            placeholder="What was done?"
          />
        </label>
        <p className="ops-note">Everyone on the ticket is emailed this.</p>

        <div className="ops-dialog-foot" style={{ marginTop: 22 }}>
          <button type="button" className="fl-btn ghost" onClick={onCancel} disabled={pending}>Cancel</button>
          <button type="button" className="fl-btn" onClick={submit} disabled={pending}>{pending ? "Closing…" : "Close ticket"}</button>
        </div>
      </div>
    </div>
  );
}

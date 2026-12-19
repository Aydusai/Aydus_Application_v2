"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { createTicketAction, setTicketStatusAction, deleteTicketAction, addTicketCommentAction, addTicketAssigneesAction } from "@/app/actions";
import { DatePicker } from "../timeoff/timeoff-client";
import { PersonAvatar } from "../avatar";

export type TicketStatus = "UNRESOLVED" | "RESOLVED";

/** Someone a ticket can be given to. */
export type TicketPerson = { id: string; name: string };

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
  /** Who it's assigned to. */
  assignees: TicketPerson[];
  /** Comments, plus "who was added when" lines (system), oldest first. */
  comments: { id: string; authorId?: string; author: string; body: string; when: string; system?: boolean }[];
};


export function RaiseTicketButton({ people }: { people: TicketPerson[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="pg-btn primary" onClick={() => setOpen(true)}>
        <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
        Open ticket
      </button>
      {open && <TicketModal people={people} onClose={() => setOpen(false)} />}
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

function TicketModal({ people, onClose }: { people: TicketPerson[]; onClose: () => void }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [deadline, setDeadline] = useState("");
  const [assigneeIds, setAssigneeIds] = useState<string[]>([]);
  const [err, setErr] = useState("");
  const [pending, startT] = useTransition();

  function submit() {
    setErr("");
    startT(async () => {
      const res = await createTicketAction({ title, description, deadline, assigneeIds });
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
          <div>
            <span className="ops-label" id="tk-assign-l">Assign to <span className="opt">(optional)</span></span>
            <PeoplePicker people={people} value={assigneeIds} onChange={setAssigneeIds} labelledBy="tk-assign-l" />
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
export function TicketRow({ ticket, people, highlighted = false }: { ticket: TicketItem; people: TicketPerson[]; highlighted?: boolean }) {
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

  // Closing asks what was done first; reopening asks to confirm.
  const [closing, setClosing] = useState(false);
  const [reopening, setReopening] = useState(false);
  // The "..." menu floats over the page (the card clips anything inside it).
  const [menuAt, setMenuAt] = useState<DOMRect | null>(null);
  const menuOpen = !!menuAt;
  const [expanded, setExpanded] = useState(false);

  function reopen() {
    startT(async () => {
      const res = await setTicketStatusAction(ticket.id, "UNRESOLVED");
      if (!res.ok) { alert(res.message || "Couldn't update the ticket."); return; }
      setReopening(false);
      router.refresh();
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
  const toggleStatus = () => (resolved ? setReopening(true) : setClosing(true));
  const n = ticket.comments.filter((c) => !c.system).length;

  return (
    <div
      ref={rowRef}
      onClick={() => setExpanded((v) => !v)}
      className={`ops-tk${resolved ? " closed" : ""}${flash ? " is-flash" : ""}`}
    >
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
              <>
                <button type="button" className="ops-dots" disabled={pending}
                  onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenuAt((v) => (v ? null : r)); }}
                  title="More" aria-label="More options" aria-haspopup="menu" aria-expanded={menuOpen}>
                  {DOTS_ICON}
                </button>
                {menuAt && (
                  <Floating at={menuAt} align="right" width={180} estHeight={50} onClose={() => setMenuAt(null)}>
                    <div role="menu" className="ops-pop tkx-menu">
                      <button type="button" role="menuitem" className="danger" onClick={() => { setMenuAt(null); remove(); }}>
                        Delete ticket
                      </button>
                    </div>
                  </Floating>
                )}
              </>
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
                <TicketAssigned ticketId={ticket.id} assignees={ticket.assignees} people={people} canAdd={ticket.canChange} />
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
                      Resolve
                    </>
                  )}
                </button>
              ) : null}
            />
          </div>
        </div>
      )}

      {reopening && (
        <ReopenConfirm pending={pending} onCancel={() => setReopening(false)} onConfirm={reopen} />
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
      {comments.map((c) => c.system ? (
        <div key={c.id} className="tkx-sys">
          <span className="tkx-sys-ico" aria-hidden="true">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M19 8v6M16 11h6" /></svg>
          </span>
          <span><b>{c.body}</b> <span className="tkx-sys-when">· {c.when}</span></span>
        </div>
      ) : (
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

/**
 * A layer that floats above everything, pinned to an on-screen rect. Cards and
 * dialogs clip their insides, so menus and lists are portalled to <body> and
 * placed with position: fixed - below the anchor, or above it when there's no
 * room below. Closes on a click outside, Escape, scroll or resize.
 */
function Floating({
  at, align, width, estHeight, onClose, children, keepOnScroll = false, ignore,
}: {
  at: DOMRect;
  align: "left" | "right";
  /** Pixel width, or "anchor" to match the anchor. */
  width: number | "anchor";
  /** Roughly how tall the layer gets, to decide whether it fits below. */
  estHeight: number;
  onClose: () => void;
  children: React.ReactNode;
  keepOnScroll?: boolean;
  /** Clicks inside this element don't count as outside (e.g. the picker's own field). */
  ignore?: React.RefObject<HTMLElement | null>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || ignore?.current?.contains(t)) return;
      onClose();
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    const scroll = (e: Event) => { if (!keepOnScroll && !ref.current?.contains(e.target as Node)) onClose(); };
    document.addEventListener("mousedown", down);
    document.addEventListener("touchstart", down);
    document.addEventListener("keydown", key, true);
    window.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("touchstart", down);
      document.removeEventListener("keydown", key, true);
      window.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose, keepOnScroll, ignore]);

  if (typeof document === "undefined") return null;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const w = Math.min(width === "anchor" ? at.width : width, vw - 16);
  const below = vh - at.bottom >= estHeight + 12 || at.top < estHeight + 12;
  let left = align === "right" ? at.right - w : at.left;
  left = Math.max(8, Math.min(left, vw - w - 8));
  const style: React.CSSProperties = {
    position: "fixed", zIndex: 95, left, width: w,
    ...(below ? { top: at.bottom + 4 } : { bottom: vh - at.top + 4 }),
  };
  return createPortal(
    <div ref={ref} style={style} onClick={(e) => e.stopPropagation()} className="tkx-float">{children}</div>,
    document.body,
  );
}

/**
 * Pick one or more people: chosen ones as chips (avatar, name, remove), and a
 * search field whose matches float in a list below it.
 */
function PeoplePicker({
  people, value, onChange, labelledBy, exclude = [], autoFocus = false,
}: {
  people: TicketPerson[];
  value: string[];
  onChange: (ids: string[]) => void;
  labelledBy?: string;
  /** Already on the ticket: not offered. */
  exclude?: string[];
  autoFocus?: boolean;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<DOMRect | null>(null);
  const [hi, setHi] = useState(0);

  const byId = new Map(people.map((p) => [p.id, p]));
  const chosen = value.map((id) => byId.get(id)).filter(Boolean) as TicketPerson[];
  const needle = q.trim().toLowerCase();
  const matches = people.filter((p) => !value.includes(p.id) && !exclude.includes(p.id) && (!needle || p.name.toLowerCase().includes(needle)));

  // Follow the field as chips wrap onto new lines.
  useLayoutEffect(() => {
    if (open && boxRef.current) setAt(boxRef.current.getBoundingClientRect());
  }, [open, value.length, q]);
  useEffect(() => { setHi(0); }, [q, open]);

  const close = useCallback(() => setOpen(false), []);
  // Picked: the list folds away so the dialog's buttons are reachable; typing or clicking the field opens it again.
  const pick = (id: string) => { onChange([...value, id]); setQ(""); setOpen(false); inputRef.current?.focus(); };
  const drop = (id: string) => onChange(value.filter((v) => v !== id));

  return (
    <>
      <div ref={boxRef} className="tkx-pick" onClick={() => { inputRef.current?.focus(); setOpen(true); }}>
        {chosen.map((p) => (
          <span key={p.id} className="tkx-chip">
            <PersonAvatar name={p.name} userId={p.id} size={20} />
            <span className="tkx-chip-name">{p.name}</span>
            <button type="button" className="tkx-chip-x" aria-label={`Remove ${p.name}`} onClick={(e) => { e.stopPropagation(); drop(p.id); }}>
              <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          className="tkx-pick-input"
          value={q}
          autoFocus={autoFocus}
          aria-labelledby={labelledBy}
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          placeholder={chosen.length ? "Add someone else" : "Search people"}
          onFocus={() => setOpen(true)}
          onChange={(e) => { setQ(e.target.value); setOpen(true); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setHi((h) => Math.min(h + 1, matches.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
            else if (e.key === "Enter") { e.preventDefault(); if (open && matches[hi]) pick(matches[hi].id); }
            else if (e.key === "Backspace" && !q && value.length) drop(value[value.length - 1]);
          }}
        />
      </div>
      {open && at && (
        <Floating at={at} align="left" width="anchor" estHeight={Math.min(240, Math.max(1, matches.length) * 40 + 8)} onClose={close} keepOnScroll ignore={boxRef}>
          <div role="listbox" className="tkx-list">
            {matches.length === 0 ? (
              <div className="tkx-list-none">{needle ? "No one matches." : "Everyone is already added."}</div>
            ) : matches.map((p, i) => (
              <button key={p.id} type="button" role="option" aria-selected={i === hi}
                className={`tkx-opt${i === hi ? " is-hi" : ""}`}
                onMouseEnter={() => setHi(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(p.id)}>
                <PersonAvatar name={p.name} userId={p.id} size={24} />
                <span>{p.name}</span>
              </button>
            ))}
          </div>
        </Floating>
      )}
    </>
  );
}

/** The ticket popup's "Assigned" row: who's on it, and adding more people. */
function TicketAssigned({ ticketId, assignees, people, canAdd }: { ticketId: string; assignees: TicketPerson[]; people: TicketPerson[]; canAdd: boolean }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [ids, setIds] = useState<string[]>([]);
  const [err, setErr] = useState("");
  const [pending, startT] = useTransition();

  function save() {
    if (ids.length === 0) { setErr("Pick at least one person."); return; }
    setErr("");
    startT(async () => {
      const res = await addTicketAssigneesAction(ticketId, ids);
      if (!res.ok) { setErr(res.message || "Couldn't add them."); return; }
      setIds([]);
      setAdding(false);
      router.refresh();
    });
  }

  return (
    <div className="tkx-assigned">
      <div className="tkx-assigned-row">
        <span className="tkx-assigned-l">Assigned</span>
        {assignees.length === 0 ? (
          <span className="tkx-assigned-none">Nobody yet</span>
        ) : (
          <span className="tkx-avs">
            {assignees.map((a) => (
              <span key={a.id} className="tkx-av"><PersonAvatar name={a.name} userId={a.id} size={24} /><span className="tkx-av-name">{a.name.split(/\s+/)[0]}</span></span>
            ))}
          </span>
        )}
        {canAdd && !adding && (
          <button type="button" className="tkx-add" onClick={() => setAdding(true)}>
            <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
            Add people
          </button>
        )}
      </div>
      {adding && (
        <div className="tkx-adding">
          <PeoplePicker people={people} value={ids} onChange={(v) => { setIds(v); setErr(""); }} exclude={assignees.map((a) => a.id)} autoFocus labelledBy={`tkx-add-${ticketId}`} />
          <span id={`tkx-add-${ticketId}`} className="tkx-sr">Add people to this ticket</span>
          {err && <div className="fl-error">{err}</div>}
          <div className="tkx-adding-foot">
            <button type="button" className="pg-btn" onClick={() => { setAdding(false); setIds([]); setErr(""); }} disabled={pending}>Cancel</button>
            <button type="button" className="pg-btn primary" onClick={save} disabled={pending || ids.length === 0}>{pending ? "Adding…" : "Add"}</button>
          </div>
          <p className="tkx-adding-note">They will see the whole ticket, including earlier comments.</p>
        </div>
      )}
    </div>
  );
}

/** Reopening undoes a resolution, so it asks first. */
function ReopenConfirm({ pending, onCancel, onConfirm }: { pending: boolean; onCancel: () => void; onConfirm: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onCancel(); } };
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, [onCancel]);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div onClick={(e) => { e.stopPropagation(); onCancel(); }} className="ops-scrim tkx-confirm-scrim">
      <div role="alertdialog" aria-modal="true" aria-labelledby="dlg-reopen" onClick={(e) => e.stopPropagation()} className="ops-dialog tkx-confirm">
        <h3 id="dlg-reopen" className="tkx-confirm-title">Reopen this ticket?</h3>
        <div className="ops-dialog-foot">
          <button type="button" className="fl-btn ghost" onClick={onCancel} disabled={pending} autoFocus>Cancel</button>
          <button type="button" className="fl-btn" onClick={onConfirm} disabled={pending}>{pending ? "Reopening…" : "Reopen"}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

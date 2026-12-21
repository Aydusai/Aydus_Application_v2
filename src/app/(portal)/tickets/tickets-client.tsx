"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { createTicketAction, setTicketStatusAction, deleteTicketAction, addTicketCommentAction, addTicketAssigneesAction } from "@/app/actions";
import { DatePicker } from "../timeoff/timeoff-client";
import { PersonAvatar } from "../avatar";
import { PersonPicker, ConfirmDialog } from "../ui";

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
  comments: { id: string; authorId?: string; author: string; body: string; when: string; system?: boolean; mentions?: TicketPerson[] }[];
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
  // "Assign to" is required: said under the field, not in the banner.
  const [needPeople, setNeedPeople] = useState(false);
  const [pending, startT] = useTransition();

  function submit() {
    setErr("");
    if (assigneeIds.length === 0) { setNeedPeople(true); return; }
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
            <span className="ops-label" id="tk-assign-l">Assign to</span>
            <PersonPicker
              multiple
              people={people}
              value={assigneeIds}
              onChange={(ids) => { setAssigneeIds(ids); if (ids.length) setNeedPeople(false); }}
              placeholder="Pick people"
              aria-labelledby="tk-assign-l"
              className={needPeople ? "tkx-pp-err" : ""}
            />
            {needPeople && <div className="tkx-field-err" role="alert">Pick at least one person</div>}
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
  const [deleting, setDeleting] = useState(false);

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
    startT(async () => {
      const res = await deleteTicketAction(ticket.id);
      setDeleting(false);
      if (!res.ok) alert(res.message || "Couldn't delete the ticket.");
      else router.refresh();
    });
  }

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const toggleStatus = () => (resolved ? setReopening(true) : setClosing(true));
  const n = ticket.comments.filter((c) => !c.system).length;

  // Who can be @mentioned: the team, plus whoever is already on the ticket.
  const onTicket = useMemo(() => [ticket.raisedById ?? "", ...ticket.assignees.map((a) => a.id)].filter(Boolean), [ticket.raisedById, ticket.assignees]);
  const mentionable = useMemo(() => {
    const out = new Map<string, TicketPerson>();
    if (ticket.raisedById) out.set(ticket.raisedById, { id: ticket.raisedById, name: ticket.raisedByName });
    for (const a of ticket.assignees) out.set(a.id, a);
    for (const p of people) if (!out.has(p.id)) out.set(p.id, p);
    return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [people, ticket.raisedById, ticket.raisedByName, ticket.assignees]);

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
                      <button type="button" role="menuitem" className="danger" onClick={() => { setMenuAt(null); setDeleting(true); }}>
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
              <div className="tk-dlg-main">
                <h3 id={`dlg-detail-${ticket.id}`} className="tk-dlg-title">{ticket.title}</h3>
                {(resolved || ticket.deadline) && (
                  <div className="tk-dlg-meta">
                    {resolved
                      ? <span className="tk-due is-done">Resolved</span>
                      : (
                        <span className={`tk-due${ticket.overdue ? " is-late" : ""}`}>
                          {ticket.overdue ? `Overdue · ${ticket.deadlineShort}` : `Due ${ticket.deadlineShort}`}
                        </span>
                      )}
                  </div>
                )}
                {ticket.description && <p className="tk-dlg-desc">{ticket.description}</p>}
                <TicketAssigned ticketId={ticket.id} assignees={ticket.assignees} people={people} canAdd={ticket.canChange} />
                {resolved && ticket.resolution && <div className="tk-res tk-dlg-res">Resolution · {ticket.resolution}</div>}
              </div>
              <button type="button" className="tk-dlg-x" onClick={() => setExpanded(false)} aria-label="Close">{X_ICON}</button>
            </div>
            <TicketComments
              ticketId={ticket.id}
              comments={ticket.comments}
              mentionable={mentionable}
              onTicket={onTicket}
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

      {deleting && (
        <ConfirmDialog
          title="Delete this ticket?"
          body={<>&ldquo;{ticket.title}&rdquo; will be removed for everyone on it.</>}
          confirmLabel="Delete ticket"
          pending={pending}
          onCancel={() => setDeleting(false)}
          onConfirm={remove}
        />
      )}
      {reopening && (
        <ReopenConfirm pending={pending} onCancel={() => setReopening(false)} onConfirm={reopen} />
      )}
      {closing && <ResolveModal title={ticket.title} pending={pending} onCancel={() => setClosing(false)} onConfirm={close} />}
    </div>
  );
}

function TicketComments({
  ticketId, comments, canComment, side, mentionable, onTicket,
}: {
  ticketId: string;
  comments: TicketItem["comments"];
  canComment: boolean;
  /** Shown at the left of the Post row, e.g. Resolve. */
  side?: React.ReactNode;
  /** Who "@" offers. */
  mentionable: TicketPerson[];
  /** Ids already on the ticket (raiser + assignees): mentioning anyone else asks first. */
  onTicket: string[];
}) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [pending, startT] = useTransition();
  const taRef = useRef<HTMLTextAreaElement>(null);
  // People picked from the "@" list while writing. Only those whose "@Name"
  // is still in the text when posting count as mentioned.
  const [picked, setPicked] = useState<TicketPerson[]>([]);
  // The "@..." being typed right now, and where the list floats.
  const [mq, setMq] = useState<{ start: number; q: string; at: DOMRect } | null>(null);
  const [hi, setHi] = useState(0);
  // Mentioned people not on the ticket yet: asked about once, before posting.
  const [asking, setAsking] = useState<TicketPerson[] | null>(null);

  const matches = useMemo(() => {
    if (!mq) return [];
    const needle = mq.q.toLowerCase();
    return mentionable
      .filter((p) => !needle || p.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(needle)) || p.name.toLowerCase().startsWith(needle))
      .slice(0, 8);
  }, [mq, mentionable]);
  const listOpen = !!mq && matches.length > 0;
  useEffect(() => { setHi(0); }, [mq?.q]);

  /** Look at the text before the caret for an "@name" being typed. */
  const sync = useCallback(() => {
    const ta = taRef.current;
    if (!ta || ta.selectionStart !== ta.selectionEnd) { setMq(null); return; }
    const found = mentionQuery(ta.value, ta.selectionStart);
    setMq(found ? { ...found, at: caretRect(ta, found.start) } : null);
  }, []);
  const closeList = useCallback(() => setMq(null), []);

  function insert(p: TicketPerson) {
    const ta = taRef.current;
    if (!ta || !mq) return;
    const caret = ta.selectionStart;
    const next = `${text.slice(0, mq.start)}@${p.name} ${text.slice(caret)}`;
    const pos = mq.start + p.name.length + 2;
    setText(next);
    setPicked((list) => (list.some((x) => x.id === p.id) ? list : [...list, p]));
    setMq(null);
    requestAnimationFrame(() => { ta.focus(); ta.setSelectionRange(pos, pos); });
  }

  function send(addMentioned: boolean) {
    const body = text.trim();
    if (!body) return;
    const ids = picked.filter((p) => body.includes(`@${p.name}`)).map((p) => p.id);
    if (!addMentioned) {
      const outside = picked.filter((p) => ids.includes(p.id) && !onTicket.includes(p.id));
      if (outside.length) { setAsking(outside); return; }
    }
    setErr("");
    startT(async () => {
      const res = await addTicketCommentAction(ticketId, body, ids, addMentioned);
      if (!res.ok) {
        // The server knows better who's on it (someone may have just been added or removed).
        if (res.needsAdd?.length) { setAsking(res.needsAdd); return; }
        setAsking(null);
        setErr(res.message || "Couldn't post that.");
        return;
      }
      setAsking(null);
      setText("");
      setPicked([]);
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
            <span className="ops-comment-body">{withMentions(c.body, c.mentions)}</span>
          </span>
        </div>
      ))}
      {canComment && (
        <label className="tk-dlg-compose">
          <span className="tk-dlg-hint">Add a comment</span>
          <textarea
            ref={taRef}
            autoFocus
            className="fl-input"
            value={text}
            onChange={(e) => { setText(e.target.value); requestAnimationFrame(sync); }}
            onClick={sync}
            onKeyUp={(e) => { if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End") sync(); }}
            onKeyDown={(e) => {
              if (listOpen) {
                if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => (h + 1) % matches.length); return; }
                if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => (h - 1 + matches.length) % matches.length); return; }
                if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); insert(matches[hi] ?? matches[0]); return; }
              }
              if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(false); }
            }}
            onBlur={() => setTimeout(() => { if (document.activeElement !== taRef.current) setMq(null); }, 120)}
            placeholder="Add a comment… (@ to mention, Enter to post, Shift+Enter for a new line)"
            rows={3}
            disabled={pending}
            role="combobox"
            aria-expanded={listOpen}
            aria-autocomplete="list"
            aria-controls={listOpen ? `tkx-mn-${ticketId}` : undefined}
            aria-activedescendant={listOpen ? `tkx-mn-${ticketId}-${hi}` : undefined}
          />
        </label>
      )}
      {listOpen && mq && (
        <Floating at={mq.at} align="left" width={260} estHeight={Math.min(8, matches.length) * 40 + 10} onClose={closeList} keepOnScroll ignore={taRef}>
          <div role="listbox" id={`tkx-mn-${ticketId}`} aria-label="People" className="tkx-list tkx-mn-list">
            {matches.map((p, i) => (
              <button key={p.id} id={`tkx-mn-${ticketId}-${i}`} type="button" role="option" aria-selected={i === hi} tabIndex={-1}
                className={`tkx-opt tkx-mn-opt${i === hi ? " is-hi" : ""}`}
                onMouseMove={() => { if (hi !== i) setHi(i); }}
                onMouseDown={(e) => e.preventDefault() /* the textarea keeps focus and caret */}
                onClick={() => insert(p)}>
                <PersonAvatar name={p.name} userId={p.id} size={24} decorative />
                <span>{p.name}</span>
              </button>
            ))}
          </div>
        </Floating>
      )}
      {err && <div className="fl-error">{err}</div>}
      {(canComment || side) && (
        <div className="tk-dlg-foot">
          <span>{side}</span>
          {canComment && (
            <button type="button" className="pg-btn primary" onClick={() => send(false)} disabled={pending || !text.trim()}>
              {pending ? "Posting…" : "Post"}
            </button>
          )}
        </div>
      )}
      {asking && (
        <ConfirmDialog
          title={`Add ${joinFirstNames(asking)} to this ticket?`}
          body="They will be able to see it and get notified."
          confirmLabel="Add and post"
          pendingLabel="Posting…"
          tone="primary"
          pending={pending}
          onCancel={() => { setAsking(null); requestAnimationFrame(() => taRef.current?.focus()); }}
          onConfirm={() => send(true)}
        />
      )}
    </div>
  );
}

/** "Akshara", "Akshara and Meera", "Akshara, Meera and Kabir". */
function joinFirstNames(ps: TicketPerson[]): string {
  const ns = ps.map((p) => p.name.trim().split(/\s+/)[0]);
  return ns.length <= 1 ? ns.join("") : `${ns.slice(0, -1).join(", ")} and ${ns[ns.length - 1]}`;
}

/** The "@name" being typed just before the caret, if any. */
function mentionQuery(value: string, caret: number): { start: number; q: string } | null {
  const before = value.slice(0, caret);
  const start = before.lastIndexOf("@");
  if (start < 0) return null;
  if (start > 0 && !/\s/.test(before[start - 1])) return null; // an email address, not a mention
  const q = before.slice(start + 1);
  if (q.length > 40 || /\n|\s\s/.test(q) || q.split(" ").length > 3) return null;
  return { start, q };
}

/**
 * Where a character of a textarea sits on screen: a hidden copy of the field
 * with the same font and wrapping, measured up to that character.
 */
function caretRect(ta: HTMLTextAreaElement, pos: number): DOMRect {
  const cs = window.getComputedStyle(ta);
  const div = document.createElement("div");
  const copy = ["boxSizing", "width", "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
    "fontStyle", "fontVariant", "fontWeight", "fontSize", "lineHeight", "fontFamily", "letterSpacing", "wordSpacing", "textTransform", "textIndent", "tabSize"] as const;
  for (const k of copy) div.style[k] = cs[k];
  Object.assign(div.style, { position: "absolute", visibility: "hidden", top: "0", left: "-9999px", whiteSpace: "pre-wrap", overflowWrap: "break-word", overflow: "hidden", height: "auto" });
  div.textContent = ta.value.slice(0, pos);
  const mark = document.createElement("span");
  mark.textContent = ta.value.slice(pos) || ".";
  div.appendChild(mark);
  document.body.appendChild(div);
  const r = ta.getBoundingClientRect();
  const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.4;
  const left = r.left + mark.offsetLeft - ta.scrollLeft;
  const top = r.top + mark.offsetTop - ta.scrollTop;
  document.body.removeChild(div);
  // Keep it inside the field when the text has scrolled.
  const y = Math.max(r.top, Math.min(top, r.bottom - lh));
  return new DOMRect(Math.min(left, r.right - 20), y, 0, lh);
}

/** A comment's text with its @mentions as violet names. */
function withMentions(body: string, mentions?: TicketPerson[]): React.ReactNode {
  const names = [...new Set((mentions ?? []).map((m) => m.name))].sort((a, b) => b.length - a.length);
  if (!names.length) return body;
  const esc = (n: string) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = body.split(new RegExp(`@(${names.map(esc).join("|")})`, "g"));
  return parts.map((part, i) => (i % 2 === 1 ? <span key={i} className="tkx-mention">@{part}</span> : part));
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
          <PersonPicker
            multiple
            people={people.filter((p) => !assignees.some((a) => a.id === p.id))}
            value={ids}
            onChange={(v) => { setIds(v); setErr(""); }}
            placeholder="Pick people"
            aria-labelledby={`tkx-add-${ticketId}`}
            emptyText="Everyone is already added"
          />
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

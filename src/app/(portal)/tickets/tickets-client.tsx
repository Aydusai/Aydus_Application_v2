"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createTicketAction, setTicketStatusAction, deleteTicketAction } from "@/app/actions";
import { DatePicker } from "../timeoff/timeoff-client";
import { MultiPicker } from "../sheets/goals-client";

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
  /** Everyone it's on, already formatted. Empty when it's on nobody yet. */
  assignedTo: string[];
  /** Raiser or assignee: may resolve / reopen. */
  canChange: boolean;
  /** Only the raiser may delete. */
  canDelete: boolean;
};

export type Person = { id: string; label: string };

export function RaiseTicketButton({ people }: { people: Person[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn" style={{ padding: "10px 20px", fontSize: 13.5 }} onClick={() => setOpen(true)}>
        Open ticket
      </button>
      {open && <TicketModal people={people} onClose={() => setOpen(false)} />}
    </>
  );
}

function TicketModal({ people, onClose }: { people: Person[]; onClose: () => void }) {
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
          <Labeled label="Assign to (optional)">
            <MultiPicker
              options={people}
              selected={assigneeIds}
              onChange={setAssigneeIds}
              empty="Nobody to assign to yet."
              placeholder="Choose people"
            />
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

/** Resolve/reopen inline — a ticket nobody can close isn't much use. */
export function TicketRow({ ticket }: { ticket: TicketItem }) {
  const router = useRouter();
  const [pending, startT] = useTransition();
  const resolved = ticket.status === "RESOLVED";

  // Closing asks what was done first; reopening is immediate.
  const [closing, setClosing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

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

  return (
    <div style={{ padding: "16px 0", borderTop: "1px solid var(--line)", opacity: resolved ? 0.72 : 1 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 14, flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div className="serif" style={{ fontSize: 17, textDecoration: resolved ? "line-through" : "none" }}>
            {ticket.title}
          </div>
          {ticket.description && (
            <div className="muted serif" style={{ fontSize: 15, marginTop: 6, whiteSpace: "pre-wrap" }}>{ticket.description}</div>
          )}
          {resolved && ticket.resolution && (
            <div style={{ fontSize: 14, marginTop: 8, padding: "9px 12px", background: "var(--panel)", borderRadius: 8 }}>
              <span className="faint" style={{ fontSize: 10.5, letterSpacing: ".14em", textTransform: "uppercase", fontWeight: 700, display: "block", marginBottom: 3 }}>
                Resolution
              </span>
              <span className="serif" style={{ whiteSpace: "pre-wrap" }}>{ticket.resolution}</span>
            </div>
          )}
          <div className="faint" style={{ fontSize: 12.5, marginTop: 8 }}>
            Raised by {ticket.raisedBy} · {ticket.raisedOn}
            {ticket.assignedTo.length > 0 ? ` · Assigned to ${ticket.assignedTo.join(", ")}` : ""}
            {ticket.deadline ? ` · Due ${ticket.deadline}` : ""}
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
          <span className={resolved ? "badge badge-ok" : "badge badge-warn"}>
            {resolved ? "Resolved" : "Unresolved"}
          </span>
          {ticket.canChange && (
            <button
              className="btn btn-ghost"
              style={{ padding: "6px 14px", fontSize: 12.5 }}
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
                  <div style={{ position: "absolute", top: "100%", right: 0, marginTop: 4, zIndex: 41, minWidth: 140, background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 10, boxShadow: "0 12px 30px rgba(23,21,15,.14)", overflow: "hidden" }}>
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

      {closing && <ResolveModal title={ticket.title} pending={pending} onCancel={() => setClosing(false)} onConfirm={close} />}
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
  position: "fixed", inset: 0, background: "rgba(23,21,15,.4)", zIndex: 60,
  display: "flex", alignItems: "center", justifyContent: "center", padding: 24,
};
const modal: React.CSSProperties = {
  background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 16,
  padding: "24px 24px", width: "100%", maxWidth: 520, maxHeight: "88vh", overflowY: "auto",
};
const fInp: React.CSSProperties = {
  width: "100%", fontFamily: "var(--font-sans)", fontSize: 14.5, color: "var(--ink)",
  background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 8, padding: "10px 12px", outline: "none",
};

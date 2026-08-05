"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createTicketAction, setTicketStatusAction, deleteTicketAction } from "@/app/actions";
import { DatePicker } from "../timeoff/timeoff-client";

export type TicketStatus = "UNRESOLVED" | "RESOLVED";

export type TicketItem = {
  id: string;
  title: string;
  description: string | null;
  deadline: string | null; // pre-formatted, e.g. "1 Nov 2025"
  status: TicketStatus;
  raisedBy: string;
  raisedOn: string;
  /** Who it's on, or null when it's on nobody yet. */
  assignedTo: string | null;
  canChange: boolean;
};

export type Person = { id: string; label: string };

export function RaiseTicketButton({ people }: { people: Person[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn" style={{ padding: "10px 20px", fontSize: 13.5 }} onClick={() => setOpen(true)}>
        Raise ticket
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
  const [status, setStatus] = useState<TicketStatus>("UNRESOLVED");
  const [assignedToId, setAssignedToId] = useState("");
  const [err, setErr] = useState("");
  const [pending, startT] = useTransition();

  function submit() {
    setErr("");
    startT(async () => {
      const res = await createTicketAction({ title, description, deadline, status, assignedToId });
      if (!res.ok) { setErr(res.message || "Couldn’t raise the ticket."); return; }
      onClose();
      router.refresh();
    });
  }

  return (
    <div onClick={onClose} style={overlay}>
      <div onClick={(e) => e.stopPropagation()} style={modal}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <h3 style={{ fontSize: 19, margin: 0 }}>Raise ticket</h3>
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
            {people.length === 0 ? (
              <div className="faint" style={{ fontSize: 13, padding: "10px 0" }}>Nobody to assign to yet.</div>
            ) : (
              <select style={fInp} value={assignedToId} onChange={(e) => setAssignedToId(e.target.value)}>
                <option value="">— Nobody —</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
            )}
          </Labeled>
          <Labeled label="Status">
            <select style={fInp} value={status} onChange={(e) => setStatus(e.target.value as TicketStatus)}>
              <option value="UNRESOLVED">Unresolved</option>
              <option value="RESOLVED">Resolved</option>
            </select>
          </Labeled>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 22 }}>
          <button className="btn btn-ghost" onClick={onClose} disabled={pending}>Cancel</button>
          <button className="btn" onClick={submit} disabled={pending}>{pending ? "Raising…" : "Raise ticket"}</button>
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

  function toggle() {
    startT(async () => {
      const res = await setTicketStatusAction(ticket.id, resolved ? "UNRESOLVED" : "RESOLVED");
      if (!res.ok) alert(res.message || "Couldn’t update the ticket.");
      else router.refresh();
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
    <div className="card" style={{ padding: "18px 20px", opacity: resolved ? 0.66 : 1 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 14, flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div className="serif" style={{ fontSize: 17, textDecoration: resolved ? "line-through" : "none" }}>
            {ticket.title}
          </div>
          {ticket.description && (
            <div className="muted serif" style={{ fontSize: 15, marginTop: 6, whiteSpace: "pre-wrap" }}>{ticket.description}</div>
          )}
          <div className="faint" style={{ fontSize: 12.5, marginTop: 8 }}>
            Raised by {ticket.raisedBy} · {ticket.raisedOn}
            {ticket.assignedTo ? ` · Assigned to ${ticket.assignedTo}` : ""}
            {ticket.deadline ? ` · Due ${ticket.deadline}` : ""}
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
          <span className={resolved ? "badge badge-ok" : "badge badge-warn"}>
            {resolved ? "Resolved" : "Unresolved"}
          </span>
          {ticket.canChange && (
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <button
                className="btn btn-ghost"
                style={{ padding: "6px 14px", fontSize: 12.5 }}
                onClick={toggle}
                disabled={pending}
              >
                {resolved ? "Reopen" : "Resolve"}
              </button>
              <button
                onClick={remove}
                disabled={pending}
                title="Delete ticket"
                style={{ background: "none", border: "none", cursor: "pointer", fontFamily: "var(--font-sans)", fontSize: 12.5, fontWeight: 600, color: "var(--faint)", padding: "4px 2px" }}
              >
                Delete
              </button>
            </div>
          )}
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

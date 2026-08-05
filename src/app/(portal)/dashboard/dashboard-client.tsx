"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { assignTaskAction } from "@/app/actions";
import { DatePicker } from "../timeoff/timeoff-client";
import { MultiPicker } from "../sheets/goals-client";

export type PickerOption = { id: string; label: string };

export type TaskStatus = "NOT_STARTED" | "IN_PROGRESS" | "COMPLETE";

export type MyTask = {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  deadline: string | null;
  /** Who put it on your board, when that was someone other than you. */
  assignedBy: string | null;
};

const STATUS_LABEL: Record<TaskStatus, string> = {
  NOT_STARTED: "Not started",
  IN_PROGRESS: "In progress",
  COMPLETE: "Complete",
};

/**
 * The tasks on your own Kanban board. Read-only here — the board itself is one
 * click away and is where status is changed — so this stays a summary rather
 * than a second place to do the same job.
 */
export function MyTasks({ tasks }: { tasks: MyTask[] }) {
  const open = tasks.filter((t) => t.status !== "COMPLETE");
  const done = tasks.filter((t) => t.status === "COMPLETE");

  return (
    <div>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12, marginBottom: 14 }}>
        <span className="faint" style={{ fontSize: 11, letterSpacing: ".16em", textTransform: "uppercase", fontWeight: 700 }}>
          My tasks · {open.length}
        </span>
        <Link href="/kanban" style={{ textDecoration: "none" }}>
          <span className="faint" style={{ fontSize: 12 }}>Open board →</span>
        </Link>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {[...open, ...done].map((t) => <TaskRow key={t.id} task={t} />)}
      </div>
    </div>
  );
}

function TaskRow({ task }: { task: MyTask }) {
  const done = task.status === "COMPLETE";
  return (
    <div
      className="card"
      style={{
        padding: "13px 16px",
        background: done ? "var(--panel)" : "var(--sheet)",
        opacity: done ? 0.9 : 1,
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", gap: 14 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
            <span style={{ fontSize: 15.5, fontWeight: 600, color: "var(--ink)" }}>{task.title}</span>
            {task.deadline && <span className="faint" style={{ fontSize: 12.5 }}>due {task.deadline}</span>}
          </div>
          {task.description && (
            <div className="muted serif" style={{ fontSize: 14, marginTop: 3 }}>{task.description}</div>
          )}
          {task.assignedBy && (
            <div className="faint" style={{ fontSize: 12, marginTop: 8 }}>Task assigned by {task.assignedBy}</div>
          )}
        </div>
        <span
          className="faint"
          style={{ fontSize: 11.5, fontWeight: 600, letterSpacing: ".08em", textTransform: "uppercase", flexShrink: 0, paddingTop: 3 }}
        >
          {STATUS_LABEL[task.status]}
        </span>
      </div>
    </div>
  );
}

/**
 * Assign Task — drops one task onto each chosen person's personal Kanban board.
 * Several people can be picked, since a piece of work often belongs to more than
 * one of them. No space field: goals are the other button's job.
 */
export function AssignTaskButton({ people }: { people: PickerOption[] }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" className="btn" style={{ padding: "10px 20px", fontSize: 13.5 }} onClick={() => setOpen(true)}>
        + Assign Task
      </button>
      {open && <AssignTaskModal people={people} onClose={() => setOpen(false)} />}
    </>
  );
}

function AssignTaskModal({ people, onClose }: { people: PickerOption[]; onClose: () => void }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [deadline, setDeadline] = useState("");
  const [ownerIds, setOwnerIds] = useState<string[]>([]);
  const [err, setErr] = useState("");
  const [pending, startT] = useTransition();

  function submit() {
    setErr("");
    startT(async () => {
      const res = await assignTaskAction({ title, description, deadline, ownerIds });
      if (!res.ok) { setErr(res.message); return; }
      onClose();
      router.refresh();
    });
  }

  return (
    <div onClick={onClose} style={overlay}>
      <div onClick={(e) => e.stopPropagation()} style={modal}>
        <ModalHead title="New task" onClose={onClose} />
        {err && <ErrBox>{err}</ErrBox>}

        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <Labeled label="Task name">
            <input style={fInp} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Draft the Q3 report" autoFocus />
          </Labeled>

          <Labeled label="Description (optional)">
            <textarea
              style={{ ...fInp, minHeight: 70, resize: "vertical", lineHeight: 1.5 }}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short context"
            />
          </Labeled>

          <Labeled label="Deadline (optional)">
            <DatePicker value={deadline} onChange={setDeadline} />
          </Labeled>

          <Labeled label="Owner">
            <MultiPicker
              options={people}
              selected={ownerIds}
              onChange={setOwnerIds}
              empty="No people to assign yet."
              placeholder="Choose people"
            />
          </Labeled>

          <p className="faint" style={{ fontSize: 12, margin: 0, lineHeight: 1.5 }}>
            Each person gets this on their personal Kanban board. To file work into a
            space instead, use <strong>Add Goal</strong>.
          </p>
        </div>

        <ModalFoot onClose={onClose} onSubmit={submit} pending={pending} label="Add task" busy="Adding…" />
      </div>
    </div>
  );
}

// ── shared modal chrome ──

function ModalHead({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
      <h3 style={{ fontSize: 19, margin: 0 }}>{title}</h3>
      <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", fontSize: 15, color: "var(--soft)" }} aria-label="Close">✕</button>
    </div>
  );
}

function ErrBox({ children }: { children: React.ReactNode }) {
  return (
    <div className="badge-err" style={{ display: "block", padding: "9px 12px", borderRadius: 8, fontSize: 13, marginBottom: 14, textTransform: "none", letterSpacing: 0, fontWeight: 400 }}>
      {children}
    </div>
  );
}

function ModalFoot({
  onClose, onSubmit, pending, label, busy,
}: { onClose: () => void; onSubmit: () => void; pending: boolean; label: string; busy: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 22 }}>
      <button className="btn btn-ghost" onClick={onClose} disabled={pending}>Cancel</button>
      <button className="btn" onClick={onSubmit} disabled={pending}>{pending ? busy : label}</button>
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

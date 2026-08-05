"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { assignTaskAction, createGoalAction } from "@/app/actions";
import { DatePicker } from "../timeoff/timeoff-client";
import { GoalsPanel, type GoalItem } from "../sheets/goals-client";

export type PickerOption = { id: string; label: string };

/** A space, plus the members who can be its goal owners. */
export type SpaceOption = PickerOption & { people: string[] };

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
 * Add Goal — files a goal into one space, exactly as the space's own "+ New
 * goal" would. The space is picked first because the Owner list is that space's
 * members; picking an owner is optional. Nothing here touches Kanban boards.
 */
export function AddGoalButton({ spaces }: { spaces: SpaceOption[] }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" className="btn btn-ghost" style={{ padding: "10px 20px", fontSize: 13.5 }} onClick={() => setOpen(true)}>
        + Add Goal
      </button>
      {open && <AddGoalModal spaces={spaces} onClose={() => setOpen(false)} />}
    </>
  );
}

function AddGoalModal({ spaces, onClose }: { spaces: SpaceOption[]; onClose: () => void }) {
  const router = useRouter();
  const [campaignId, setCampaignId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [deadline, setDeadline] = useState("");
  const [owner, setOwner] = useState("");
  const [err, setErr] = useState("");
  const [pending, startT] = useTransition();

  const space = spaces.find((s) => s.id === campaignId) ?? null;

  // Whoever was picked may not belong to the newly chosen space.
  function pickSpace(id: string) {
    setCampaignId(id);
    setOwner("");
  }

  function submit() {
    setErr("");
    if (!campaignId) { setErr("Choose a space for this goal."); return; }
    startT(async () => {
      const res = await createGoalAction(campaignId, {
        title,
        description,
        owner,
        format: "CHECK", // a task-shaped goal is done or it isn't
        target: 1,
        deadline,
      });
      if (!res.ok) { setErr(res.message || "Couldn’t save the goal."); return; }
      onClose();
      router.refresh();
    });
  }

  return (
    <div onClick={onClose} style={overlay}>
      <div onClick={(e) => e.stopPropagation()} style={modal}>
        <ModalHead title="New goal" onClose={onClose} />
        {err && <ErrBox>{err}</ErrBox>}

        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <Labeled label="Space">
            {spaces.length === 0 ? (
              <div className="faint" style={{ fontSize: 13, padding: "10px 0" }}>
                You don’t have access to any spaces.
              </div>
            ) : (
              <select style={fInp} value={campaignId} onChange={(e) => pickSpace(e.target.value)} autoFocus>
                <option value="">— Choose a space —</option>
                {spaces.map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </select>
            )}
          </Labeled>

          <Labeled label="Goal name">
            <input style={fInp} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Draft the Q3 report" />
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

          <Labeled label="Owner (optional)">
            {!space ? (
              <div className="faint" style={{ fontSize: 13, padding: "10px 0" }}>
                Choose a space first — owners are its members.
              </div>
            ) : space.people.length === 0 ? (
              <div className="faint" style={{ fontSize: 13, padding: "10px 0" }}>
                {space.label} has no members to assign.
              </div>
            ) : (
              <select style={fInp} value={owner} onChange={(e) => setOwner(e.target.value)}>
                <option value="">— Unassigned —</option>
                {space.people.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            )}
          </Labeled>

          <p className="faint" style={{ fontSize: 12, margin: 0, lineHeight: 1.5 }}>
            This goes into the space only. To put work on someone’s Kanban board, use
            <strong> Assign Task</strong>.
          </p>
        </div>

        <ModalFoot onClose={onClose} onSubmit={submit} pending={pending} label="Add goal" busy="Adding…" />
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

/**
 * A checkbox list in a dropdown. Native <select multiple> requires modifier-click
 * to pick more than one, which people don't discover.
 */
function MultiPicker({
  options,
  selected,
  onChange,
  placeholder,
  empty,
}: {
  options: PickerOption[];
  selected: string[];
  onChange: (v: string[]) => void;
  placeholder: string;
  empty: string;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const toggle = (id: string) =>
    onChange(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);

  const label = selected.length
    ? options.filter((o) => selected.includes(o.id)).map((o) => o.label).join(", ")
    : placeholder;

  if (options.length === 0) {
    return <div className="faint" style={{ fontSize: 13, padding: "10px 0" }}>{empty}</div>;
  }

  return (
    <div ref={wrapRef} style={{ position: "relative" }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        style={{
          ...fInp,
          textAlign: "left",
          cursor: "pointer",
          color: selected.length ? "var(--ink)" : "var(--faint)",
          display: "flex",
          justifyContent: "space-between",
          gap: 10,
          alignItems: "center",
        }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
        <span style={{ color: "var(--soft)", fontSize: 11 }}>{open ? "▲" : "▼"}</span>
      </button>

      {open && (
        <div
          style={{
            position: "absolute", zIndex: 40, top: "calc(100% + 6px)", left: 0, right: 0,
            background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 10,
            boxShadow: "0 18px 44px rgba(23,21,15,.12)", maxHeight: 220, overflowY: "auto", padding: 6,
          }}
        >
          {options.map((o) => (
            <label
              key={o.id}
              style={{
                display: "flex", alignItems: "center", gap: 10, padding: "8px 10px",
                borderRadius: 7, cursor: "pointer", fontSize: 14,
              }}
            >
              <input type="checkbox" checked={selected.includes(o.id)} onChange={() => toggle(o.id)} />
              <span>{o.label}</span>
            </label>
          ))}
        </div>
      )}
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

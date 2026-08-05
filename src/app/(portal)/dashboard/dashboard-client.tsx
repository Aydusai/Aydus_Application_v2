"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { assignTaskAction } from "@/app/actions";
import { DatePicker } from "../timeoff/timeoff-client";
import { MultiPicker, GoalGroups, type SpaceGoals } from "../sheets/goals-client";
import { Toggle, Empty } from "../toggle";
import { TaskList, type ListTask, type TaskStatus } from "../task-list";

export type PickerOption = { id: string; label: string };

export type { TaskStatus };

export type MyTask = ListTask & { description: string | null };

/** One deadline band. Everything on the Dashboard is sorted into these four. */
export type Bucket = "this" | "past" | "upcoming" | "none";

export type TaskBuckets = Record<Bucket, MyTask[]>;
export type GoalBuckets = Record<Bucket, SpaceGoals[]>;

const BANDS: { key: Bucket; label: string; empty: string }[] = [
  { key: "this", label: "This week", empty: "Nothing is due this week." },
  { key: "past", label: "Previous weeks", empty: "Nothing was due in an earlier week." },
  { key: "upcoming", label: "Upcoming weeks", empty: "Nothing is due in a later week." },
  { key: "none", label: "No deadlines", empty: "Everything has a deadline." },
];

/**
 * What's on your plate, as two folds — Tasks and Goals — each opening onto the
 * same four deadline bands. The bands match All Goals so the two screens read
 * the same way; the Dashboard keeps them flat rather than splitting into
 * individual weeks, since it only ever holds your own work.
 */
export function MyWork({
  tasks,
  goals,
  thisWeekLabel,
}: {
  tasks: TaskBuckets;
  goals: GoalBuckets;
  thisWeekLabel: string;
}) {
  const taskCount = BANDS.reduce((n, b) => n + tasks[b.key].length, 0);
  const goalCount = BANDS.reduce(
    (n, b) => n + goals[b.key].reduce((m, g) => m + g.goals.length, 0),
    0
  );

  if (taskCount === 0 && goalCount === 0) {
    return (
      <div className="card" style={{ padding: "44px 26px", textAlign: "center" }}>
        <p className="serif muted" style={{ fontSize: 17, margin: 0, maxWidth: "46ch", marginInline: "auto" }}>
          Nothing assigned to you yet. Goals naming you as owner and tasks on your
          Kanban board will appear here. Every goal across your spaces lives under
          <strong> Spaces → All goals</strong>.
        </p>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <Toggle title="Tasks" count={taskCount} defaultOpen>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {BANDS.map((b) => (
            <Toggle
              key={b.key}
              title={b.label}
              note={b.key === "this" ? thisWeekLabel : undefined}
              count={tasks[b.key].length}
              nested
            >
              {tasks[b.key].length === 0 ? (
                <Empty>{b.empty}</Empty>
              ) : (
                // Read-only: the board is one click away and is where work changes.
                <TaskList tasks={tasks[b.key]} />
              )}
            </Toggle>
          ))}
        </div>
      </Toggle>

      <Toggle title="Goals" count={goalCount}>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {BANDS.map((b) => (
            <Toggle
              key={b.key}
              title={b.label}
              note={b.key === "this" ? thisWeekLabel : undefined}
              count={goals[b.key].reduce((m, g) => m + g.goals.length, 0)}
              nested
            >
              {goals[b.key].length === 0 ? (
                <Empty>{b.empty}</Empty>
              ) : (
                /* Not reorderable: these are only the goals that name you, and
                   ordering a partial list would shuffle the rest of the space. */
                <GoalGroups groups={goals[b.key]} reorderable={false} />
              )}
            </Toggle>
          ))}
        </div>
      </Toggle>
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

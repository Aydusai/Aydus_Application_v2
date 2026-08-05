"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createDashboardTaskAction } from "@/app/actions";
import { DatePicker } from "../timeoff/timeoff-client";
import { GoalsPanel, type GoalItem } from "../sheets/goals-client";

export type PickerOption = { id: string; label: string };

export type DashboardGroup = {
  campaignId: string;
  name: string;
  href: string;
  people: string[];
  goals: GoalItem[];
};

/**
 * The roll-up itself: one list per space, each reordered on its own so dragging
 * a card here only changes that space's order.
 */
export function GoalGroups({ groups }: { groups: DashboardGroup[] }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 34 }}>
      {groups.map((g) => (
        <GoalsPanel
          key={g.campaignId}
          campaignId={g.campaignId}
          goals={g.goals}
          people={g.people}
          showNew={false}
          header={
            <Link href={g.href} style={{ textDecoration: "none" }} title={`Open ${g.name}`}>
              <span style={{ fontSize: 11, letterSpacing: ".16em", textTransform: "uppercase", fontWeight: 700, color: "var(--soft)" }}>
                {g.name} · {g.goals.length}
              </span>
            </Link>
          }
        />
      ))}
    </div>
  );
}

/**
 * Raise a task and send it wherever it belongs — onto people's personal boards,
 * into spaces as goals, or both at once. Several of each can be picked, since a
 * piece of work often belongs to more than one person or campaign.
 */
export function AddTaskButton({ spaces, people }: { spaces: PickerOption[]; people: PickerOption[] }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" className="btn" style={{ padding: "10px 20px", fontSize: 13.5 }} onClick={() => setOpen(true)}>
        + Add Task/Goal
      </button>
      {open && <AddTaskModal spaces={spaces} people={people} onClose={() => setOpen(false)} />}
    </>
  );
}

function AddTaskModal({
  spaces,
  people,
  onClose,
}: {
  spaces: PickerOption[];
  people: PickerOption[];
  onClose: () => void;
}) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [deadline, setDeadline] = useState("");
  const [campaignIds, setCampaignIds] = useState<string[]>([]);
  const [ownerIds, setOwnerIds] = useState<string[]>([]);
  const [err, setErr] = useState("");
  const [pending, startT] = useTransition();

  function submit() {
    setErr("");
    startT(async () => {
      const res = await createDashboardTaskAction({ title, description, deadline, campaignIds, ownerIds });
      if (!res.ok) { setErr(res.message); return; }
      onClose();
      router.refresh();
    });
  }

  return (
    <div onClick={onClose} style={overlay}>
      <div onClick={(e) => e.stopPropagation()} style={modal}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <h3 style={{ fontSize: 19, margin: 0 }}>New task</h3>
          <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", fontSize: 15, color: "var(--soft)" }} aria-label="Close">✕</button>
        </div>

        {err && (
          <div className="badge-err" style={{ display: "block", padding: "9px 12px", borderRadius: 8, fontSize: 13, marginBottom: 14, textTransform: "none", letterSpacing: 0, fontWeight: 400 }}>
            {err}
          </div>
        )}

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

          <Labeled label="Space">
            <MultiPicker
              options={spaces}
              selected={campaignIds}
              onChange={setCampaignIds}
              empty="You don’t have access to any spaces."
              placeholder="Choose spaces"
            />
          </Labeled>

          <p className="faint" style={{ fontSize: 12, margin: 0, lineHeight: 1.5 }}>
            Pick at least one owner or space. Each person gets this on their personal Kanban
            board; each space gets it as a goal, which also shows on the Dashboard.
          </p>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 22 }}>
          <button className="btn btn-ghost" onClick={onClose} disabled={pending}>Cancel</button>
          <button className="btn" onClick={submit} disabled={pending}>{pending ? "Adding…" : "Add task"}</button>
        </div>
      </div>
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

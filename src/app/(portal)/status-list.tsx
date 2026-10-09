"use client";

import { createContext, useContext, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { saveStatusListAction } from "@/app/actions";
import { PillSelect, TONE, type PillOption, type Tone } from "./pill";
import type { TaskStatus } from "./task-list";

/**
 * The status lists behind the Board's status pills: one for Weekly goals, one
 * for Tasks, each shared by every Board. Every status counts as one of the
 * three task states, so totals and alerts don't need to know the list.
 */
export type StatusScope = "GOAL" | "TASK" | "PRIORITY";
export type StatusItem = { id: string; label: string; tone: string; category: TaskStatus; builtIn: boolean };

const EDIT_STATUSES = "__edit_statuses";
const CATEGORY_LABEL: Record<TaskStatus, string> = { NOT_STARTED: "Not done", IN_PROGRESS: "In progress", COMPLETE: "Done" };

type Ctx = { statuses: StatusItem[]; options: PillOption[]; openEditor: () => void };
const empty: Ctx = { statuses: [], options: [], openEditor: () => {} };
const StatusContext = createContext<Ctx>(empty);
const PriorityContext = createContext<Ctx>(empty);

export const useStatuses = () => useContext(StatusContext);
export const usePriorities = () => useContext(PriorityContext);

/** Provides a list to the pills below it: statuses (GOAL / TASK) or priorities (PRIORITY). */
export function StatusProvider({ scope, statuses, canEdit, children }: {
  scope: StatusScope; statuses: StatusItem[]; canEdit: boolean; children: React.ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const options: PillOption[] = [
    ...statuses.map((st) => ({ value: st.id, label: st.label, tone: (st.tone in TONE ? st.tone : "blue") as Tone })),
    ...(canEdit ? [{ value: EDIT_STATUSES, label: scope === "PRIORITY" ? "Edit priorities…" : "Edit statuses…", tone: "blue" as Tone }] : []),
  ];
  const Context = scope === "PRIORITY" ? PriorityContext : StatusContext;
  return (
    <Context.Provider value={{ statuses, options, openEditor: () => setEditing(true) }}>
      {children}
      {editing && <StatusEditor scope={scope} statuses={statuses} onClose={() => setEditing(false)} />}
    </Context.Provider>
  );
}

function ListPill({ ctx, value, disabled, onChange }: { ctx: Ctx; value: string; disabled?: boolean; onChange: (id: string) => void }) {
  return (
    <PillSelect value={value} options={ctx.options} disabled={disabled}
      onChange={(v) => (v === EDIT_STATUSES ? ctx.openEditor() : onChange(v))} />
  );
}

/** The status pill: the shared list, plus "Edit statuses…" for those who may change it. */
export function StatusPill(props: { value: string; disabled?: boolean; onChange: (id: string) => void }) {
  return <ListPill ctx={useStatuses()} {...props} />;
}

/** Bright dot colours for each pill tone. */
const DOT: Record<string, string> = {
  red: "#d64545", orange: "#e8891c", amber: "#d9a21b", blue: "#2f80c9", green: "#3a9d5d", teal: "#1f9e8a", purple: "#7b5cc4",
};

/**
 * Priority as a row of outlined circles, one per priority (Urgent, High,
 * Normal, Low by default); the chosen one is filled. Hover shows its name.
 */
export function PriorityPill({ value, disabled, onChange }: { value: string; disabled?: boolean; onChange: (id: string) => void }) {
  const { statuses } = usePriorities();
  return (
    <span role="radiogroup" aria-label="Priority" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      {statuses.map((p) => {
        const on = p.id === value;
        const c = DOT[p.tone] ?? DOT.blue;
        return (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={p.label}
            title={p.label}
            disabled={disabled}
            onClick={() => !on && onChange(p.id)}
            style={{
              width: 14, height: 14, borderRadius: "50%", padding: 0, flexShrink: 0,
              border: `2px solid ${c}`, background: on ? c : "transparent",
              cursor: disabled ? "default" : "pointer", opacity: disabled && !on ? 0.45 : 1,
            }}
          />
        );
      })}
    </span>
  );
}

/** A small "Edit" link for a list's column header, for those who may change the list. */
export function EditListLink({ kind }: { kind: "priority" | "status" }) {
  const ctx = kind === "priority" ? usePriorities() : useStatuses();
  if (!ctx.options.some((o) => o.value === EDIT_STATUSES)) return null;
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); ctx.openEditor(); }} title={kind === "priority" ? "Edit priorities" : "Edit statuses"}
      style={{ marginLeft: 6, background: "none", border: 0, padding: 0, cursor: "pointer", color: "var(--faint)", fontSize: 11, letterSpacing: 0, textTransform: "none", fontWeight: 600 }}>
      Edit
    </button>
  );
}

/** Rename, recolour, add or remove statuses. Saved for every Board at once. */
function StatusEditor({ scope, statuses, onClose }: { scope: StatusScope; statuses: StatusItem[]; onClose: () => void }) {
  const router = useRouter();
  type Row = { key: string; id?: string; label: string; tone: string; category: TaskStatus; builtIn: boolean; deleted?: boolean };
  const [rows, setRows] = useState<Row[]>(statuses.map((st) => ({ key: st.id, ...st })));
  const [err, setErr] = useState("");
  const [saving, startSave] = useTransition();
  const set = (key: string, u: Partial<Row>) => setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...u } : r)));
  const noun = scope === "GOAL" ? "Goals" : "Items";
  const isPriority = scope === "PRIORITY";

  function save() {
    setErr("");
    startSave(async () => {
      const res = await saveStatusListAction(scope, rows.map((r) => ({ id: r.id, label: r.label, tone: r.tone, category: r.category, deleted: r.deleted })));
      if (!res.ok) { setErr(res.message || "Couldn't save the statuses."); return; }
      router.refresh();
      onClose();
    });
  }

  const input: React.CSSProperties = { fontFamily: "var(--font-sans)", fontSize: 13.5, padding: "7px 9px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--paper)", color: "var(--ink)", outline: "none" };
  return createPortal(
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 90, background: "rgba(23,21,15,.35)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "min(560px, 100%)", maxHeight: "85vh", overflowY: "auto", background: "var(--sheet)", borderRadius: 14, border: "1px solid var(--line)", boxShadow: "0 24px 60px rgba(23,21,15,.25)", padding: "22px 22px 18px" }}>
        <h2 style={{ margin: "0 0 4px", fontSize: 20, fontWeight: 700 }}>{isPriority ? "Priorities" : scope === "GOAL" ? "Weekly goal statuses" : "Task statuses"}</h2>
        <p className="faint" style={{ margin: "0 0 16px", fontSize: 13 }}>
          {isPriority
            ? "Changes apply to every Board, for both tasks and weekly goals."
            : <>Changes apply to every Board. &ldquo;Counts as&rdquo; decides where a status lands in the Not done / In progress / Done totals.</>}
        </p>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {rows.filter((r) => !r.deleted).map((r) => (
            <div key={r.key} style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <input value={r.label} maxLength={40} onChange={(e) => set(r.key, { label: e.target.value })} placeholder={isPriority ? "Priority name" : "Status name"} style={{ ...input, flex: "1 1 160px", minWidth: 0 }} />
              <div style={{ display: "flex", gap: 4 }} role="radiogroup" aria-label="Colour">
                {(Object.keys(TONE) as Tone[]).map((tn) => (
                  <button key={tn} type="button" title={tn} aria-checked={r.tone === tn} role="radio" onClick={() => set(r.key, { tone: tn })}
                    style={{ width: 20, height: 20, borderRadius: "50%", cursor: "pointer", background: TONE[tn].bg, border: r.tone === tn ? `2px solid ${TONE[tn].fg}` : "1px solid var(--line)" }} />
                ))}
              </div>
              {!isPriority && <select value={r.category} disabled={r.builtIn} onChange={(e) => set(r.key, { category: e.target.value as TaskStatus })}
                title={r.builtIn ? "Built-in statuses always count the same" : "Counts as"} style={{ ...input, padding: "6px 8px" }}>
                {(Object.keys(CATEGORY_LABEL) as TaskStatus[]).map((c) => <option key={c} value={c}>Counts as {CATEGORY_LABEL[c]}</option>)}
              </select>}
              <button type="button" disabled={r.builtIn} onClick={() => (r.id ? set(r.key, { deleted: true }) : setRows((prev) => prev.filter((x) => x.key !== r.key)))}
                title={r.builtIn ? "Built-in ones can be renamed but not removed" : "Remove"}
                style={{ background: "none", border: 0, cursor: r.builtIn ? "default" : "pointer", color: r.builtIn ? "transparent" : "var(--faint)", fontSize: 13, padding: "0 4px" }}>✕</button>
            </div>
          ))}
        </div>
        <button type="button" onClick={() => setRows((prev) => [...prev, { key: `new-${Date.now()}`, label: "", tone: "blue", category: "IN_PROGRESS", builtIn: false }])}
          style={{ marginTop: 12, background: "none", border: 0, cursor: "pointer", fontFamily: "var(--font-sans)", fontSize: 13.5, fontWeight: 600, color: "var(--ink)", padding: 0 }}>
          {isPriority ? "+ Add priority" : "+ Add status"}
        </button>
        {rows.some((r) => r.deleted) && (
          <p className="faint" style={{ fontSize: 12.5, margin: "10px 0 0" }}>
            {isPriority ? "Items on a removed priority go back to Normal." : `${noun} on a removed status go back to the built-in status for what it counted as.`}
          </p>
        )}
        {err && <p style={{ color: "var(--err)", fontSize: 13, margin: "10px 0 0" }}>{err}</p>}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 18 }}>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving} style={{ padding: "8px 16px", fontSize: 13 }}>Cancel</button>
          <button type="button" className="btn" onClick={save} disabled={saving} style={{ padding: "8px 18px", fontSize: 13 }}>{saving ? "Saving…" : "Save"}</button>
        </div>
      </div>
    </div>,
    document.body
  );
}

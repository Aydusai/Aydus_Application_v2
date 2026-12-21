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

const CATEGORY_LABEL: Record<TaskStatus, string> = { NOT_STARTED: "Not done", IN_PROGRESS: "In progress", PARTLY_DONE: "Partly done", COMPLETE: "Done" };

type Ctx = { statuses: StatusItem[]; options: PillOption[]; canEdit: boolean; openEditor: () => void };
const empty: Ctx = { statuses: [], options: [], canEdit: false, openEditor: () => {} };
const StatusContext = createContext<Ctx>(empty);
const PriorityContext = createContext<Ctx>(empty);

export const useStatuses = () => useContext(StatusContext);
export const usePriorities = () => useContext(PriorityContext);

/** Provides a list to the pills below it: statuses (GOAL / TASK) or priorities (PRIORITY). */
export function StatusProvider({ scope, statuses, canEdit, children }: {
  scope: StatusScope; statuses: StatusItem[]; canEdit: boolean; children: React.ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  // The list only; editing opens from the column heading (see ListHeading).
  const options: PillOption[] = statuses.map((st) => ({ value: st.id, label: st.label, tone: (st.tone in TONE ? st.tone : "blue") as Tone }));
  const Context = scope === "PRIORITY" ? PriorityContext : StatusContext;
  return (
    <Context.Provider value={{ statuses, options, canEdit, openEditor: () => setEditing(true) }}>
      {children}
      {editing && <StatusEditor scope={scope} statuses={statuses} onClose={() => setEditing(false)} />}
    </Context.Provider>
  );
}

/** The status pill: the shared list. */
export function StatusPill({ value, disabled, onChange }: { value: string; disabled?: boolean; onChange: (id: string) => void }) {
  return <PillSelect value={value} options={useStatuses().options} disabled={disabled} onChange={onChange} />;
}

/** Bright dot colours for each pill tone. */
const DOT: Record<string, string> = {
  red: "#D1453B", orange: "#E07B00", amber: "#d9a21b", blue: "#2f80c9", green: "#3a9d5d", teal: "#1f9e8a", purple: "#7b5cc4", grey: "#9b968a",
};

/** A small flag; `faint` draws it as a light outline (Normal, so the rest stand out). */
function Flag({ color, faint = false, size = 16, tight = false }: { color: string; faint?: boolean; size?: number; tight?: boolean }) {
  // `tight` keeps the same drawing a touch smaller, for the row badge.
  const ink = faint ? "#94A3B8" : color;
  return (
    <svg width={tight ? 15 : size} height={tight ? 15 : size} viewBox="0 0 24 24" aria-hidden="true" style={{ flexShrink: 0, display: "block" }}>
      <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" fill={faint ? "none" : ink} stroke={ink} strokeWidth="2" strokeLinejoin="round" />
      <path d="M4 22v-7" stroke={ink} strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Priority as one flag in the priority's colour (Normal in the Studio blue). Click it for the list, each with its flag and name.
 */
export function PriorityPill({ value, disabled, onChange, badge = false, label = false }: { value: string; disabled?: boolean; onChange: (id: string) => void; badge?: boolean; /** Flag and name in one button (the task panel). */ label?: boolean }) {
  const { statuses } = usePriorities();
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const current = statuses.find((p) => p.id === value);
  const colorOf = (tone: string) => DOT[tone] ?? DOT.blue;
  const isNormal = (id: string) => id === "prio-normal";
  return (
    <>
      <button
        type="button"
        disabled={disabled}
        title={current ? `Priority: ${current.label}` : "Priority"}
        aria-label={current ? `Priority: ${current.label}` : "Priority"}
        onClick={(e) => {
          e.stopPropagation();
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          setPos({ top: r.bottom + 6, left: Math.max(8, r.left - 8) });
        }}
        className={badge ? "prio-badge" : label ? "prio-pv" : undefined}
        aria-haspopup="menu"
        aria-expanded={!!pos}
        style={badge || label
          ? { cursor: disabled ? "default" : "pointer" }
          : { background: "none", border: 0, padding: "3px 4px", margin: "-3px -4px", borderRadius: 6, cursor: disabled ? "default" : "pointer", display: "inline-flex" }}
      >
        <Flag tight={badge} faint={!current || isNormal(current.id)} color={!current || isNormal(current.id) ? "#94A3B8" : colorOf(current.tone)} />
        {label && (current?.label ?? "Normal")}
      </button>
      {pos && createPortal(
        <div data-new-row-menu data-datepicker-panel onClick={(e) => e.stopPropagation()}>
          <div onClick={() => setPos(null)} style={{ position: "fixed", inset: 0, zIndex: 79 }} />
          <div role="menu" style={{ position: "fixed", top: pos.top, left: pos.left, zIndex: 80, minWidth: 150, background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 10, boxShadow: "0 12px 30px rgba(23,21,15,.14)", animation: "ui-pop-in .18s var(--ease-out)", transformOrigin: "top center", padding: "4px 0" }}>
            {statuses.map((p) => (
              <button
                key={p.id}
                type="button"
                role="menuitemradio"
                aria-checked={p.id === value}
                onClick={() => { setPos(null); if (p.id !== value) onChange(p.id); }}
                style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", background: p.id === value ? "var(--panel)" : "none", border: "none", cursor: "pointer", padding: "8px 14px", fontFamily: "var(--font-sans)", fontSize: 13.5, color: "var(--ink)" }}
              >
                <Flag faint={isNormal(p.id)} color={isNormal(p.id) ? "#94A3B8" : colorOf(p.tone)} />
                {p.label}
              </button>
            ))}
          </div>
        </div>,
        document.body
      )}
    </>
  );
}

/** "Edit columns" entries for the column menu: the lists this viewer may change. */
export function useListEditors(): { label: string; onClick: () => void }[] {
  const statuses = useStatuses();
  const priorities = usePriorities();
  return [
    ...(statuses.canEdit ? [{ label: "Status", onClick: statuses.openEditor }] : []),
    ...(priorities.canEdit ? [{ label: "Priority", onClick: priorities.openEditor }] : []),
  ];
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
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 90, background: "rgba(23,21,15,.35)", animation: "ui-scrim-in .2s ease", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "min(560px, 100%)", maxHeight: "85vh", overflowY: "auto", background: "var(--sheet)", borderRadius: 14, border: "1px solid var(--line)", boxShadow: "0 24px 60px rgba(23,21,15,.25)", animation: "ui-sheet-in .3s var(--ease-out)", padding: "22px 22px 18px" }}>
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
              {(() => {
                // Built-in statuses stay; of the priorities, only Normal does.
                const fixed = isPriority ? r.id === "prio-normal" : r.builtIn;
                return (
                  <button type="button" disabled={fixed} onClick={() => (r.id ? set(r.key, { deleted: true }) : setRows((prev) => prev.filter((x) => x.key !== r.key)))}
                    title={fixed ? (isPriority ? "Normal is the default and can't be removed" : "Built-in ones can be renamed but not removed") : "Remove"}
                    style={{ background: "none", border: 0, cursor: fixed ? "default" : "pointer", color: fixed ? "transparent" : "var(--faint)", fontSize: 13, padding: "0 4px" }}>✕</button>
                );
              })()}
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

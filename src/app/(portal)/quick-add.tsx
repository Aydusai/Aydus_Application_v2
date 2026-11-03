"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { assignTaskAction, addToSpaceAction } from "@/app/actions";
import { RangePanel, fmtDay } from "./date-range";

export type QuickPerson = { id: string; name: string };
export type QuickSpace = { id: string; name: string };

/**
 * Add task, from anywhere: a name, dates, and who it's for. A person (or a
 * few) get it on their Board as a task or weekly goal; a space gets it as a
 * goal. Enter adds it.
 */
export function QuickAdd({ me, people, spaces, initialOwnerId, initialSpaceId, onClose: close }: {
  me: QuickPerson; people: QuickPerson[]; spaces: QuickSpace[];
  /** Opened from someone's Board: they're picked to start with. */
  initialOwnerId?: string | null;
  /** Opened from a space: that space is picked to start with. */
  initialSpaceId?: string | null;
  onClose: () => void;
}) {
  // Play the closing animation, then unmount.
  const [closing, setClosing] = useState(false);
  const onClose = () => {
    if (closing) return;
    setClosing(true);
    setTimeout(close, window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 190);
  };
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [ownerIds, setOwnerIds] = useState<string[]>(initialSpaceId ? [] : [initialOwnerId || me.id]);
  const [spaceId, setSpaceId] = useState<string | null>(initialSpaceId ?? null);
  const [kind, setKind] = useState<"TASK" | "GOAL">("TASK");
  const [dates, setDates] = useState(false);
  const [assign, setAssign] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");
  const [pending, startT] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);
  const dateBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !dates && !assign) onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [dates, assign]); // eslint-disable-line react-hooks/exhaustive-deps

  const everyone = useMemo(() => [me, ...people.filter((p) => p.id !== me.id)], [me, people]);
  const nameOf = (id: string) => everyone.find((p) => p.id === id)?.name ?? "Someone";
  const target = spaceId
    ? spaces.find((s) => s.id === spaceId)?.name ?? "Space"
    : ownerIds.length === 0 ? "Choose who" : ownerIds.length === 1 ? (ownerIds[0] === me.id ? "Me" : nameOf(ownerIds[0])) : `${ownerIds.length} people`;
  const dateLabel = start && end ? `${fmtDay(start)} - ${fmtDay(end)}` : end ? `Due ${fmtDay(end)}` : start ? `From ${fmtDay(start)}` : "Dates";

  function submit() {
    const name = title.trim();
    if (!name || pending) return;
    if (!start && !end) { setErr("Pick a start date or an end date."); setDates(true); return; }
    if (!spaceId && ownerIds.length === 0) { setErr("Choose who it's for."); setAssign(true); return; }
    setErr("");
    startT(async () => {
      const res = spaceId
        ? await addToSpaceAction(spaceId, { title: name, description: desc.trim(), start, end, kind })
        : await assignTaskAction({ title: name, deadline: end, startDate: start, ownerIds, kind, description: desc.trim() });
      if (!res.ok) { setErr(res.message || "Couldn't add that."); return; }
      setDone(`Added “${name}” to ${spaceId ? target : ownerIds.length === 1 && ownerIds[0] === me.id ? "your Board" : target === "Me" ? "your Board" : `${target}'s Board`}.`);
      setTitle("");
      setDesc("");
      router.refresh();
      inputRef.current?.focus();
    });
  }

  return (
    <div onClick={onClose} className={`qa-scrim${closing ? " is-closing" : ""}`}>
      <div role="dialog" aria-modal="true" aria-label="Add task or goal" onClick={(e) => e.stopPropagation()} className="qa-box">
        <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <div className="qa-line">
            <span aria-hidden="true" className="qa-plus">+</span>
            <input ref={inputRef} autoComplete="off" spellCheck={false} data-1p-ignore autoFocus value={title} onChange={(e) => { setTitle(e.target.value); setDone(""); }} placeholder="Task name, e.g. Call the supplier tomorrow morning" aria-label="Task name" maxLength={300} />
            <button type="submit" className="qa-go" aria-label="Add" title="Add (Enter)" disabled={pending || !title.trim()}>
              <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
            </button>
          </div>
          <textarea className="qa-desc" value={desc} onChange={(e) => setDesc(e.target.value)} rows={2}
            placeholder="Description (optional)" aria-label="Description" maxLength={2000}
            autoComplete="off" spellCheck
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(); } }} />
          <div className="qa-chips">
            <button ref={dateBtn} type="button" className={`qa-chip${start || end ? " is-set" : ""}`} onClick={() => setDates(true)}>
              <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
              {dateLabel}
            </button>
            <span style={{ position: "relative" }}>
              <button type="button" className={`qa-chip${spaceId || ownerIds.length ? " is-set" : ""}`} onClick={() => setAssign((v) => !v)} aria-expanded={assign}>
                <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg>
                {target}
                <svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="m6 9 6 6 6-6" /></svg>
              </button>
              {assign && (
                <AssignMenu
                  me={me} people={everyone} spaces={spaces} ownerIds={ownerIds} spaceId={spaceId}
                  onPeople={(ids) => { setOwnerIds(ids); setSpaceId(null); }}
                  onSpace={(id) => { setSpaceId(id); setOwnerIds([]); setAssign(false); }}
                  onClose={() => { setAssign(false); inputRef.current?.focus(); }}
                />
              )}
            </span>
            {(
              <span className="qa-kind" role="radiogroup" aria-label="Type">
                {(["TASK", "GOAL"] as const).map((k) => (
                  <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}>{k === "TASK" ? "Task" : "Weekly goal"}</button>
                ))}
              </span>
            )}
            <span className="qa-hint">Enter to add · Esc to close</span>
          </div>
          {(err || done) && <div className={err ? "qa-msg is-err" : "qa-msg"}>{err || done}</div>}
        </form>
        {dates && (
          <RangePanel anchor={dateBtn.current} side={start ? "end" : "start"} start={start} end={end}
            onClose={(s, e) => { setStart(s); setEnd(e); setDates(false); setErr(""); inputRef.current?.focus(); }} />
        )}
      </div>
    </div>
  );
}

function AssignMenu({ me, people, spaces, ownerIds, spaceId, onPeople, onSpace, onClose }: {
  me: QuickPerson; people: QuickPerson[]; spaces: QuickSpace[]; ownerIds: string[]; spaceId: string | null;
  onPeople: (ids: string[]) => void; onSpace: (id: string) => void; onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const [hi, setHi] = useState(0);
  const query = q.trim().toLowerCase();
  const rows = [
    ...people.filter((p) => !query || p.name.toLowerCase().includes(query)).map((p) => ({ kind: "person" as const, id: p.id, name: p.id === me.id ? `${p.name} (me)` : p.name })),
    ...spaces.filter((s) => !query || s.name.toLowerCase().includes(query)).map((s) => ({ kind: "space" as const, id: s.id, name: s.name })),
  ];
  const pick = (r: (typeof rows)[number]) => {
    if (r.kind === "space") { onSpace(r.id); return; }
    onPeople(ownerIds.includes(r.id) ? ownerIds.filter((x) => x !== r.id) : [...ownerIds, r.id]);
  };
  return (
    <>
      <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 1 }} />
      <div className="qa-menu" role="listbox" aria-label="Assign to">
        <input autoComplete="off" autoCorrect="off" spellCheck={false} data-1p-ignore data-lpignore="true" autoFocus value={q} onChange={(e) => { setQ(e.target.value); setHi(0); }} placeholder="Search people or spaces" className="studio-input" style={{ borderRadius: 999, minHeight: 38 }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setHi((i) => Math.min(rows.length - 1, i + 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setHi((i) => Math.max(0, i - 1)); }
            else if (e.key === "Enter") { e.preventDefault(); if (rows[hi]) pick(rows[hi]); if (rows.length === 1 || rows[hi]?.kind === "space") onClose(); }
            else if (e.key === "Escape") { e.preventDefault(); onClose(); }
          }} />
        <div className="studio-scroll" style={{ maxHeight: 260, overflowY: "auto", marginTop: 6 }}>
          {rows.length === 0 && <div style={{ padding: "10px 12px", fontSize: 13.5, color: "var(--studio-soft)" }}>No one matches.</div>}
          {rows.map((r, i) => {
            const first = i === 0 || rows[i - 1].kind !== r.kind;
            const on = r.kind === "space" ? spaceId === r.id : ownerIds.includes(r.id);
            return (
              <div key={`${r.kind}-${r.id}`}>
                {first && <div className="qa-menu-head">{r.kind === "person" ? "People - goes on their Board" : "Spaces - added as a goal"}</div>}
                <button type="button" role="option" aria-selected={on} onMouseEnter={() => setHi(i)} onClick={() => pick(r)} className={`qa-menu-row${i === hi ? " is-hi" : ""}`}>
                  <span aria-hidden="true" className={`qa-check${on ? " is-on" : ""}${r.kind === "space" ? " is-round" : ""}`}>{on ? "✓" : ""}</span>
                  {r.name}
                </button>
              </div>
            );
          })}
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 6 }}>
          <button type="button" className="range-done" onClick={onClose}>Done</button>
        </div>
      </div>
    </>
  );
}

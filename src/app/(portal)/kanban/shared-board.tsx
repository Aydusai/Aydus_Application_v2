"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { RangePanel } from "../date-range";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  addTaskAction, moveTaskAction, setTaskDeadlineAction, setTaskStartDateAction,
  setTaskPriorityAction, setTaskAssigneesAction, deleteTaskAction,
} from "@/app/actions";
import { PersonAvatar } from "../avatar";
import { TONE, type Tone } from "../pill";
import type { StatusItem } from "../status-list";
import { ConfirmDialog } from "../confirm";
import { TaskDetailModal, BoardSwitcher, type BoardTask, type TaskStatus } from "./kanban-client";

/**
 * A shared board: three counts, then one table of Task, Start date, Deadline
 * and Assignee. The flag sets priority, the circle moves the task along, and
 * clicking a name shows only that person's tasks.
 */
type Member = { id: string; name: string };

const STATE_LABEL: Record<TaskStatus, string> = { NOT_STARTED: "Not started", IN_PROGRESS: "In progress", PARTLY_DONE: "Partly done", COMPLETE: "Complete" };
const STATUS_ORDER: TaskStatus[] = ["NOT_STARTED", "IN_PROGRESS", "PARTLY_DONE", "COMPLETE"];

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (iso: string | null | undefined) => {
  if (!iso) return null;
  const [, m, d] = iso.split("-").map(Number);
  return m && d ? `${d} ${MON[m - 1]}` : null;
};
const todayISO = () => {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
};

function StateIcon({ status }: { status: TaskStatus }) {
  if (status === "COMPLETE") return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#16A34A" /><path d="m7.5 12.5 3 3 6-6" fill="none" stroke="#fff" strokeWidth="2" /></svg>
  );
  if (status === "PARTLY_DONE") return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="#7F56D9" strokeWidth="2" /><path d="M12 3a9 9 0 1 1-9 9h9z" fill="#7F56D9" /></svg>
  );
  if (status === "IN_PROGRESS") return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="#7F56D9" strokeWidth="2" /><path d="M12 3a9 9 0 0 1 0 18z" fill="#7F56D9" /></svg>
  );
  return <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="#94A3B8" strokeWidth="2" /></svg>;
}

const FLAG = "M5 21V4M5 4h11l-2 4 2 4H5";
const toneFg = (tone: string | undefined) => (tone && tone in TONE ? TONE[tone as Tone].fg : "#64748B");

type GroupKey = "ns" | "ip" | "done";
const byDeadline = (dir: 1 | -1) => (a: BoardTask, b: BoardTask) => {
  if (!a.deadlineISO && !b.deadlineISO) return 0;
  if (!a.deadlineISO) return 1;
  if (!b.deadlineISO) return -1;
  return a.deadlineISO < b.deadlineISO ? -dir : a.deadlineISO > b.deadlineISO ? dir : 0;
};
/** Grouped view order: what's waiting first, then what's moving, then what's done (newest first). */
const GROUPS: { key: GroupKey; label: string; dot: string; tint: string; fg: string; match: (t: BoardTask) => boolean; sort: (a: BoardTask, b: BoardTask) => number }[] = [
  { key: "ns", label: "Not started", dot: "#94A3B8", tint: "#F1F5F9", fg: "#334155", match: (t) => t.status === "NOT_STARTED", sort: byDeadline(1) },
  { key: "ip", label: "In Progress", dot: "#7F56D9", tint: "#F4EBFF", fg: "#53389E", match: (t) => t.status === "IN_PROGRESS" || t.status === "PARTLY_DONE", sort: byDeadline(1) },
  { key: "done", label: "Complete", dot: "#16A34A", tint: "#ECFDF3", fg: "#067647", match: (t) => t.status === "COMPLETE", sort: byDeadline(-1) },
];

export function SharedBoard({
  boardId, boardName, canEdit, tasks: incoming, switcher = null, priorities = [], members = [], grouped = false,
}: {
  boardId: string;
  boardName: string;
  canEdit: boolean;
  tasks: BoardTask[];
  switcher?: { id: string; label: string; href: string }[] | null;
  priorities?: StatusItem[];
  members?: Member[];
  /** Team boards: one collapsible section per status (Not started, In Progress, Complete) instead of one table. */
  grouped?: boolean;
}) {
  const router = useRouter();
  const [, startT] = useTransition();
  const [tasks, setTasks] = useState<BoardTask[]>(incoming);
  const [detail, setDetail] = useState<BoardTask | null>(null);
  const [confirming, setConfirming] = useState<BoardTask | null>(null);
  const [who, setWho] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  // Grouped view: which status sections are folded. Complete starts folded (it's the long one).
  const [folded, setFolded] = useState<Record<GroupKey, boolean>>({ ns: false, ip: false, done: true });
  useEffect(() => {
    try { const v = JSON.parse(localStorage.getItem(`sb-folded:${boardId}`) || "null"); if (v && typeof v === "object") setFolded((f) => ({ ...f, ...v })); } catch { /* storage unavailable */ }
  }, [boardId]);
  function toggleGroup(k: GroupKey) {
    setFolded((f) => {
      const next = { ...f, [k]: !f[k] };
      try { localStorage.setItem(`sb-folded:${boardId}`, JSON.stringify(next)); } catch { /* storage unavailable */ }
      return next;
    });
  }
  const [menu, setMenu] = useState<{ kind: "priority" | "assignee" | "status"; id: string; at: DOMRect } | null>(null);

  const sig = incoming.map((t) => `${t.id}:${t.status}:${t.title}:${t.deadlineISO}:${t.startDateISO}:${t.priorityId}:${(t.assignees ?? []).map((a) => a.id).join(",")}:${t.description}`).join("|");
  useEffect(() => { setTasks(incoming); }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps

  const patch = (id: string, u: Partial<BoardTask>) => setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, ...u } : t)));
  function save(fn: () => Promise<{ ok: boolean; message?: string }>) {
    startT(async () => {
      const res = await fn();
      if (!res.ok) { setTasks(incoming); alert(res.message || "Couldn't save that."); }
      router.refresh();
    });
  }
  const may = (t: BoardTask) => (canEdit || !!t.editable) && !t.isTicket;

  const counts = {
    ns: tasks.filter((t) => t.status === "NOT_STARTED").length,
    ip: tasks.filter((t) => t.status === "IN_PROGRESS" || t.status === "PARTLY_DONE").length,
    done: tasks.filter((t) => t.status === "COMPLETE").length,
  };
  const q = query.trim().toLowerCase();
  const shown = tasks.filter((t) =>
    (!who || (t.assignees ?? []).some((a) => a.id === who)) && (!q || t.title.toLowerCase().includes(q)));
  const whoName = who ? (members.find((m) => m.id === who)?.name ?? tasks.flatMap((t) => t.assignees ?? []).find((a) => a.id === who)?.name) : null;
  const today = todayISO();

  function setStatus(t: BoardTask, next: TaskStatus) {
    if (next === t.status) return;
    patch(t.id, { status: next, goalStatusId: undefined });
    save(() => moveTaskAction(t.id, next));
  }
  function pickDate(t: BoardTask, which: "start" | "end", v: string) {
    if (which === "start") { patch(t.id, { startDateISO: v || null }); save(() => setTaskStartDateAction(t.id, v)); }
    else { patch(t.id, { deadlineISO: v || null, deadline: short(v) }); save(() => setTaskDeadlineAction(t.id, v)); }
  }

  function row(t: BoardTask) {
                  const edit = may(t);
                  const pr = priorities.find((p) => p.id === t.priorityId);
                  const done = t.status === "COMPLETE";
                  const late = !done && !!t.deadlineISO && t.deadlineISO < today;
                  const a = (t.assignees ?? [])[0];
                  return (
                    <tr key={t.id}>
                      <td>
                        <span className={`sb-task${done ? " is-done" : ""}`}>
                          <span className="sb-anchor">
                            <button type="button" className="sb-icon" disabled={!edit}
                              aria-label={pr ? `Priority: ${pr.label}` : "Set priority"} title={pr ? pr.label : "Set priority"}
                              style={{ color: pr ? toneFg(pr.tone) : "#64748B" }}
                              onClick={(e) => setMenu(menu?.id === t.id && menu.kind === "priority" ? null : { kind: "priority", id: t.id, at: e.currentTarget.getBoundingClientRect() })}>
                              <svg width="16" height="16" viewBox="0 0 24 24" fill={pr ? "currentColor" : "none"} fillOpacity={pr ? 0.18 : 0} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={FLAG} /></svg>
                            </button>
                            {menu?.kind === "priority" && menu.id === t.id && (
                              <Menu at={menu.at} onClose={() => setMenu(null)}>
                                {priorities.map((p) => (
                                  <button key={p.id} type="button" className={`sb-menu-item${p.id === t.priorityId ? " is-on" : ""}`}
                                    onClick={() => { setMenu(null); patch(t.id, { priorityId: p.id }); save(() => setTaskPriorityAction(t.id, p.id)); }}>
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={toneFg(p.tone)} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={FLAG} /></svg>
                                    {p.label}
                                  </button>
                                ))}
                                {priorities.length === 0 && <span className="sb-menu-empty">No priorities yet.</span>}
                              </Menu>
                            )}
                          </span>
                          <span className="sb-anchor">
                            <button type="button" className="sb-icon" disabled={!edit} aria-label={`Status: ${STATE_LABEL[t.status]}`} aria-haspopup="menu"
                              aria-expanded={menu?.kind === "status" && menu.id === t.id} title={edit ? `${STATE_LABEL[t.status]}. Click to change.` : STATE_LABEL[t.status]}
                              onClick={(e) => setMenu(menu?.id === t.id && menu.kind === "status" ? null : { kind: "status", id: t.id, at: e.currentTarget.getBoundingClientRect() })}>
                              <StateIcon status={t.status} />
                            </button>
                            {menu?.kind === "status" && menu.id === t.id && (
                              <Menu at={menu.at} onClose={() => setMenu(null)}>
                                {STATUS_ORDER.map((st) => (
                                  <button key={st} type="button" role="menuitemradio" aria-checked={st === t.status} className={`sb-menu-item${st === t.status ? " is-on" : ""}`}
                                    onClick={() => { setMenu(null); setStatus(t, st); }}>
                                    <StateIcon status={st} />{STATE_LABEL[st]}
                                  </button>
                                ))}
                              </Menu>
                            )}
                          </span>
                          <button type="button" className="sb-title" onClick={() => setDetail(t)}>{t.title}</button>
                        </span>
                      </td>
                      <td><DateCell iso={t.startDateISO ?? null} edit={edit} label="Start date" onPick={(v) => pickDate(t, "start", v)} /></td>
                      <td><DateCell iso={t.deadlineISO} edit={edit} late={late} label="Deadline" onPick={(v) => pickDate(t, "end", v)} /></td>
                      <td>
                        <span className="sb-who-cell">
                          {a ? (
                            <>
                              <PersonAvatar name={a.name} userId={a.id} size={28} />
                              <button type="button" className="sb-who" title={`Show ${a.name}'s tasks`} onClick={() => setWho(who === a.id ? null : a.id)}>{a.name}</button>
                              {(t.assignees?.length ?? 0) > 1 && <span className="sb-more">+{t.assignees!.length - 1}</span>}
                            </>
                          ) : (
                            <span className="sb-none">Unassigned</span>
                          )}
                          {edit && members.length > 0 && (
                            <span className="sb-anchor">
                              <button type="button" className="sb-icon sb-assign" aria-label="Change assignee" title="Change assignee"
                                onClick={(e) => setMenu(menu?.id === t.id && menu.kind === "assignee" ? null : { kind: "assignee", id: t.id, at: e.currentTarget.getBoundingClientRect() })}>
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                              </button>
                              {menu?.kind === "assignee" && menu.id === t.id && (
                                <Menu at={menu.at} onClose={() => setMenu(null)} right>
                                  {members.map((m) => (
                                    <button key={m.id} type="button" className={`sb-menu-item${a?.id === m.id ? " is-on" : ""}`}
                                      onClick={() => { setMenu(null); patch(t.id, { assignees: [m] }); save(() => setTaskAssigneesAction(t.id, [m.id])); }}>
                                      <PersonAvatar name={m.name} userId={m.id} size={20} />{m.name}
                                    </button>
                                  ))}
                                  {a && (
                                    <button type="button" className="sb-menu-item sb-menu-clear"
                                      onClick={() => { setMenu(null); patch(t.id, { assignees: [] }); save(() => setTaskAssigneesAction(t.id, [])); }}>
                                      Unassign
                                    </button>
                                  )}
                                </Menu>
                              )}
                            </span>
                          )}
                        </span>
                      </td>
                    </tr>
                  );
  }

  return (
    <div className="pg">
      <header className="pg-head">
        <div style={{ minWidth: 0 }}>
          {switcher && switcher.length > 1
            ? <div className="sb-switch"><BoardSwitcher title={boardName} boards={switcher} currentId={boardId} /></div>
            : <h1 className="pg-title">{boardName}</h1>}
        </div>
        <div className="sb-tools">
          {searchOpen && (
            <label className="sb-search">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search tasks" aria-label="Search tasks"
                onKeyDown={(e) => { if (e.key === "Escape") { setQuery(""); setSearchOpen(false); } }} />
            </label>
          )}
          <button type="button" className={`pg-btn${searchOpen ? " is-on" : ""}`} aria-label="Search board"
            onClick={() => { if (searchOpen) setQuery(""); setSearchOpen((v) => !v); }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          </button>
          {canEdit && (
            <button type="button" className="pg-btn primary" onClick={() => setAdding(true)}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
              New task
            </button>
          )}
        </div>
      </header>

      <div className="pg-body">
        <div className="sb-counts">
          {[
            { label: "Not started", n: counts.ns, dot: "#94A3B8" },
            { label: "In Progress", n: counts.ip, dot: "#7F56D9" },
            { label: "Complete", n: counts.done, dot: "#16A34A" },
          ].map((c, i) => grouped ? (
            <button key={c.label} type="button" className="sb-count sbg-count" title={`Go to ${c.label}`}
              onClick={() => { const k = GROUPS[i].key; if (folded[k]) toggleGroup(k); document.getElementById(`sbg-${k}`)?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>
              <span className="sb-dot" style={{ background: c.dot }} />
              <span className="sb-count-label">{c.label}</span>
              <span className="sb-count-n">{c.n}</span>
            </button>
          ) : (
            <div key={c.label} className="sb-count">
              <span className="sb-dot" style={{ background: c.dot }} />
              <span className="sb-count-label">{c.label}</span>
              <span className="sb-count-n">{c.n}</span>
            </div>
          ))}
        </div>

        {whoName && (
          <div className="sb-filter">
            Showing {whoName}&apos;s tasks
            <button type="button" className="sb-clear" onClick={() => setWho(null)}>Show everyone</button>
          </div>
        )}

        {grouped ? GROUPS.map((g) => {
          const list = shown.filter(g.match).sort(g.sort);
          const isFolded = folded[g.key];
          return (
            <section key={g.key} id={`sbg-${g.key}`} className={`pg-card sbg-card${isFolded ? " is-folded" : ""}`}>
              <button type="button" className="sbg-head" aria-expanded={!isFolded} aria-controls={`sbg-body-${g.key}`} onClick={() => toggleGroup(g.key)}>
                <svg className="sbg-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                <span className="sbg-pill" style={{ background: g.tint, color: g.fg }}>
                  <span className="sb-dot" style={{ background: g.dot }} />
                  {g.label}
                </span>
                <span className="sbg-n">{list.length} {list.length === 1 ? "task" : "tasks"}</span>
              </button>
              {!isFolded && (
                <div id={`sbg-body-${g.key}`} className="sb-scroll">
                  <table className="sb-t">
                    <thead>
                      <tr>
                        <th scope="col" style={{ width: "56%" }}>Task</th>
                        <th scope="col" style={{ width: "11%" }}>Start date</th>
                        <th scope="col" style={{ width: "11%" }}>Deadline</th>
                        <th scope="col" style={{ width: "22%" }}>Assignee</th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.map(row)}
                      {list.length === 0 && (
                        <tr><td colSpan={4} className="sb-empty">{q || who ? "No task matches." : "Nothing here."}</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          );
        }) : (
        <section className="pg-card">
          <div className="sb-scroll">
            <table className="sb-t">
              <thead>
                <tr>
                  <th scope="col" style={{ width: "56%" }}>Task</th>
                  <th scope="col" style={{ width: "11%" }}>Start date</th>
                  <th scope="col" style={{ width: "11%" }}>Deadline</th>
                  <th scope="col" style={{ width: "22%" }}>Assignee</th>
                </tr>
              </thead>
              <tbody>
                {shown.map(row)}
                {shown.length === 0 && !adding && (
                  <tr><td colSpan={4} className="sb-empty">{q || who ? "No task matches." : "No tasks yet."}</td></tr>
                )}
                {adding && canEdit && (
                  <AddRow onCancel={() => setAdding(false)} onAdd={async (title) => {
                    const res = await addTaskAction(boardId, title, "NOT_STARTED");
                    if (!res.ok) { alert(res.message || "Couldn't add that task."); return false; }
                    router.refresh();
                    return true;
                  }} />
                )}
              </tbody>
            </table>
          </div>
          {canEdit && !adding && (
            <div className="sb-foot"><button type="button" className="sb-add" onClick={() => setAdding(true)}>+ New task</button></div>
          )}
        </section>
        )}
      </div>

      {detail && (
        <TaskDetailModal
          task={detail}
          canEdit={may(detail)}
          onClose={() => setDetail(null)}
          onUpdate={(id, u) => { patch(id, u); setDetail((d) => (d && d.id === id ? { ...d, ...u } : d)); }}
          onDelete={may(detail) ? () => { setConfirming(detail); setDetail(null); } : undefined}
        />
      )}
      {confirming && (
        <ConfirmDialog title="Delete this task?" body={<>&ldquo;{confirming.title}&rdquo; will be removed.</>}
          confirmLabel="Delete task" onCancel={() => setConfirming(null)}
          onConfirm={() => {
            const id = confirming.id;
            setConfirming(null);
            setTasks((prev) => prev.filter((t) => t.id !== id));
            save(() => deleteTaskAction(id));
          }} />
      )}
    </div>
  );
}

function Menu({ children, onClose, at, right = false }: { children: React.ReactNode; onClose: () => void; at: DOMRect; right?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    window.addEventListener("scroll", onClose, true);
    window.addEventListener("resize", onClose);
    return () => { window.removeEventListener("keydown", k); window.removeEventListener("scroll", onClose, true); window.removeEventListener("resize", onClose); };
  }, [onClose]);
  // Fixed to the page so the table's edges don't cut it off; opens upward near the bottom.
  const below = window.innerHeight - at.bottom > 240;
  const style: React.CSSProperties = {
    ...(below ? { top: at.bottom + 6 } : { bottom: window.innerHeight - at.top + 6 }),
    ...(right ? { right: Math.max(8, window.innerWidth - at.right - 6) } : { left: Math.max(8, at.left - 6) }),
  };
  return createPortal(
    <>
      <div className="sb-menu-scrim" onClick={onClose} />
      <div className="sb-menu" role="menu" style={style}>{children}</div>
    </>,
    document.body,
  );
}

function DateCell({ iso, edit, late = false, label, onPick }: { iso: string | null; edit: boolean; late?: boolean; label: string; onPick: (v: string) => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const text = short(iso);
  const body = text
    ? <span className={late ? "sb-late" : undefined}>{late && <span className="sb-late-dot" />}{text}</span>
    : <span className="sb-none">{edit ? "Add" : "None"}</span>;
  if (!edit) return body;
  return (
    <span className="sb-date">
      <button ref={ref} type="button" className="sb-date-btn" aria-label={`${label}: ${text ?? "none"}`} aria-expanded={open}
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}>
        {body}
      </button>
      {open && (
        <RangePanel anchor={ref.current} side="end" single start="" end={iso ?? ""}
          onClose={(_s, v) => { setOpen(false); if (v !== (iso ?? "")) onPick(v); }} />
      )}
    </span>
  );
}

function AddRow({ onAdd, onCancel }: { onAdd: (title: string) => Promise<boolean>; onCancel: () => void }) {
  const [v, setV] = useState("");
  const [busy, setBusy] = useState(false);
  async function go() {
    const t = v.trim();
    if (!t || busy) return;
    setBusy(true);
    const ok = await onAdd(t);
    setBusy(false);
    if (ok) setV("");
  }
  return (
    <tr className="sb-addrow">
      <td colSpan={4}>
        <span className="sb-task">
          <StateIcon status="NOT_STARTED" />
          <input autoFocus className="sb-add-input" value={v} disabled={busy} placeholder="Task name, then Enter" aria-label="New task name"
            onChange={(e) => setV(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") go(); if (e.key === "Escape") onCancel(); }} />
          <button type="button" className="pg-btn primary" disabled={!v.trim() || busy} onClick={go}>Add</button>
          <button type="button" className="pg-btn" onClick={onCancel}>Cancel</button>
        </span>
      </td>
    </tr>
  );
}

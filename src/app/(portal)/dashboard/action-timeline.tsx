"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { moveTaskAction, setTicketStatusAction } from "@/app/actions";
import { PersonAvatar } from "../avatar";

type Status = "NOT_STARTED" | "IN_PROGRESS" | "PARTLY_DONE" | "COMPLETE";

export type TimelineItem = {
  id: string;
  title: string;
  kind: "WG" | "T" | "TK";
  dueISO: string | null;
  group: "overdue" | "today" | "week" | "later";
  status: Status;
  /** Where clicking the title goes; null when this viewer can't open it. */
  href: string | null;
  /** This viewer may change its status from here. */
  canSet: boolean;
  /** Whose it is, on the Team view. */
  who?: string;
  /** Their user id, for their photo. */
  whoId?: string;
};

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const KIND: Record<TimelineItem["kind"], { label: string; cls: string }> = {
  // Older weekly goals read as tasks now: everything on a Board is a task.
  WG: { label: "Task", cls: "wg" },
  T: { label: "Task", cls: "t" },
  TK: { label: "Ticket", cls: "tk" },
};
const STATUS_LABEL: Record<Status, string> = { NOT_STARTED: "To do", IN_PROGRESS: "In progress", PARTLY_DONE: "Partly done", COMPLETE: "Complete" };
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY = 86400000;

/**
 * Action items in groups: everything overdue first, then today and the
 * rest of the week, with later work a click away. The circle on
 * each row sets its status; a row ticked Complete stays (struck through)
 * until the page is next opened.
 */
export function ActionTimeline({ items, todayISO, team }: { items: TimelineItem[]; todayISO: string; team: TimelineItem[] | null }) {
  const [view, setView] = useState<"you" | "team">("you");
  const [later, setLater] = useState(false);
  const source = view === "team" && team ? team : items;

  // Status changes made here, kept on screen even after the server list drops them.
  const [local, setLocal] = useState<Map<string, TimelineItem>>(new Map());
  const router = useRouter();
  const [, startT] = useTransition();
  const setStatus = (it: TimelineItem, status: Status) => {
    const prev = local.get(it.id) ?? it;
    setLocal((m) => new Map(m).set(it.id, { ...prev, status }));
    startT(async () => {
      const res = it.kind === "TK"
        ? await setTicketStatusAction(it.id, status === "COMPLETE" ? "RESOLVED" : "UNRESOLVED")
        : await moveTaskAction(it.id, status);
      if (!res.ok) {
        setLocal((m) => new Map(m).set(it.id, prev));
        alert(res.message || "Couldn't change that.");
        return;
      }
      router.refresh();
    });
  };

  const merged = [...source.map((i) => local.get(i.id) ?? i)];
  for (const [id, it] of local) if (!source.some((i) => i.id === id) && (view === "team") === !!it.who) merged.push(it);

  const byDue = (a: TimelineItem, b: TimelineItem) => (a.dueISO ?? "9999").localeCompare(b.dueISO ?? "9999") || a.title.localeCompare(b.title);
  const inGroup = (g: TimelineItem["group"]) => merged.filter((i) => i.group === g).sort(byDue);
  const laterItems = inGroup("later");
  const groups: { key: string; label: string; late?: boolean; list: TimelineItem[] }[] = [
    { key: "overdue", label: "Overdue", late: true, list: inGroup("overdue") },
    { key: "today", label: "Today", list: inGroup("today") },
    { key: "week", label: "This week", list: inGroup("week") },
    ...(later ? [
      { key: "later", label: "Later", list: laterItems.filter((i) => i.dueISO) },
      { key: "none", label: "No date", list: laterItems.filter((i) => !i.dueISO) },
    ] : []),
  ].filter((g) => g.list.length > 0);
  const nLater = laterItems.length;
  const lateBy = (iso: string | null) => (iso ? Math.round((Date.parse(todayISO) - Date.parse(iso)) / DAY) : 0);
  const count = (g: TimelineItem["group"]) => merged.filter((i) => i.group === g && i.status !== "COMPLETE").length;

  // The date at the right of a row: "Today", a weekday within the week ahead, else "12 Oct".
  const dateLabel = (iso: string | null) => {
    if (!iso) return "No date";
    const d = new Date(iso + "T00:00:00Z");
    const days = Math.round((d.getTime() - Date.parse(todayISO + "T00:00:00Z")) / DAY);
    if (days === 0) return "Today";
    if (days === 1) return "Tomorrow";
    if (days > 1 && days < 7) return DOW[d.getUTCDay()];
    return `${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
  };

  const summary = [
    count("overdue") ? `${count("overdue")} overdue` : null,
    count("today") ? `${count("today")} due today` : null,
    count("week") ? `${count("week")} this week` : null,
  ].filter(Boolean).join(" · ");

  return (
    <div className="pg-card hm-at">
      <div className="pg-card-head">
        <span className="pg-ico" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 13h5l1.5 3h5L16 13h5M5 5h14l2 8v6H3v-6z" /></svg>
        </span>
        <div className="pg-card-titles">
          <h2 className="pg-card-title">Action items</h2>
          <div className="pg-card-sub">{summary || "Nothing due this week"}</div>
        </div>
        {team && (
          <div role="group" aria-label="Whose action items" className="hm-seg">
            {([["you", "You"], ["team", "Team"]] as const).map(([k, label]) => (
              <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)}>{label}</button>
            ))}
          </div>
        )}
      </div>

      {merged.length === 0 ? (
        <p className="pg-empty">{view === "team" ? "All clear across the team." : "Nothing open. You’re all caught up."}</p>
      ) : groups.length === 0 ? (
        <p className="pg-empty">Nothing due this week.</p>
      ) : (
        groups.map((g) => (
          <div key={g.key} className="hm-group">
            <div className="hm-group-head">
              <h3 className={g.late ? "fl-late" : undefined}>{g.label}</h3>
              <span>{g.list.length}</span>
            </div>
            <div className="fl-list">
              {g.list.map((i) => <Row key={i.id} it={i} late={g.late ? lateBy(i.dueISO) : 0} date={dateLabel(i.dueISO)} onSet={setStatus} />)}
            </div>
          </div>
        ))
      )}
      {nLater > 0 && (
        <button type="button" className="hm-later" onClick={() => setLater((v) => !v)} aria-expanded={later}>
          {later ? "Hide later" : `Show later (${nLater})`}
        </button>
      )}
    </div>
  );
}

const KIND_ICON: Record<TimelineItem["kind"], React.ReactNode> = {
  WG: <path d="M5 3h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2zM9 12l2 2 4-4" />,
  T: <path d="M5 3h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2zM9 12l2 2 4-4" />,
  TK: <path d="M2 9a3 3 0 010 6v2a2 2 0 002 2h16a2 2 0 002-2v-2a3 3 0 010-6V7a2 2 0 00-2-2H4a2 2 0 00-2 2zM13 5v2M13 17v2M13 11v2" />,
};

function Row({ it, late, date, onSet }: { it: TimelineItem; late: number; date: string; onSet: (it: TimelineItem, s: Status) => void }) {
  const [menu, setMenu] = useState<{ top: number; left: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    document.addEventListener("keydown", esc);
    return () => { window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); document.removeEventListener("keydown", esc); };
  }, [menu]);
  const options: Status[] = it.kind === "TK" ? ["NOT_STARTED", "COMPLETE"] : ["NOT_STARTED", "IN_PROGRESS", "PARTLY_DONE", "COMPLETE"];
  const label = (s: Status) => (it.kind === "TK" ? (s === "COMPLETE" ? "Resolved" : "Open") : STATUS_LABEL[s]);
  const k = KIND[it.kind];
  const title = <span className="fl-name hm-title" title={it.title}>{it.title}</span>;
  return (
    <div className={`fl-row hm-row${it.status === "COMPLETE" ? " is-done" : ""}`}>
      <button ref={btn} type="button" className={`hm-dot s-${it.status}`} disabled={!it.canSet}
        aria-label={`Status: ${label(it.status)}`} aria-haspopup="menu" aria-expanded={!!menu}
        title={it.canSet ? "Set status" : label(it.status)}
        onClick={() => {
          if (menu) { setMenu(null); return; }
          const r = btn.current!.getBoundingClientRect();
          const h = options.length * 40 + 14;
          setMenu({ top: r.bottom + 6 + h > window.innerHeight ? r.top - h - 6 : r.bottom + 6, left: Math.max(8, Math.min(r.left - 6, window.innerWidth - 190)) });
        }}>
        <Tick />
      </button>
      <span className="fl-grow">
        {it.href ? <Link href={it.href} className="hm-link">{title}</Link> : title}
        <span className="fl-meta hm-meta">
          <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#94A3B8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{KIND_ICON[it.kind]}</svg>
          {k.label}
          {(it.status === "IN_PROGRESS" || it.status === "PARTLY_DONE") && <span>· {STATUS_LABEL[it.status]}</span>}
          {late > 0 && <span className="fl-late">· {late}d late</span>}
        </span>
      </span>
      <span className="fl-end">
        {it.who && <PersonAvatar name={it.who} userId={it.whoId} size={24} />}
        <span className={late > 0 ? "fl-late" : date === "No date" ? "fl-muted" : undefined}>{date}</span>
      </span>
      {menu && createPortal(
        <>
          <div onClick={() => setMenu(null)} style={{ position: "fixed", inset: 0, zIndex: 79 }} />
          <div role="menu" className="hm-menu" style={{ top: menu.top, left: menu.left }}>
            {options.map((s) => (
              <button key={s} type="button" role="menuitemradio" aria-checked={it.status === s}
                onClick={() => { setMenu(null); if (s !== it.status) onSet(it, s); }}>
                <span className={`hm-dot s-${s}`} aria-hidden="true"><Tick /></span>
                {label(s)}
              </button>
            ))}
          </div>
        </>,
        document.body
      )}
    </div>
  );
}

function Tick() {
  return <svg aria-hidden="true" width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M2 6l3 3 5-5" /></svg>;
}

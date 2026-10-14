"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { moveTaskAction, setTicketStatusAction } from "@/app/actions";
import { PersonAvatar } from "../avatar";

type Status = "NOT_STARTED" | "IN_PROGRESS" | "COMPLETE";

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
};

const KIND: Record<TimelineItem["kind"], { label: string; cls: string }> = {
  WG: { label: "Goal", cls: "wg" },
  T: { label: "Task", cls: "t" },
  TK: { label: "Ticket", cls: "tk" },
};
const STATUS_LABEL: Record<Status, string> = { NOT_STARTED: "To do", IN_PROGRESS: "In progress", COMPLETE: "Complete" };
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY = 86400000;

/**
 * Action items as a timeline: everything overdue first, then today and the
 * rest of the week day by day, with later work a click away. The circle on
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

  const overdue = merged.filter((i) => i.group === "overdue")
    .sort((a, b) => (a.dueISO ?? "").localeCompare(b.dueISO ?? "") || a.title.localeCompare(b.title));
  const dated = new Map<string, TimelineItem[]>();
  const undated: TimelineItem[] = [];
  for (const i of merged) {
    if (i.group === "overdue" || (i.group === "later" && !later)) continue;
    if (!i.dueISO) { undated.push(i); continue; }
    if (!dated.has(i.dueISO)) dated.set(i.dueISO, []);
    dated.get(i.dueISO)!.push(i);
  }
  const days = [...dated.keys()].sort();
  const nLater = merged.filter((i) => i.group === "later").length;
  const lateBy = (iso: string | null) => (iso ? Math.round((Date.parse(todayISO) - Date.parse(iso)) / DAY) : 0);
  const count = (g: TimelineItem["group"]) => merged.filter((i) => i.group === g && i.status !== "COMPLETE").length;
  const summary = [
    count("overdue") ? `${count("overdue")} overdue` : null,
    count("today") ? `${count("today")} due today` : null,
    count("week") ? `${count("week")} this week` : null,
  ].filter(Boolean).join(" · ");

  const day = (key: string, when: React.ReactNode, cls: string, list: TimelineItem[], late: boolean) => (
    <div key={key} className="at-day">
      <div className={`at-when ${cls}`}>{when}</div>
      <div className={`at-items ${cls}`}>
        {list.map((i) => <Row key={i.id} it={i} late={late ? lateBy(i.dueISO) : 0} onSet={setStatus} />)}
      </div>
    </div>
  );

  return (
    <div className="at">
      <div className="at-head">
        <h2>Action items</h2>
        {team && (
          <div role="group" aria-label="Whose action items" className="at-seg">
            {([["you", "You"], ["team", "Team"]] as const).map(([k, label]) => (
              <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)}>{label}</button>
            ))}
          </div>
        )}
        {summary && <span className={`at-sum${count("overdue") ? " is-late" : ""}`}>{summary}</span>}
      </div>

      {merged.length === 0 ? (
        <p className="at-empty">{view === "team" ? "All clear across the team." : "Nothing open. You’re all caught up."}</p>
      ) : (
        <div className="at-list studio-scroll">
          {overdue.length > 0 && day("overdue", <><b>{overdue.length}</b><span>Overdue</span></>, "overdue", overdue, true)}
          {days.map((d) => {
            const dt = new Date(d + "T00:00:00Z");
            const isToday = d === todayISO;
            return day(d, <><b>{dt.getUTCDate()}</b><span>{isToday ? "Today" : DOW[dt.getUTCDay()]}</span></>, isToday ? "today" : "", dated.get(d)!, false);
          })}
          {undated.length > 0 && day("none", <><b>-</b><span>No date</span></>, "", undated, false)}
          {days.length === 0 && overdue.length === 0 && undated.length === 0 && (
            <p className="at-empty">Nothing due this week.</p>
          )}
        </div>
      )}
      {nLater > 0 && (
        <button type="button" className="at-later" onClick={() => setLater((v) => !v)} aria-expanded={later}>
          {later ? "Hide later" : `Show later (${nLater})`}
        </button>
      )}
    </div>
  );
}

function Row({ it, late, onSet }: { it: TimelineItem; late: number; onSet: (it: TimelineItem, s: Status) => void }) {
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
  const options: Status[] = it.kind === "TK" ? ["NOT_STARTED", "COMPLETE"] : ["NOT_STARTED", "IN_PROGRESS", "COMPLETE"];
  const label = (s: Status) => (it.kind === "TK" ? (s === "COMPLETE" ? "Resolved" : "Open") : STATUS_LABEL[s]);
  const k = KIND[it.kind];
  const title = <span className="at-title" title={it.title}>{it.title}</span>;
  return (
    <div className={`at-row${it.status === "COMPLETE" ? " is-done" : ""}`}>
      <button ref={btn} type="button" className={`at-dot s-${it.status}`} disabled={!it.canSet}
        aria-label={`Status: ${label(it.status)}`} aria-haspopup="menu" aria-expanded={!!menu}
        title={it.canSet ? "Set status" : label(it.status)}
        onClick={() => {
          if (menu) { setMenu(null); return; }
          const r = btn.current!.getBoundingClientRect();
          const h = options.length * 40 + 14;
          setMenu({ top: r.bottom + 6 + h > window.innerHeight ? r.top - h - 6 : r.bottom + 6, left: Math.min(r.left - 6, window.innerWidth - 190) });
        }}>
        <Tick />
      </button>
      <span className="at-body">
        {it.href ? <Link href={it.href} className="at-link">{title}</Link> : title}
        <span className="at-meta">
          <span className={`at-kind ${k.cls}`}>{k.label}</span>
          {late > 0 && <span className="at-late">{late}d late</span>}
          {it.status === "IN_PROGRESS" && <span className="at-ip">In progress</span>}
        </span>
      </span>
      {it.who && <span className="at-who"><PersonAvatar name={it.who} size={26} /></span>}
      {menu && createPortal(
        <>
          <div onClick={() => setMenu(null)} style={{ position: "fixed", inset: 0, zIndex: 79 }} />
          <div role="menu" className="at-menu" style={{ top: menu.top, left: menu.left }}>
            {options.map((s) => (
              <button key={s} type="button" role="menuitemradio" aria-checked={it.status === s}
                onClick={() => { setMenu(null); if (s !== it.status) onSet(it, s); }}>
                <span className={`at-dot s-${s}`} aria-hidden="true"><Tick /></span>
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

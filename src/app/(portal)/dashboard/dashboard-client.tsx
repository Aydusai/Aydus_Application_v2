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

export type ActionItem = {
  id: string;
  title: string;
  kind: "WG" | "T" | "TK";
  dueISO: string | null;
  group: "overdue" | "today" | "week" | "later";
};

const ACTION_GROUPS: { key: ActionItem["group"]; label: string }[] = [
  { key: "overdue", label: "Overdue" },
  { key: "today", label: "Due today" },
  { key: "week", label: "This week" },
  { key: "later", label: "Later" },
];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Today", "Tomorrow", "Thu" within the week ahead, else "12 Oct". */
function dueLabel(dueISO: string, todayISO: string): string {
  const d = new Date(dueISO + "T00:00:00Z");
  const days = Math.round((d.getTime() - new Date(todayISO + "T00:00:00Z").getTime()) / 86400000);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days > 1 && days < 7) return DAYS[d.getUTCDay()];
  return `${d.getUTCDate()} ${MONTHS_SHORT[d.getUTCMonth()]}`;
}

const KIND_DOT: Record<ActionItem["kind"], { color: string; label: string; tint: string; ink: string }> = {
  WG: { color: "#E8691C", label: "Weekly goals", tint: "var(--studio-peach)", ink: "#8A3A0E" },
  T: { color: "#2847E0", label: "Tasks", tint: "var(--studio-blue-tint)", ink: "var(--studio-blue-ink)" },
  TK: { color: "#D9362B", label: "Tickets", tint: "var(--studio-red-tint)", ink: "#9A2B22" },
};

// ── Shared Studio pieces ────────────────────────────────────────────────────

const cardTitle: React.CSSProperties = {
  margin: 0, fontFamily: "var(--font-studio-display)", fontWeight: 700, fontSize: 21, letterSpacing: "-0.01em", lineHeight: 1.2,
};
const groupLabel = (color: string): React.CSSProperties => ({
  display: "flex", alignItems: "center", gap: 8, padding: "10px 0 3px",
  fontSize: 12, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color,
});
const countNote: React.CSSProperties = { fontWeight: 600, color: "var(--studio-faint)", letterSpacing: 0 };

/** Initials in a circle - white on the tinted cards, tinted on white ones. */
function Initials({ name, size = 38, bg = "#fff", fg = "var(--studio-ink)" }: { name: string; size?: number; bg?: string; fg?: string }) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const text = parts.length === 0 ? "?" : ((parts[0][0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] ?? "" : parts[0][1] ?? "")).toUpperCase();
  return (
    <span aria-hidden="true" style={{ width: size, height: size, flexShrink: 0, borderRadius: "50%", background: bg, color: fg, display: "grid", placeItems: "center", fontWeight: 700, fontSize: Math.round(size * 0.32) }}>
      {text}
    </span>
  );
}

const AVATAR_TINTS = [
  { bg: "#E4E9FF", fg: "#1A33B0" }, { bg: "#FFE8DB", fg: "#8A3A0E" }, { bg: "#DDF3E8", fg: "#16613F" },
  { bg: "#F3E3F7", fg: "#7A2F8A" }, { bg: "#FDE3E1", fg: "#9A2B22" }, { bg: "#DCF0F0", fg: "#1F6B6B" },
];
function tintFor(name: string) {
  let h = 0;
  for (const ch of name.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_TINTS[h % AVATAR_TINTS.length];
}

function Chevron({ open, size = 12, color = "currentColor" }: { open: boolean; size?: number; color?: string }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"
      style={{ flexShrink: 0, transform: open ? "none" : "rotate(-90deg)", transition: "transform .15s" }}>
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

function KindLegend({ kinds }: { kinds: ActionItem["kind"][] }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
      {kinds.map((k) => (
        <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 7, height: 27, padding: "0 11px", borderRadius: 999, background: KIND_DOT[k].tint, fontSize: 12.5, fontWeight: 600, color: KIND_DOT[k].ink }}>
          <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: "50%", background: KIND_DOT[k].color }} />
          {KIND_DOT[k].label}
        </span>
      ))}
    </div>
  );
}

/**
 * Your open weekly goals and tasks, most urgent first: overdue, due today, this
 * week, then later (folded). Clicking one opens it on your Board, highlighted.
 */
export function ActionItems({ items, todayISO, boardHref, title }: { items: ActionItem[]; todayISO: string; boardHref: string; title?: React.ReactNode }) {
  const [showLater, setShowLater] = useState(false);

  const count = (g: ActionItem["group"]) => items.filter((i) => i.group === g).length;
  const later = items.filter((i) => i.group === "later");
  const hrefOf = (i: ActionItem) =>
    i.kind === "TK" ? `/tickets?focus=${i.id}` : `${boardHref}?view=${i.kind === "WG" ? "goals" : "tasks"}&focus=${i.id}`;

  const row = (i: ActionItem) => {
    const late = i.group === "overdue";
    const today = i.group === "today";
    return (
      <Link
        key={i.id}
        href={hrefOf(i)}
        className="sidebar-search-hit"
        style={{ display: "flex", alignItems: "center", gap: 11, minHeight: 44, padding: "0 11px", margin: "0 -11px", borderRadius: 12, borderBottom: "1px solid var(--studio-line)", color: "var(--studio-ink)", textDecoration: "none" }}
      >
        <span title={KIND_DOT[i.kind].label} style={{ width: 9, height: 9, borderRadius: "50%", background: KIND_DOT[i.kind].color, flexShrink: 0 }} />
        <span style={{ flex: 1, minWidth: 0, fontSize: 14.5, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={i.title}>{i.title}</span>
        {i.dueISO && (
          <span style={{
            flexShrink: 0, display: "inline-flex", alignItems: "center", height: 25, padding: "0 10px", borderRadius: 999, fontSize: 12.5, fontWeight: 700,
            background: late ? "var(--studio-red-tint)" : today ? "var(--studio-ink)" : "var(--studio-ground)",
            color: late ? "#9A2B22" : today ? "#fff" : "#3A3F4F",
          }}>
            {dueLabel(i.dueISO, todayISO)}
          </span>
        )}
      </Link>
    );
  };

  const summary = [
    count("overdue") ? `${count("overdue")} overdue` : null,
    count("today") ? `${count("today")} due today` : null,
    count("week") ? `${count("week")} this week` : null,
  ].filter(Boolean).join(" · ");

  const GROUP_COLOR: Record<ActionItem["group"], string> = { overdue: "var(--studio-red-ink)", today: "var(--studio-ink)", week: "#3A3F4F", later: "#3A3F4F" };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "10px 16px" }}>
        <div style={{ display: "flex", flexDirection: "column" }}>
          {title ?? <h2 style={cardTitle}>Action items</h2>}
          {summary && <span style={{ fontSize: 13.5, fontWeight: 600, color: count("overdue") ? "var(--studio-red-ink)" : "var(--studio-soft)" }}>{summary}</span>}
        </div>
        <KindLegend kinds={["WG", "T", "TK"]} />
      </div>

      {items.length === 0 ? (
        <p style={{ fontSize: 15, margin: 0, color: "var(--studio-soft)" }}>Nothing open. You’re all caught up.</p>
      ) : (
        /* A fixed-height card: a long list scrolls inside it rather than
           stretching the Dashboard. */
        <div className="studio-scroll" style={{ display: "flex", flexDirection: "column", gap: 6, height: 430, overflowY: "auto", margin: "0 -8px", padding: "0 8px" }}>
          {ACTION_GROUPS.filter((g) => g.key !== "later").map((g) => {
            const list = items.filter((i) => i.group === g.key);
            if (list.length === 0) return null;
            return (
              <div key={g.key} style={{ display: "flex", flexDirection: "column" }}>
                <div style={groupLabel(GROUP_COLOR[g.key])}>{g.label} <span style={countNote}>{count(g.key)}</span></div>
                {list.map(row)}
              </div>
            );
          })}
          {later.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", marginTop: 8 }}>
              <button
                type="button"
                onClick={() => setShowLater((v) => !v)}
                aria-expanded={showLater}
                style={{ alignSelf: "flex-start", display: "inline-flex", alignItems: "center", gap: 8, minHeight: 34, padding: "0 13px", border: 0, borderRadius: 999, background: "var(--studio-ground)", color: "#3A3F4F", cursor: "pointer", fontFamily: "var(--font-studio)", fontSize: 13.5, fontWeight: 700 }}
              >
                <Chevron open={showLater} />
                Later ({later.length})
              </button>
              {showLater && <div style={{ display: "flex", flexDirection: "column", marginTop: 6 }}>{later.map(row)}</div>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export type LeaveEntry = { id: string; name: string; when: string };

// ── Alerts (leads only) ─────────────────────────────────────────────────────

export type AlertItem = { id: string; title: string; kind: "WG" | "T"; dueISO: string; daysLate: number; href: string | null };
export type AlertPerson = {
  id: string;
  name: string;
  goalsHref: string | null;
  onLeave: boolean;
  overdue: AlertItem[];
  today: AlertItem[];
  lastWeek: { done: number; total: number };
};

/** Under half of last week's goals done counts as missed. */
const missedLastWeek = (p: AlertPerson) => p.lastWeek.total > 0 && p.lastWeek.done / p.lastWeek.total < 0.5;

/**
 * Where the team needs a nudge: overdue work and untouched work due today,
 * person by person, then who missed last week's goals.
 */
export function TeamAlerts({ people, title }: { people: AlertPerson[]; title?: React.ReactNode }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (key: string) => setOpen((prev) => { const n = new Set(prev); if (n.has(key)) n.delete(key); else n.add(key); return n; });

  const overduePeople = people.filter((p) => p.overdue.length).sort((a, b) => b.overdue.length - a.overdue.length);
  const todayPeople = people.filter((p) => p.today.length).sort((a, b) => b.today.length - a.today.length);
  const missed = people.filter(missedLastWeek);
  const overdueCount = overduePeople.reduce((n, p) => n + p.overdue.length, 0);
  const todayCount = todayPeople.reduce((n, p) => n + p.today.length, 0);

  const summary = [
    overdueCount ? `${overdueCount} overdue` : null,
    todayCount ? `${todayCount} due today, not started` : null,
  ].filter(Boolean).join(" · ");

  const itemRow = (i: AlertItem, late: boolean) => {
    const inner = (
      <>
        <span title={KIND_DOT[i.kind].label} style={{ width: 8, height: 8, borderRadius: "50%", background: KIND_DOT[i.kind].color, flexShrink: 0 }} />
        <span style={{ flex: 1, minWidth: 0, fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={i.title}>{i.title}</span>
        <span style={{ flexShrink: 0, fontSize: 12.5, fontWeight: 700, color: late ? "var(--studio-red-ink)" : "var(--studio-ink)" }}>
          {late ? `${i.daysLate}d late` : "Today"}
        </span>
      </>
    );
    const style: React.CSSProperties = { display: "flex", alignItems: "center", gap: 10, minHeight: 40, padding: "0 11px", marginTop: 4, borderRadius: 11, background: "#fff", color: "var(--studio-ink)", textDecoration: "none" };
    return i.href
      ? <Link key={i.id} href={i.href} style={style}>{inner}</Link>
      : <div key={i.id} style={style}>{inner}</div>;
  };

  const personGroup = (section: string, p: AlertPerson, items: AlertItem[], late: boolean) => {
    const key = `${section}:${p.id}`;
    const isOpen = open.has(key);
    const tint = tintFor(p.name);
    return (
      <div key={key} style={{ borderRadius: 16, background: "var(--studio-ground)", overflow: "hidden" }}>
        <button
          type="button"
          onClick={() => toggle(key)}
          aria-expanded={isOpen}
          style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, minHeight: 46, padding: "6px 13px", border: 0, background: "none", cursor: "pointer", fontFamily: "var(--font-studio)", fontSize: 14.5, color: "var(--studio-ink)", textAlign: "left" }}
        >
          <Initials name={p.name} size={30} bg={tint.bg} fg={tint.fg} />
          {/* Name and count wrap onto two lines on a narrow card rather than cutting the name off. */}
          <span style={{ flex: 1, minWidth: 0, display: "flex", flexWrap: "wrap", alignItems: "center", gap: "2px 10px" }}>
            <span style={{ fontWeight: 700 }}>{p.name}</span>
            {p.onLeave && (
              <span style={{ display: "inline-flex", alignItems: "center", height: 22, padding: "0 9px", borderRadius: 999, background: "#fff", fontSize: 11.5, fontWeight: 600, color: "var(--studio-soft)" }}>On leave</span>
            )}
            <span style={{ marginLeft: "auto", fontSize: 13, fontWeight: 600, color: late ? "var(--studio-red-ink)" : "#3A3F4F" }}>
              {items.length} {late ? "overdue" : "due today"}{late ? ` · oldest ${items[0].daysLate}d` : ""}
            </span>
          </span>
          <Chevron open={isOpen} color="var(--studio-soft)" />
        </button>
        {isOpen && <div style={{ display: "flex", flexDirection: "column", padding: "0 6px 6px" }}>{items.map((i) => itemRow(i, late))}</div>}
      </div>
    );
  };

  const nameChip = (p: AlertPerson, extra: string) => {
    const label = (
      <>
        {p.name}
        <span style={{ fontWeight: 500, color: "var(--studio-peach-ink)" }}>&nbsp;· {extra}{p.onLeave ? " · on leave" : ""}</span>
      </>
    );
    const style: React.CSSProperties = { display: "inline-flex", alignItems: "center", minHeight: 34, padding: "0 13px", borderRadius: 999, background: "var(--studio-peach)", color: "var(--studio-ink)", textDecoration: "none", fontSize: 13.5, fontWeight: 700 };
    return p.goalsHref
      ? <Link key={p.id} href={p.goalsHref} style={style}>{label}</Link>
      : <span key={p.id} style={style}>{label}</span>;
  };

  const allClear = !overduePeople.length && !todayPeople.length && !missed.length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "10px 16px" }}>
        <div style={{ display: "flex", flexDirection: "column" }}>
          {title ?? <h2 style={cardTitle}>Team alerts</h2>}
          {summary && <span style={{ fontSize: 13.5, fontWeight: 600, color: overdueCount ? "var(--studio-red-ink)" : "var(--studio-soft)" }}>{summary}</span>}
        </div>
        <KindLegend kinds={["WG", "T"]} />
      </div>

      {allClear ? (
        <p style={{ fontSize: 15, margin: 0, color: "var(--studio-soft)" }}>All clear across the team.</p>
      ) : (
        <div className="studio-scroll" style={{ display: "flex", flexDirection: "column", gap: 10, height: 430, overflowY: "auto", margin: "0 -8px", padding: "0 8px" }}>
          {overduePeople.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={groupLabel("var(--studio-red-ink)")}>Overdue <span style={countNote}>{overdueCount}</span></div>
              {overduePeople.map((p) => personGroup("overdue", p, p.overdue, true))}
            </div>
          )}
          {todayPeople.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={groupLabel("#3A3F4F")}>Due today, not started <span style={countNote}>{todayCount}</span></div>
              {todayPeople.map((p) => personGroup("today", p, p.today, false))}
            </div>
          )}
          {missed.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={groupLabel("#3A3F4F")}>Missed last week <span style={countNote}>under half done · {missed.length}</span></div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {missed.map((p) => nameChip(p, `${p.lastWeek.done} of ${p.lastWeek.total} done`))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** A "Today | Upcoming" pair of pills, black when chosen. */
function StudioTabs({ label, today, upcoming, view, setView }: {
  label: string; today: number; upcoming: number; view: "today" | "upcoming"; setView: (v: "today" | "upcoming") => void;
}) {
  const pill = (active: boolean): React.CSSProperties => ({
    display: "inline-flex", alignItems: "center", gap: 8, minHeight: 34, padding: "0 15px", border: 0, borderRadius: 999, cursor: "pointer",
    background: active ? "var(--studio-ink)" : "#fff", color: active ? "#fff" : "var(--studio-ink)",
    fontFamily: "var(--font-studio)", fontSize: 13.5, fontWeight: 700,
  });
  return (
    <div role="group" aria-label={`${label} view`} style={{ display: "flex", gap: 8 }}>
      <button type="button" aria-pressed={view === "today"} onClick={() => setView("today")} style={pill(view === "today")}>
        Today <span style={{ fontWeight: 600, opacity: 0.75 }}>{today}</span>
      </button>
      <button type="button" aria-pressed={view === "upcoming"} onClick={() => setView("upcoming")} style={pill(view === "upcoming")}>
        Upcoming <span style={{ fontWeight: 600, opacity: 0.75 }}>{upcoming}</span>
      </button>
    </div>
  );
}

function PeopleList({ people, empty, subColor }: { people: LeaveEntry[]; empty: string; subColor: string }) {
  if (people.length === 0) return <p style={{ margin: 0, fontSize: 14.5, color: subColor }}>{empty}</p>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {people.map((p) => (
        <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Initials name={p.name} />
          <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", lineHeight: 1.3 }}>
            <span style={{ fontSize: 15, fontWeight: 600 }}>{p.name}</span>
            <span style={{ fontSize: 13.5, color: subColor }}>{p.when}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * Who's away, now or soon. Its own card beside the day's work, so it answers
 * "can I expect a reply from them" without being read as part of your own list.
 */
export function OnLeaveToday({ today, upcoming }: { today: LeaveEntry[]; upcoming: LeaveEntry[] }) {
  const [view, setView] = useState<"today" | "upcoming">("today");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <h2 style={cardTitle}>Time-Off Repository</h2>
      <StudioTabs label="Time-Off" today={today.length} upcoming={upcoming.length} view={view} setView={setView} />
      <PeopleList
        people={view === "today" ? today : upcoming}
        subColor="var(--studio-peach-ink)"
        empty={view === "today" ? "No one’s on leave today." : "No leave booked ahead."}
      />
    </div>
  );
}

/** Today's birthdays, and the ones coming up - the same two tabs as Time-Off. */
export function Birthdays({ today, upcoming }: { today: LeaveEntry[]; upcoming: LeaveEntry[] }) {
  const [view, setView] = useState<"today" | "upcoming">("today");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <h2 style={cardTitle}>Birthdays</h2>
      <StudioTabs label="Birthdays" today={today.length} upcoming={upcoming.length} view={view} setView={setView} />
      <PeopleList
        people={view === "today" ? today : upcoming}
        subColor="var(--studio-mint-ink)"
        empty={view === "today" ? "No birthdays today." : "No birthdays in the next 30 days."}
      />
    </div>
  );
}

/** One deadline band. Tasks and goals are both sorted into these four. */
export type Bucket = "this" | "past" | "upcoming" | "none";

export type TaskBuckets = Record<Bucket, MyTask[]>;
export type GoalBuckets = Record<Bucket, SpaceGoals[]>;

const BANDS: { key: Bucket; label: string; empty: string }[] = [
  { key: "this", label: "This week", empty: "Nothing is due this week." },
  { key: "past", label: "Previous weeks", empty: "Nothing was due in an earlier week." },
  { key: "upcoming", label: "Upcoming weeks", empty: "Nothing is due in a later week." },
  { key: "none", label: "No deadlines", empty: "Everything has a deadline." },
];

type View = "starred" | "tasks" | "goals";

/**
 * What's on your plate, behind three buttons: the things you've starred, your
 * tasks, and your goals. Tasks and goals each open onto the same four deadline
 * bands All Goals uses, so the two screens read the same way - flat rather than
 * split week by week, since this only ever holds your own work.
 */
export function MyWork({
  tasks,
  goals,
  starredTasks,
  starredGoals,
  thisWeekLabel,
}: {
  tasks: TaskBuckets;
  goals: GoalBuckets;
  starredTasks: MyTask[];
  starredGoals: SpaceGoals[];
  thisWeekLabel: string;
}) {
  const [view, setView] = useState<View>("tasks");

  const goalsIn = (groups: SpaceGoals[]) => groups.reduce((n, g) => n + g.goals.length, 0);
  const taskCount = BANDS.reduce((n, b) => n + tasks[b.key].length, 0);
  const goalCount = BANDS.reduce((n, b) => n + goalsIn(goals[b.key]), 0);
  const starredCount = starredTasks.length + goalsIn(starredGoals);

  if (taskCount === 0 && goalCount === 0) {
    return (
      <div>
        <div className="faint" style={{ fontSize: 11, letterSpacing: ".16em", textTransform: "uppercase", fontWeight: 700, marginBottom: 14 }}>
          Your tasks / goals
        </div>
        <p className="serif muted" style={{ fontSize: 16, margin: 0 }}>
          Nothing assigned to you yet. Goals naming you as owner and tasks on your
          Kanban board will appear here. Every goal across your spaces lives under
          <strong> Spaces → All goals</strong>.
        </p>
      </div>
    );
  }

  const views: { key: View; label: string; count: number }[] = [
    { key: "starred", label: "★ Starred", count: starredCount },
    { key: "tasks", label: "Your tasks", count: taskCount },
    { key: "goals", label: "Your goals", count: goalCount },
  ];

  return (
    <div>
      <div className="faint" style={{ fontSize: 11, letterSpacing: ".16em", textTransform: "uppercase", fontWeight: 700, marginBottom: 14 }}>
        Your tasks / goals
      </div>

      {/* One line: the box is half a page wide, so these stay short enough to
          sit together rather than wrapping onto two rows. */}
      <div style={{ display: "flex", gap: 8, marginBottom: 22 }}>
        {views.map((v) => (
          <ViewButton key={v.key} label={v.label} count={v.count} active={view === v.key} onClick={() => setView(v.key)} />
        ))}
      </div>

      {view === "starred" && (
        starredCount === 0 ? (
          <Empty>Nothing starred yet. Use a task’s or goal’s ⋯ menu to add a star.</Empty>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 32 }}>
            {starredTasks.length > 0 && (
              <div>
                <BandLabel>Tasks</BandLabel>
                <TaskList tasks={starredTasks} />
              </div>
            )}
            {goalsIn(starredGoals) > 0 && (
              <div>
                <BandLabel>Goals</BandLabel>
                <GoalGroups groups={starredGoals} reorderable={false} />
              </div>
            )}
          </div>
        )
      )}

      {view === "tasks" && (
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
      )}

      {view === "goals" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {BANDS.map((b) => (
            <Toggle
              key={b.key}
              title={b.label}
              note={b.key === "this" ? thisWeekLabel : undefined}
              count={goalsIn(goals[b.key])}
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
      )}
    </div>
  );
}

function BandLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="faint" style={{ fontSize: 11, letterSpacing: ".16em", textTransform: "uppercase", fontWeight: 700, marginBottom: 12 }}>
      {children}
    </div>
  );
}

function ViewButton({
  label,
  count,
  active,
  onClick,
}: {
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      style={{
        display: "inline-flex", alignItems: "center", gap: 8,
        fontFamily: "var(--font-sans)", fontSize: 12.5, fontWeight: 600,
        padding: "8px 13px", borderRadius: 999, cursor: "pointer", whiteSpace: "nowrap",
        background: active ? "var(--ink)" : "var(--sheet)",
        color: active ? "var(--paper)" : "var(--soft)",
        border: `1px solid ${active ? "var(--ink)" : "var(--line)"}`,
        transition: "background .15s, color .15s, border-color .15s",
      }}
    >
      {label}
      <span
        style={{
          fontSize: 11, fontWeight: 700, minWidth: 17, padding: "1px 5px", borderRadius: 999,
          background: active ? "rgba(255,255,255,.18)" : "var(--panel)",
          color: active ? "var(--paper)" : "var(--faint)",
        }}
      >
        {count}
      </span>
    </button>
  );
}

/**
 * Assign Task - drops one task onto each chosen person's personal Kanban board.
 * Several people can be picked, since a piece of work often belongs to more than
 * one of them. No space field: goals are the other button's job.
 */
export function AssignTaskButton({ people }: { people: PickerOption[] }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        style={{ display: "inline-flex", alignItems: "center", gap: 8, minHeight: 42, padding: "0 19px", border: 0, borderRadius: 999, background: "#fff", color: "var(--studio-ink)", fontFamily: "var(--font-studio)", fontSize: 15, fontWeight: 700, cursor: "pointer" }}
      >
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
        Add Task / Goal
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
  const [kind, setKind] = useState<"TASK" | "GOAL" | null>(null);
  const [err, setErr] = useState("");
  const [pending, startT] = useTransition();

  function submit() {
    setErr("");
    if (!kind) { setErr("Choose whether this is a Task or a Weekly goal."); return; }
    startT(async () => {
      const res = await assignTaskAction({ title, description, deadline, ownerIds, kind });
      if (!res.ok) { setErr(res.message); return; }
      onClose();
      router.refresh();
    });
  }

  return (
    <div onClick={onClose} style={overlay}>
      <div onClick={(e) => e.stopPropagation()} style={modal}>
        <ModalHead title="Add Task / Goal" onClose={onClose} />
        {err && <ErrBox>{err}</ErrBox>}

        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <Labeled label="Type">
            <div role="radiogroup" aria-label="Type" style={{ display: "inline-flex", border: "1px solid var(--line)", borderRadius: 9, overflow: "hidden", width: "fit-content" }}>
              {([["TASK", "Task"], ["GOAL", "Weekly goal"]] as const).map(([k, label]) => (
                <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
                  style={{ fontFamily: "var(--font-sans)", fontSize: 13, fontWeight: 600, padding: "8px 18px", border: "none", cursor: "pointer", background: kind === k ? "var(--ink)" : "var(--sheet)", color: kind === k ? "var(--paper)" : "var(--soft)" }}>
                  {label}
                </button>
              ))}
            </div>
          </Labeled>

          <Labeled label="Name">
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

          <Labeled label="Assign to">
            <MultiPicker
              options={people}
              selected={ownerIds}
              onChange={setOwnerIds}
              empty="No people to assign yet."
              placeholder="Choose one or more people"
            />
          </Labeled>

          <p className="faint" style={{ fontSize: 12, margin: 0, lineHeight: 1.5 }}>
            {kind === "GOAL"
              ? "Each person gets this as a weekly goal on their Board, in the deadline's week (or this week)."
              : "Each person gets this on their own Board, in Not started."}
          </p>
        </div>

        <ModalFoot onClose={onClose} onSubmit={submit} pending={pending} label={kind === "GOAL" ? "Add goal" : "Add task"} busy="Adding…" />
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
  position: "fixed", inset: 0, background: "rgba(23,21,15,.4)", animation: "ui-scrim-in .2s ease", zIndex: 60,
  display: "flex", alignItems: "center", justifyContent: "center", padding: 24,
};
const modal: React.CSSProperties = {
  animation: "ui-sheet-in .3s var(--ease-out)",
  background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 16,
  padding: "24px 24px", width: "100%", maxWidth: 520, maxHeight: "88vh", overflowY: "auto",
};
const fInp: React.CSSProperties = {
  width: "100%", fontFamily: "var(--font-sans)", fontSize: 14.5, color: "var(--ink)",
  background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 8, padding: "10px 12px", outline: "none",
};

/**
 * One Action items card. Everyone sees their own; people who can open team
 * boards switch to the Team view - who's overdue, who's due today, who missed
 * last week.
 */
export function ActionHub({ items, todayISO, boardHref, team }: { items: ActionItem[]; todayISO: string; boardHref: string; team: AlertPerson[] | null }) {
  const [view, setView] = useState<"you" | "team">("you");
  const title = (
    <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
      <h2 style={cardTitle}>Action items</h2>
      {team && (
        <div role="group" aria-label="Whose action items" style={{ display: "inline-flex", gap: 4, padding: 4, borderRadius: 999, background: "var(--studio-ground)" }}>
          {([["you", "You"], ["team", "Team"]] as const).map(([k, label]) => (
            <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)}
              style={{ minHeight: 30, padding: "0 14px", border: 0, borderRadius: 999, cursor: "pointer", fontFamily: "var(--font-studio)", fontSize: 13.5, fontWeight: 700, background: view === k ? "var(--studio-ink)" : "transparent", color: view === k ? "#fff" : "var(--studio-ink)" }}>
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
  return view === "team" && team
    ? <TeamAlerts people={team} title={title} />
    : <ActionItems items={items} todayISO={todayISO} boardHref={boardHref} title={title} />;
}

export type NoticeEntry = { id: string; name: string; when: string; sortKey: string };

/**
 * The notice board: who's away and whose birthday it is today, then what's
 * coming up - leave and birthdays together, soonest first.
 */
export function Notices({ leaveToday, birthdaysToday, upcoming }: {
  leaveToday: LeaveEntry[]; birthdaysToday: LeaveEntry[];
  upcoming: (NoticeEntry & { kind: "leave" | "birthday" })[];
}) {
  const [view, setView] = useState<"today" | "upcoming">("today");
  const todayCount = leaveToday.length + birthdaysToday.length;
  const icon = (kind: "leave" | "birthday") => (
    <span aria-hidden="true" style={{ width: 38, height: 38, borderRadius: 12, flexShrink: 0, display: "grid", placeItems: "center", background: kind === "leave" ? "var(--studio-peach)" : "var(--studio-mint)", color: kind === "leave" ? "var(--studio-peach-ink)" : "var(--studio-mint-ink)" }}>
      {kind === "leave"
        ? <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
        : <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 12v9H4v-9M2 7h20v5H2zM12 21V7M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" /></svg>}
    </span>
  );
  const row = (key: string, kind: "leave" | "birthday", name: string, line: string) => (
    <div key={key} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", borderRadius: 16, background: "var(--studio-ground)" }}>
      {icon(kind)}
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", lineHeight: 1.35 }}>
        <span style={{ fontSize: 15, fontWeight: 700 }}>{name}</span>
        <span style={{ fontSize: 13.5, color: "var(--studio-soft)" }}>{line}</span>
      </span>
    </div>
  );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <h2 style={cardTitle}>Notices</h2>
        <div role="group" aria-label="Notices view" style={{ display: "inline-flex", gap: 4, padding: 4, borderRadius: 999, background: "var(--studio-ground)" }}>
          {([["today", "Today", todayCount], ["upcoming", "Upcoming", upcoming.length]] as const).map(([k, label, n]) => (
            <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)}
              style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 30, padding: "0 13px", border: 0, borderRadius: 999, cursor: "pointer", fontFamily: "var(--font-studio)", fontSize: 13.5, fontWeight: 700, background: view === k ? "var(--studio-ink)" : "transparent", color: view === k ? "#fff" : "var(--studio-ink)" }}>
              {label} <span style={{ opacity: 0.7, fontWeight: 600 }}>{n}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="studio-scroll" style={{ display: "flex", flexDirection: "column", gap: 8, height: 430, overflowY: "auto", margin: "0 -8px", padding: "0 8px" }}>
        {view === "today" ? (
          todayCount === 0
            ? <p style={{ fontSize: 15, margin: 0, color: "var(--studio-soft)" }}>No notices today: everyone&rsquo;s in, and no birthdays.</p>
            : <>
                {birthdaysToday.map((b) => row(`b-${b.id}`, "birthday", b.name, "Birthday today"))}
                {leaveToday.map((l) => row(`l-${l.id}`, "leave", l.name, `On leave ${l.when}`))}
              </>
        ) : upcoming.length === 0 ? (
          <p style={{ fontSize: 15, margin: 0, color: "var(--studio-soft)" }}>Nothing coming up.</p>
        ) : (
          upcoming.map((u) => row(`${u.kind}-${u.id}`, u.kind, u.name, u.kind === "leave" ? `On leave ${u.when}` : `Birthday ${u.when}`))
        )}
      </div>
    </div>
  );
}

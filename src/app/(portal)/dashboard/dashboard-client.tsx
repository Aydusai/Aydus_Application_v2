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

const KIND_DOT: Record<ActionItem["kind"], { color: string; label: string }> = {
  WG: { color: "#e8891c", label: "Weekly goals" },
  T: { color: "#2f80c9", label: "Tasks" },
  TK: { color: "#d64545", label: "Tickets" },
};

/**
 * Your open weekly goals and tasks, most urgent first: overdue, due today, this
 * week, then later (folded). Clicking one opens it on your Board, highlighted.
 */
export function ActionItems({ items, todayISO, boardHref }: { items: ActionItem[]; todayISO: string; boardHref: string }) {
  const [showLater, setShowLater] = useState(false);

  const count = (g: ActionItem["group"]) => items.filter((i) => i.group === g).length;
  const later = items.filter((i) => i.group === "later");
  const hrefOf = (i: ActionItem) =>
    i.kind === "TK" ? `/tickets?focus=${i.id}` : `${boardHref}?view=${i.kind === "WG" ? "goals" : "tasks"}&focus=${i.id}`;

  const row = (i: ActionItem) => (
    <Link
      key={i.id}
      href={hrefOf(i)}
      className="sidebar-search-hit"
      style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 6px", borderTop: "1px solid var(--line)", color: "var(--ink)", textDecoration: "none", borderRadius: 6 }}
    >
      <span title={KIND_DOT[i.kind].label} style={{ width: 9, height: 9, borderRadius: "50%", background: KIND_DOT[i.kind].color, flexShrink: 0 }} />
      <span style={{ flex: 1, minWidth: 0, fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={i.title}>{i.title}</span>
      {i.dueISO && (
        <span style={{ flexShrink: 0, fontSize: 12.5, fontWeight: i.group === "overdue" || i.group === "today" ? 600 : 400, color: i.group === "overdue" ? "var(--err)" : i.group === "today" ? "var(--ink)" : "var(--soft)" }}>
          {dueLabel(i.dueISO, todayISO)}
        </span>
      )}
    </Link>
  );

  const summary = [
    count("overdue") ? `${count("overdue")} overdue` : null,
    count("today") ? `${count("today")} due today` : null,
    count("week") ? `${count("week")} this week` : null,
  ].filter(Boolean).join(" · ");

  return (
    <div>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12, marginBottom: 12, flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
          <div className="faint" style={{ fontSize: 11, letterSpacing: ".16em", textTransform: "uppercase", fontWeight: 700 }}>Action items</div>
          {summary && <span style={{ fontSize: 12.5, color: count("overdue") ? "var(--err)" : "var(--soft)" }}>{summary}</span>}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 12.5, color: "var(--soft)" }}>
          {(["WG", "T", "TK"] as const).map((k) => (
            <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span style={{ width: 9, height: 9, borderRadius: "50%", background: KIND_DOT[k].color }} />
              {KIND_DOT[k].label}
            </span>
          ))}
        </div>
      </div>

      {items.length === 0 ? (
        <p className="serif muted" style={{ fontSize: 15.5, margin: 0 }}>Nothing open. You’re all caught up.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {ACTION_GROUPS.filter((g) => g.key !== "later").map((g) => {
            const list = items.filter((i) => i.group === g.key);
            if (list.length === 0) return null;
            return (
              <div key={g.key}>
                <div style={{ fontSize: 12, fontWeight: 700, color: g.key === "overdue" ? "var(--err)" : "var(--soft)", marginBottom: 2 }}>
                  {g.label} <span style={{ fontWeight: 400 }}>({count(g.key)})</span>
                </div>
                {list.map(row)}
              </div>
            );
          })}
          {later.length > 0 && (
            <div>
              <button
                type="button"
                onClick={() => setShowLater((v) => !v)}
                aria-expanded={showLater}
                style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: "var(--font-sans)", fontSize: 12, fontWeight: 700, color: "var(--soft)", marginBottom: 2 }}
              >
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" style={{ transform: showLater ? "none" : "rotate(-90deg)" }}>
                  <path d="M6 9l6 6 6-6" />
                </svg>
                Later <span style={{ fontWeight: 400 }}>({later.length})</span>
              </button>
              {showLater && later.map(row)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export type LeaveEntry = { id: string; name: string; when: string };

/**
 * Who's away, now or soon. Its own box beside the day's work, so it answers
 * "can I expect a reply from them" without being read as part of your own list.
 */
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
export function TeamAlerts({ people }: { people: AlertPerson[] }) {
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

  const sectionTitle = (label: string, n: number, color = "var(--soft)") => (
    <div style={{ fontSize: 12, fontWeight: 700, color, marginBottom: 2 }}>
      {label} <span style={{ fontWeight: 400 }}>({n})</span>
    </div>
  );
  const leaveTag = (p: AlertPerson) =>
    p.onLeave ? <span style={{ fontSize: 11, fontWeight: 600, color: "var(--soft)", background: "var(--panel)", border: "1px solid var(--line)", borderRadius: 999, padding: "1px 8px", flexShrink: 0 }}>On leave</span> : null;

  const itemRow = (i: AlertItem, late: boolean) => {
    const inner = (
      <>
        <span title={KIND_DOT[i.kind].label} style={{ width: 8, height: 8, borderRadius: "50%", background: KIND_DOT[i.kind].color, flexShrink: 0 }} />
        <span style={{ flex: 1, minWidth: 0, fontSize: 13.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={i.title}>{i.title}</span>
        <span style={{ flexShrink: 0, fontSize: 12.5, color: late ? "var(--err)" : "var(--ink)", fontWeight: 600 }}>
          {late ? `${i.daysLate}d late` : "Today"}
        </span>
      </>
    );
    const style: React.CSSProperties = { display: "flex", alignItems: "center", gap: 10, padding: "7px 6px 7px 26px", color: "var(--ink)", textDecoration: "none", borderRadius: 6 };
    return i.href
      ? <Link key={i.id} href={i.href} className="sidebar-search-hit" style={style}>{inner}</Link>
      : <div key={i.id} style={style}>{inner}</div>;
  };

  const personGroup = (section: string, p: AlertPerson, items: AlertItem[], late: boolean) => {
    const key = `${section}:${p.id}`;
    const isOpen = open.has(key);
    return (
      <div key={key} style={{ borderTop: "1px solid var(--line)" }}>
        <button
          type="button"
          onClick={() => toggle(key)}
          aria-expanded={isOpen}
          style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "9px 6px", background: "none", border: "none", cursor: "pointer", fontFamily: "var(--font-sans)", textAlign: "left", color: "var(--ink)" }}
        >
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, color: "var(--soft)", transform: isOpen ? "none" : "rotate(-90deg)" }}>
            <path d="M6 9l6 6 6-6" />
          </svg>
          <span style={{ fontSize: 14, fontWeight: 600, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</span>
          {leaveTag(p)}
          <span style={{ flex: 1 }} />
          <span style={{ fontSize: 12.5, color: late ? "var(--err)" : "var(--soft)", flexShrink: 0 }}>
            {items.length} {late ? "overdue" : "due today"}{late ? ` · oldest ${items[0].daysLate}d` : ""}
          </span>
        </button>
        {isOpen && <div style={{ paddingBottom: 6 }}>{items.map((i) => itemRow(i, late))}</div>}
      </div>
    );
  };

  const nameChip = (p: AlertPerson, extra?: string) => {
    const label = (
      <>
        {p.name}{extra ? <span style={{ color: "var(--soft)", fontWeight: 400 }}> · {extra}</span> : null}
        {p.onLeave ? <span style={{ color: "var(--soft)", fontWeight: 400 }}> · on leave</span> : null}
      </>
    );
    const style: React.CSSProperties = { display: "inline-flex", alignItems: "center", fontSize: 13, fontWeight: 600, padding: "5px 12px", borderRadius: 999, border: "1px solid var(--line)", background: "var(--sheet)", color: "var(--ink)", textDecoration: "none" };
    return p.goalsHref
      ? <Link key={p.id} href={p.goalsHref} style={style}>{label}</Link>
      : <span key={p.id} style={style}>{label}</span>;
  };

  const allClear = !overduePeople.length && !todayPeople.length && !missed.length;

  return (
    <div>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12, marginBottom: 12, flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
          <div className="faint" style={{ fontSize: 11, letterSpacing: ".16em", textTransform: "uppercase", fontWeight: 700 }}>Alerts</div>
          {summary && <span style={{ fontSize: 12.5, color: overdueCount ? "var(--err)" : "var(--soft)" }}>{summary}</span>}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 12.5, color: "var(--soft)" }}>
          {(["WG", "T"] as const).map((k) => (
            <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span style={{ width: 9, height: 9, borderRadius: "50%", background: KIND_DOT[k].color }} />
              {KIND_DOT[k].label}
            </span>
          ))}
        </div>
      </div>

      {allClear ? (
        <p className="serif muted" style={{ fontSize: 15.5, margin: 0 }}>All clear across the team.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          {overduePeople.length > 0 && (
            <div>
              {sectionTitle("Overdue", overdueCount, "var(--err)")}
              {overduePeople.map((p) => personGroup("overdue", p, p.overdue, true))}
            </div>
          )}
          {todayPeople.length > 0 && (
            <div>
              {sectionTitle("Due today, not started", todayCount)}
              {todayPeople.map((p) => personGroup("today", p, p.today, false))}
            </div>
          )}
          {missed.length > 0 && (
            <div>
              {sectionTitle("Missed last week (under half done)", missed.length)}
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 6 }}>
                {missed.map((p) => nameChip(p, `${p.lastWeek.done} of ${p.lastWeek.total} done`))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function OnLeaveToday({ today, upcoming }: { today: LeaveEntry[]; upcoming: LeaveEntry[] }) {
  const [view, setView] = useState<"today" | "upcoming">("today");
  const shown = view === "today" ? today : upcoming;

  return (
    <div>
      <div className="faint" style={{ fontSize: 11, letterSpacing: ".16em", textTransform: "uppercase", fontWeight: 700, marginBottom: 14 }}>
        Time-Off Repository
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 20 }}>
        <ViewButton label="Today" count={today.length} active={view === "today"} onClick={() => setView("today")} />
        <ViewButton label="Upcoming" count={upcoming.length} active={view === "upcoming"} onClick={() => setView("upcoming")} />
      </div>

      {shown.length === 0 ? (
        <p className="muted serif" style={{ fontSize: 15.5, margin: 0 }}>
          {view === "today" ? "No one’s on leave today." : "No leave booked ahead."}
        </p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {shown.map((p) => (
            <div key={p.id} style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
              <span className="serif" style={{ fontSize: 15.5 }}>{p.name}</span>
              <span className="faint" style={{ fontSize: 12, flexShrink: 0, textAlign: "right" }}>{p.when}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Today's birthdays, and the ones coming up - the same two tabs as Time-Off. */
export function Birthdays({ today, upcoming }: { today: LeaveEntry[]; upcoming: LeaveEntry[] }) {
  const [view, setView] = useState<"today" | "upcoming">("today");
  const shown = view === "today" ? today : upcoming;

  return (
    <div>
      <div className="faint" style={{ fontSize: 11, letterSpacing: ".16em", textTransform: "uppercase", fontWeight: 700, marginBottom: 14 }}>
        Birthdays
      </div>
      <div style={{ display: "flex", gap: 8, marginBottom: 20 }}>
        <ViewButton label="Today" count={today.length} active={view === "today"} onClick={() => setView("today")} />
        <ViewButton label="Upcoming" count={upcoming.length} active={view === "upcoming"} onClick={() => setView("upcoming")} />
      </div>
      {shown.length === 0 ? (
        <p className="muted serif" style={{ fontSize: 15.5, margin: 0 }}>
          {view === "today" ? "No birthdays today." : "No birthdays in the next 30 days."}
        </p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {shown.map((p) => (
            <div key={p.id} style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
              <span className="serif" style={{ fontSize: 15.5 }}>{p.name}</span>
              <span className="faint" style={{ fontSize: 12, flexShrink: 0, textAlign: "right" }}>{p.when}</span>
            </div>
          ))}
        </div>
      )}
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
      <button type="button" className="btn" style={{ padding: "10px 20px", fontSize: 13.5 }} onClick={() => setOpen(true)}>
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

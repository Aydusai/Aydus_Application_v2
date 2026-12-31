"use client";

import { Fragment, useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import {
  myAttendanceAction,
  clockInAction,
  clockOutAction,
  addMissingClockOutAction,
  myLeaveBalancesAction,
  myLeaveWfhRequestsAction,
  requestsToApproveAction,
  decideLeaveWfhAction,
  cancelLeaveWfhAction,
  holidayCalendarAction,
  addHolidayAction,
  removeHolidayAction,
  updateHolidayAction,
  type AttendanceEventRow,
  type LeaveBalances,
  type LeaveWfhRow,
  type HolidayRow,
} from "@/app/leave-attendance-actions";
import { TeamAttendance } from "./team-attendance";
import { TeamBoard } from "./team-board";
import { TeamBalances, TeamRecords } from "../leaves/team-leaves";
import { BalanceCard, ApplyForm, RequestList } from "../leaves/leaves-client";
import { PersonAvatar } from "../avatar";
import { Floating } from "../floating";
import { typeLabelOf } from "../leaves/leave-format";
import { DatePicker } from "../timeoff/timeoff-client";
import { MonthPicker, TimePicker, ConfirmDialog } from "../ui";
import { TZ, pad2, todayIST, fmtWeekday, spanLabel, hhmmIST } from "./attendance-format";

export type AttendanceTab = "me" | "apply" | "team";
/**
 * The old clock-in list (MyDays: swipes, Clock in / Clock out, Add clock out).
 * Hidden for now (30 Dec): no clocking in or out anywhere. The code and the
 * data stay; set this to true to bring it back on the Attendance tab.
 */
const SHOW_CLOCK_LIST = false;
export type TeamView = "attendance" | "balances" | "records";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const X_ICON = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>;

/**
 * Escape closes a popup only when nothing is open on top of it (a menu, a
 * calendar, a time list or a confirm drawn later on <body>), so one Esc
 * closes one layer.
 */
function useEscapeTop(ref: React.RefObject<HTMLElement | null>, onEscape: () => void) {
  const cb = useRef(onEscape);
  cb.current = onEscape;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const el = ref.current;
      if (!el) return;
      let sib = el.nextElementSibling;
      while (sib) { if (sib.tagName !== "SCRIPT") return; sib = sib.nextElementSibling; }
      cb.current();
    };
    // Capture phase: runs before a list inside the popup closes itself on the same key.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [ref]);
}

/** False on the server and the first client render, so a popup portalled to <body> hydrates cleanly. */
function useMounted() {
  const [m, setM] = useState(false);
  useEffect(() => setM(true), []);
  return m;
}

/** "9:42 AM" in IST. */
function hm(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit", hour12: true });
}
/** "13 Nov" from YYYY-MM-DD. */
function dayMonth(iso: string): string {
  const [, m, d] = iso.split("-").map(Number);
  return `${d} ${MON[m - 1]}`;
}
function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())}`;
}

export function AttendanceClient({ canRequest = true, canTeam, canEditTeam, canEditHolidays, isApprover, initialTab = "apply", initialTeamView = "records", initialHolidays = false }: {
  /** May apply for leave or WFH: always for full-time people, "Request leave" for interns and freelancers. */
  canRequest?: boolean;
  /** "View team attendance" (or Super Admin): the Team Records views. */
  canTeam: boolean;
  /** Changing things inside Team Records (also needs Administration). */
  canEditTeam: boolean;
  /** "Edit Holidays" (or Super Admin): the Edit button in the Holidays popup. */
  canEditHolidays: boolean;
  isApprover: boolean; initialTab?: AttendanceTab; initialTeamView?: TeamView; initialHolidays?: boolean;
}) {
  const [tab, setTabState] = useState<AttendanceTab>(initialTab);
  // Team is a view of its own; Back returns to the tab you came from.
  const [lastTab, setLastTab] = useState<"apply" | "me">(initialTab === "me" ? initialTab : "apply");
  const setTab = (t: AttendanceTab) => { if (t !== "team") setLastTab(t); setTabState(t); };
  const [teamView, setTeamView] = useState<TeamView>(initialTeamView);
  const [balances, setBalances] = useState<LeaveBalances | null>(null);
  const [mine, setMine] = useState<LeaveWfhRow[] | null>(null);
  const [mineError, setMineError] = useState<string | null>(null);
  const [toApprove, setToApprove] = useState<LeaveWfhRow[] | null>(null);
  const [approveError, setApproveError] = useState<string | null>(null);
  const [holidays, setHolidays] = useState<HolidayRow[] | null>(null);
  // Holidays is a popup over the page (old ?tab=holidays and /attendance/holidays links open it).
  const [holOpen, setHolOpen] = useState(initialHolidays);
  const [, startTransition] = useTransition();
  // The "Waiting for your approval" popup, and the requests decided but not yet answered by the server.
  const [reviewOpen, setReviewOpen] = useState(false);
  const deciding = useRef(new Set<string>());

  function loadBalances() {
    startTransition(async () => { const r = await myLeaveBalancesAction(); if (r.ok) setBalances(r.balances); });
  }
  function loadMine() {
    startTransition(async () => { const r = await myLeaveWfhRequestsAction(); if (r.ok) setMine(r.rows); else setMineError(r.message); });
  }
  function loadApprovals() {
    if (!isApprover) return;
    // A request still being decided stays off the list, even if this reload beat the server's answer.
    startTransition(async () => { const r = await requestsToApproveAction(); if (r.ok) setToApprove(r.rows.filter((x) => !deciding.current.has(x.id))); else setApproveError(r.message); });
  }
  function loadHolidays() {
    startTransition(async () => { const r = await holidayCalendarAction(); if (r.ok) setHolidays(r.rows); });
  }
  useEffect(() => { loadBalances(); loadMine(); loadApprovals(); loadHolidays(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the URL in step with the tab, so a reload or a shared link opens the same view.
  useEffect(() => {
    const u = new URL(window.location.href);
    if (tab === "apply") u.searchParams.delete("tab"); else u.searchParams.set("tab", tab);
    if (tab === "team" && teamView !== "records") u.searchParams.set("view", teamView); else u.searchParams.delete("view");
    if (holOpen) u.searchParams.set("holidays", "1"); else u.searchParams.delete("holidays");
    window.history.replaceState(null, "", u.pathname + u.search);
  }, [tab, teamView, holOpen]);

  function cancel(id: string) {
    startTransition(async () => { const r = await cancelLeaveWfhAction(id); if (!r.ok) setMineError(r.message); else { setMineError(null); loadMine(); loadBalances(); loadApprovals(); } });
  }
  /**
   * Approve / Deny at once: the row leaves the list (and the count and the bar
   * follow) the moment it's clicked, and the server decides in the background.
   * If the server says no, the row comes back with the reason. Once nothing is
   * left in flight, the lists reload quietly.
   */
  async function decide(id: string, action: "approve" | "deny") {
    const row = toApprove?.find((x) => x.id === id);
    if (!row || deciding.current.has(id)) return;
    deciding.current.add(id);
    setApproveError(null);
    setToApprove((prev) => prev?.filter((x) => x.id !== id) ?? prev);
    let res: { ok: boolean; message?: string };
    try { res = await decideLeaveWfhAction(id, action); }
    catch { res = { ok: false, message: "Couldn't reach the server. Try again." }; }
    deciding.current.delete(id);
    if (!res.ok) {
      setToApprove((prev) => (!prev || prev.some((x) => x.id === id) ? prev : [...prev, row].sort((a, b) => a.createdAt.localeCompare(b.createdAt))));
      const who = row.requesterName || row.requesterEmail || "this person";
      setApproveError(`Couldn't ${action} ${who}'s request. ${res.message ?? ""}`.trim());
    }
    if (deciding.current.size === 0) { loadApprovals(); loadMine(); }
  }
  const waiting = toApprove ?? [];
  // The popup closes itself once the last request is decided.
  useEffect(() => { if (reviewOpen && toApprove && toApprove.length === 0) setReviewOpen(false); }, [reviewOpen, toApprove]);

  // Who's in for the whole team is on Home and Team Records > Attendance (admins).
  const tabs: { key: AttendanceTab; label: string }[] = [
    { key: "apply", label: "Apply" },
    { key: "me", label: "Attendance" },
  ];

  return (
    <>
      {tab === "team" ? (
        <header className="pg-head att-pg-head">
          <button type="button" className="rda-back" onClick={() => setTab(lastTab)}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6" /></svg>
            Back to Attendance
          </button>
          <div className="att-pg-top">
            <h1 className="pg-title">Team Records</h1>
          </div>
        </header>
      ) : (
        <header className="pg-head att-pg-head">
          <div className="att-pg-top">
            <h1 className="pg-title">Attendance</h1>
            <div className="rda-head-btns">
              {/* "View team attendance" only. Not rendered for anyone else, and every action behind it refuses them on the server too. */}
              {canTeam && (
                <button type="button" className="pg-btn" onClick={() => setTab("team")}>
                  <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.5 3.4-5 6.5-5s5.7 1.5 6.5 5M16 4.5a3.5 3.5 0 0 1 0 7M18 15c2 .6 3.2 2.2 3.5 5" /></svg>
                  Team Records
                </button>
              )}
              <button type="button" className="pg-btn" aria-haspopup="dialog" onClick={() => setHolOpen(true)}>
                <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
                Holidays
              </button>
            </div>
          </div>
          <nav className="att-tabs" role="tablist" aria-label="Sections">
            {tabs.map((t) => (
              <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={`att-tab${tab === t.key ? " on" : ""}`} onClick={() => setTab(t.key)}>{t.label}</button>
            ))}
          </nav>
        </header>
      )}

      <div className="pg-body">
        {/* Requests waiting on this approver: a bar right under the tabs, only while some are pending. Review opens them in a popup. */}
        {isApprover && waiting.length > 0 && <ApprovalBar rows={waiting} onReview={() => setReviewOpen(true)} />}
        {isApprover && approveError && !reviewOpen && <div className="rda-note is-err rda-ab-err" role="alert">{approveError}</div>}

        {/* Your own week, the way Who's in shows it: one row, Monday to Sunday. */}
        {tab === "me" && (SHOW_CLOCK_LIST ? <MyDays requests={mine} holidays={holidays} /> : <TeamBoard mine />)}

        {tab === "apply" && (
          <>
            {balances && <BalanceCard b={balances} />}
            <div className="rda-apply-cols">
              {canRequest
                ? <ApplyForm balances={balances} onSubmitted={() => { loadBalances(); loadMine(); }} />
                : <div className="rda-note is-info" role="status">Requesting leave isn&rsquo;t turned on for you yet. Ask an admin to turn on Request leave.</div>}
              <RequestList rows={mine} error={mineError} onCancel={cancel} />
            </div>
          </>
        )}

        {tab === "team" && canTeam && (
          <>
            <div className="rda-seg" role="group" aria-label="Team view">
              {([["records", "Leave records"], ["balances", "Leave balances"], ["attendance", "Attendance"]] as const).map(([k, label]) => (
                <button key={k} type="button" className={teamView === k ? "on" : ""} aria-pressed={teamView === k} onClick={() => setTeamView(k)}>{label}</button>
              ))}
            </div>
            {teamView === "records" ? <TeamRecords canEdit={canEditTeam} /> : teamView === "balances" ? <TeamBalances canEdit={canEditTeam} /> : <TeamAttendance canEdit={canEditTeam} />}
          </>
        )}

      </div>
      {reviewOpen && waiting.length > 0 && (
        <ReviewPopup rows={waiting} error={approveError} onDecide={decide} onClose={() => setReviewOpen(false)} />
      )}
      {holOpen && <HolidaysPopup rows={holidays} canEdit={canEditHolidays} onChange={loadHolidays} onClose={() => setHolOpen(false)} />}
    </>
  );
}

const INBOX = <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 12h-6l-2 3h-4l-2-3H2" /><path d="M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z" /></svg>;

/** "Oshin Gyati": the first two words of a name, so long names stay short in the bar. */
function shortName(r: LeaveWfhRow): string {
  return (r.requesterName || r.requesterEmail || "Someone").split(/\s+/).slice(0, 2).join(" ");
}
/** "14 Dec", "2 - 3 Jan", "30 Dec - 2 Jan". */
function reqDates(r: LeaveWfhRow): string {
  if (r.startDate === r.endDate) return dayMonth(r.startDate);
  const [y1, m1, d1] = r.startDate.split("-").map(Number);
  const [y2, m2] = r.endDate.split("-").map(Number);
  return y1 === y2 && m1 === m2 ? `${d1} - ${dayMonth(r.endDate)}` : `${dayMonth(r.startDate)} - ${dayMonth(r.endDate)}`;
}

/** The bar under the tabs: how many leave requests wait on you, and from whom. */
function ApprovalBar({ rows, onReview }: { rows: LeaveWfhRow[]; onReview: () => void }) {
  const n = rows.length;
  const names = [...new Set(rows.map(shortName))];
  const who = names.length <= 2 ? names.join(" and ") : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
  return (
    <section className="rda-ab" aria-label="Leave requests waiting for you">
      <span className="rda-ab-ico" aria-hidden="true">{INBOX}</span>
      <div className="rda-ab-text">
        <div className="rda-ab-title">{n === 1 ? "1 leave request is waiting for you" : `${n} leave requests are waiting for you`}</div>
        <div className="rda-ab-sub">{who}</div>
      </div>
      <button type="button" className="pg-btn primary rda-ab-btn" aria-haspopup="dialog" onClick={onReview}>Review</button>
    </section>
  );
}

/** "Waiting for your approval": each request with Deny and Approve. Phones get it full screen. */
function ReviewPopup({ rows, error, onDecide, onClose }: {
  rows: LeaveWfhRow[]; error: string | null; onDecide: (id: string, action: "approve" | "deny") => void; onClose: () => void;
}) {
  const dimRef = useRef<HTMLDivElement>(null);
  useEscapeTop(dimRef, onClose);
  const mounted = useMounted();
  if (!mounted) return null;
  const n = rows.length;
  return createPortal(
    <div ref={dimRef} className="rda-rv-dim" onClick={onClose}>
      <div className="rda-rv" role="dialog" aria-modal="true" aria-labelledby="rda-rv-h" onClick={(e) => e.stopPropagation()}>
        <div className="rda-rv-head">
          <div className="rda-rv-titles">
            <h2 id="rda-rv-h" className="rda-rv-title">Waiting for your approval</h2>
            <div className="rda-rv-sub">{n} request{n === 1 ? "" : "s"}</div>
          </div>
          <button type="button" className="rda-rv-x" aria-label="Close" onClick={onClose} autoFocus>{X_ICON}</button>
        </div>
        <div className="rda-rv-body">
          {error && <div className="rda-note is-err rda-rv-err" role="alert">{error}</div>}
          {rows.map((r) => {
            const name = r.requesterName || r.requesterEmail || "Someone";
            const meta = [typeLabelOf(r), reqDates(r), r.days > 0 ? `${r.days} day${r.days === 1 ? "" : "s"}` : null].filter(Boolean).join(" · ");
            return (
              <div key={r.id} className="rda-rv-req">
                <PersonAvatar name={name} userId={r.requesterId} size={32} />
                <div className="rda-rv-main">
                  <div className="rda-rv-name">{name}</div>
                  <div className="rda-rv-meta">{meta}</div>
                  {r.reason && <div className="rda-rv-note">&ldquo;{r.reason}&rdquo;</div>}
                </div>
                <div className="rda-rv-btns">
                  <button type="button" className="pg-btn rda-rv-btn" onClick={() => onDecide(r.id, "deny")} aria-label={`Deny ${name}'s request`}>Deny</button>
                  <button type="button" className="pg-btn primary rda-rv-btn" onClick={() => onDecide(r.id, "approve")} aria-label={`Approve ${name}'s request`}>Approve</button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * Your month, day by day: office swipes and online clock-ins, with leave,
 * WFH and holiday labels. Someone working from home today gets one button on
 * today's row: Clock in, then Clock out (each tap records one event, same as
 * a badge swipe, so the count of today's entries says which one comes next).
 */
function MyDays({ requests, holidays }: { requests: LeaveWfhRow[] | null; holidays: HolidayRow[] | null }) {
  const today = todayIST();
  const thisMonth = today.slice(0, 7);
  const [month, setMonth] = useState(thisMonth); // YYYY-MM
  const [rows, setRows] = useState<AttendanceEventRow[] | null>(null);
  // Starts unknown (not "true") so the button never flashes for someone in the office.
  const [canClockIn, setCanClockIn] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  // The past day whose forgotten clock out is being added (popup open).
  const [addOut, setAddOut] = useState<{ date: string; lastIn: string } | null>(null);
  const [pending, startTransition] = useTransition();

  function load(m = month) {
    startTransition(async () => {
      const res = await myAttendanceAction(`${m}-01`);
      if (res.ok) { setRows(res.rows); setCanClockIn(res.canClockIn); setError(null); }
      else setError(res.message);
    });
  }
  useEffect(() => { setRows(null); load(month); }, [month]); // eslint-disable-line react-hooks/exhaustive-deps

  function tap(clockIn: boolean) {
    startTransition(async () => {
      const res = await (clockIn ? clockInAction() : clockOutAction());
      if (!res.ok) setError(res.message); else load(month);
    });
  }

  // Entries per day, and which entries were added afterwards (a forgotten clock out).
  const times = new Map<string, string[]>();
  const later = new Set<string>();
  for (const r of rows ?? []) {
    times.set(r.date, [...(times.get(r.date) ?? []), r.time]);
    if (r.addedLater) later.add(r.time);
  }
  // Approved leave and WFH, and holidays, per day of this month.
  type DayTag = { text: string; kind: "holiday" | "wfh" | "leave" };
  const tag = new Map<string, DayTag>();
  const holidaySet = new Set<string>();
  for (const h of holidays ?? []) if (h.date.startsWith(month)) { tag.set(h.date, { text: `Holiday · ${h.label}`, kind: "holiday" }); holidaySet.add(h.date); }
  const away = new Set<string>();
  for (const q of requests ?? []) {
    if (q.status !== "APPROVED" || q.type === "COMPOFF") continue;
    for (let d = q.startDate; d <= q.endDate; d = addDays(d, 1)) {
      if (!d.startsWith(month)) continue;
      tag.set(d, q.type === "WFH" ? { text: "WFH", kind: "wfh" } : { text: typeLabelOf(q), kind: "leave" });
      away.add(d);
    }
  }
  // The month's working days: every day but Sundays and holidays.
  const [my, mm] = month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(my, mm, 0)).getUTCDate();
  let working = 0;
  for (let i = 1; i <= daysInMonth; i++) {
    const iso = `${month}-${pad2(i)}`;
    if (new Date(Date.UTC(my, mm - 1, i)).getUTCDay() !== 0 && !holidaySet.has(iso)) working++;
  }
  // The days to show: any day with entries or a label, plus today; nothing after today.
  const days = [...new Set([...times.keys(), ...tag.keys(), ...(today.startsWith(month) ? [today] : [])])]
    .filter((d) => d <= today)
    .sort()
    .reverse();

  const todayCount = times.get(today)?.length ?? 0;
  const showClock = canClockIn === true;
  const monthName = `${MONTH_FULL[mm - 1]} ${my}`;
  const chev = (open: boolean) => (
    <svg className="att-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={open ? "m6 9 6 6 6-6" : "m9 6 6 6-6 6"} /></svg>
  );

  return (
    <section className="pg-card" aria-labelledby="att-month-h">
      <div className="pg-card-head">
        <span className="pg-ico" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
        </span>
        <div className="pg-card-titles">
          <h2 id="att-month-h" className="pg-card-title">{monthName}</h2>
          <div className="pg-card-sub">{working} working days · {away.size} on leave or WFH</div>
        </div>
        <div className="att-month-nav">
          <MonthPicker value={month} onChange={setMonth} max={thisMonth} current={thisMonth} showArrows aria-label="Month" className="rdm-month" />
        </div>
      </div>
      {error && <p className="pg-empty fp-error" role="alert">{error}</p>}
      {!rows ? (
        <p className="pg-empty">Loading…</p>
      ) : days.length === 0 ? (
        <p className="pg-empty">Nothing recorded this month.</p>
      ) : (
        <div className="sb-scroll">
          <table className="sb-t att-t">
            <thead>
              <tr>
                <th scope="col" style={{ width: "38%" }}>Date</th>
                <th scope="col" style={{ width: "42%" }}>First and last entry</th>
                <th scope="col" style={{ width: "20%" }}>Total</th>
              </tr>
            </thead>
            <tbody>
              {days.map((d) => {
                const t = [...(times.get(d) ?? [])].sort();
                const first = t.length ? hm(t[0]) : null;
                const isToday = d === today;
                const live = isToday && t.length % 2 === 1;
                const last = t.length > 1 && !live ? hm(t[t.length - 1]) : null;
                const span = spanLabel(t);
                const isOpen = open.has(d) && t.length > 0;
                const tg = tag.get(d);
                const toggle = () => t.length && setOpen((prev) => { const n = new Set(prev); if (n.has(d)) n.delete(d); else n.add(d); return n; });
                return (
                  <Fragment key={d}>
                    <tr className={t.length ? "att-tr has-times" : "att-tr"} onClick={toggle} aria-expanded={t.length ? isOpen : undefined}>
                      <td>
                        <span className="att-day">
                          {t.length ? (
                            <button type="button" className="att-toggle" aria-label={`${isOpen ? "Hide" : "Show"} every entry on ${dayMonth(d)}`}
                              onClick={(e) => { e.stopPropagation(); toggle(); }}>{chev(isOpen)}</button>
                          ) : <span className="att-toggle is-off">{chev(false)}</span>}
                          <span>
                            <span className="att-dnum">{dayMonth(d)}</span>{" "}
                            <span className="att-dwk">{fmtWeekday(d).slice(0, 3)}</span>
                            {isToday && <span className="att-dtoday"> · today</span>}
                          </span>
                          {tg && <span className={`att-tag is-${tg.kind}`}>{tg.text}</span>}
                        </span>
                      </td>
                      <td>
                        {first ? (
                          <>{first}{live ? " - now" : last ? ` - ${last}` : ""} <span className="att-dwk">· {t.length} entr{t.length === 1 ? "y" : "ies"}</span></>
                        ) : isToday && showClock ? <span className="att-dwk">Not clocked in yet</span> : <span className="att-dwk">-</span>}
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        {isToday && (showClock || live) ? (
                          <span className="att-tot-live">
                            {live && <span className="att-live">In progress</span>}
                            {showClock && (todayCount % 2 === 0
                              ? <button type="button" className="pg-btn primary" disabled={pending} onClick={() => tap(true)}>{CLOCK}Clock in</button>
                              : <button type="button" className="pg-btn" disabled={pending} onClick={() => tap(false)}>{CLOCK}Clock out</button>)}
                          </span>
                        ) : !isToday && t.length % 2 === 1 ? (
                          // A past day left on a clock in: add the clock out that was missed.
                          <button type="button" className="pg-btn rdm-addout" onClick={() => setAddOut({ date: d, lastIn: t[t.length - 1] })}>{CLOCK}Add clock out</button>
                        ) : span ? span : <span className="att-dwk">-</span>}
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="att-times-tr">
                        <td colSpan={3}>
                          <div className="att-line" aria-label={`Every entry on ${dayMonth(d)}`}>
                            {t.map((x, i) => (
                              <div key={i} className="att-ev">
                                <span className={`att-ev-dot${i % 2 ? " is-out" : ""}`} />
                                <span className="att-ev-time">{hm(x)}</span>
                                <span className="att-ev-what">{i % 2 ? "Clock out" : "Clock in"}</span>
                                {later.has(x) && <span className="rdm-later">Added later</span>}
                              </div>
                            ))}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {addOut && (
        <AddClockOutDialog date={addOut.date} lastIn={addOut.lastIn} onClose={() => setAddOut(null)}
          onSaved={() => { setAddOut(null); setOpen((prev) => new Set(prev).add(addOut.date)); load(month); }} />
      )}
    </section>
  );
}

/**
 * The small popup behind "Add clock out" on a past day: the day is fixed, the
 * time has to come after the day's last clock in (the server checks the same).
 */
function AddClockOutDialog({ date, lastIn, onClose, onSaved }: { date: string; lastIn: string; onClose: () => void; onSaved: () => void }) {
  const [time, setTime] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const dimRef = useRef<HTMLDivElement>(null);
  useEscapeTop(dimRef, () => { if (!pending) onClose(); });
  const mounted = useMounted();
  // Earliest pickable minute: the one after the last clock in.
  const [lh, lm] = hhmmIST(lastIn).split(":").map(Number);
  const firstMin = lh * 60 + lm + 1;
  const min = firstMin < 24 * 60 ? `${pad2(Math.floor(firstMin / 60))}:${pad2(firstMin % 60)}` : "23:59";

  function save() {
    if (!time) { setError("Pick the time you clocked out."); return; }
    setError(null);
    startTransition(async () => {
      const r = await addMissingClockOutAction({ date, time });
      if (r.ok) onSaved(); else setError(r.message);
    });
  }

  if (!mounted) return null;
  return createPortal(
    <div ref={dimRef} className="rdm-dim" onClick={() => { if (!pending) onClose(); }}>
      <div className="ui-cf rdm-cf" role="dialog" aria-modal="true" aria-labelledby="rdm-out-h" onClick={(e) => e.stopPropagation()}>
        <h3 id="rdm-out-h" className="ui-cf-title">Add clock out</h3>
        <p className="ui-cf-body rdm-cf-sub">{dayMonth(date)} {fmtWeekday(date).slice(0, 3)} · you clocked in at {hm(lastIn)} and didn&apos;t clock out.</p>
        <div className="rda-field rdm-cf-field">
          <span id="rdm-out-l">Clock out time</span>
          <TimePicker value={time} onChange={(v) => { setTime(v); setError(null); }} min={min} max="23:59" aria-labelledby="rdm-out-l" />
          <span className="rda-hint">Any time after {hm(lastIn)} that day.</span>
        </div>
        {error && <p className="rdm-cf-err" role="alert">{error}</p>}
        <div className="ui-cf-btns">
          <button type="button" className="ui-btn" onClick={onClose} disabled={pending}>Cancel</button>
          <button type="button" className="ui-btn is-primary" onClick={save} disabled={pending || !time}>{pending ? "Saving…" : "Add clock out"}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

const CLOCK = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;

const DOTS = <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>;

/** The "..." on a holiday row in edit mode: Rename, Change date, Remove ("Edit Holidays" only; the server checks that too). */
function HolidayMenu({ label, pending, onRename, onMove, onRemove }: { label: string; pending: boolean; onRename: () => void; onMove: () => void; onRemove: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const pick = (fn: () => void) => () => { setOpen(false); fn(); };
  return (
    <span className="rda-more-wrap">
      <button ref={ref} type="button" className="rda-more" aria-label={`More actions for ${label}`} title="More actions" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{DOTS}</button>
      <Floating anchor={ref} open={open} onClose={() => setOpen(false)} align="right" gap={4} className="rda-menu" role="menu">
        <button type="button" role="menuitem" disabled={pending} onClick={pick(onRename)}>Rename</button>
        <button type="button" role="menuitem" disabled={pending} onClick={pick(onMove)}>Change date</button>
        <button type="button" role="menuitem" className="is-danger" disabled={pending} onClick={pick(onRemove)}>Remove</button>
      </Floating>
    </span>
  );
}

/**
 * The holiday calendar as a centred popup over the Attendance page. Everyone
 * sees the same read-only list; "Edit Holidays" holders (and the Super Admin)
 * get "Edit", which shows the add row and each row's "..." menu, and turns
 * into "Done". The server checks the same on every change, and removing a holiday is soft (the row is kept).
 */
function HolidaysPopup({ rows, canEdit, onChange, onClose }: { rows: HolidayRow[] | null; canEdit: boolean; onChange: () => void; onClose: () => void }) {
  const [editing, setEditing] = useState(false);
  const [date, setDate] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  // The row being renamed or moved: its id, the field to focus, and the draft values.
  const [edit, setEdit] = useState<{ id: string; focus: "name" | "date"; date: string; label: string } | null>(null);
  const [removing, setRemoving] = useState<HolidayRow | null>(null);
  const [pending, startTransition] = useTransition();
  const dimRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  useEscapeTop(dimRef, () => { if (edit) setEdit(null); else onClose(); });
  const mounted = useMounted();
  useEffect(() => { if (edit?.focus === "name") nameRef.current?.focus(); }, [edit?.id, edit?.focus]);

  const today = todayIST();
  const nextId = rows?.find((r) => r.date >= today)?.id;

  function add() {
    setError(null);
    startTransition(async () => {
      const r = await addHolidayAction(date, name);
      if (!r.ok) { setError(r.message); return; }
      setDate(""); setName(""); onChange();
    });
  }
  function saveEdit() {
    if (!edit) return;
    setError(null);
    startTransition(async () => {
      const r = await updateHolidayAction({ id: edit.id, date: edit.date, label: edit.label });
      if (!r.ok) { setError(r.message); return; }
      setEdit(null); onChange();
    });
  }
  function remove(id: string) {
    setError(null);
    startTransition(async () => {
      const r = await removeHolidayAction(id);
      setRemoving(null);
      if (!r.ok) setError(r.message); else onChange();
    });
  }

  // One group per year, oldest first.
  const years = new Map<string, HolidayRow[]>();
  for (const r of rows ?? []) years.set(r.date.slice(0, 4), [...(years.get(r.date.slice(0, 4)) ?? []), r]);
  const yearList = [...years.entries()].sort((a, b) => a[0].localeCompare(b[0]));

  if (!mounted) return null;
  return createPortal(
    <div ref={dimRef} className="flt-dim is-center rdm-hol-dim" onClick={onClose}>
      <div className="flt-dialog rdm-hol" role="dialog" aria-modal="true" aria-labelledby="rdm-hol-h" onClick={(e) => e.stopPropagation()}>
        <div className="flt-dialog-head">
          <h3 id="rdm-hol-h" className="flt-dialog-title">Holidays</h3>
          <span className="rdm-hol-acts">
            {canEdit && (
              <button type="button" className="pg-btn" aria-pressed={editing} onClick={() => { setEditing((v) => !v); setEdit(null); setError(null); }}>
                {editing ? "Done" : (
                  <>
                    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4z" /></svg>
                    Edit
                  </>
                )}
              </button>
            )}
            <button type="button" className="flt-x" aria-label="Close" onClick={onClose}>{X_ICON}</button>
          </span>
        </div>
        <div className="flt-dialog-body">
          {error && <div className="rda-note is-err rdm-hol-note" role="alert">{error}</div>}
          {canEdit && editing && (
            <div className="rdm-hol-add">
              <div className="rda-field rdm-hol-add-date">
                <label htmlFor="rdm-hol-date">Date</label>
                <DatePicker flow quick={false} id="rdm-hol-date" value={date} placeholder="Select a date" onChange={setDate} />
              </div>
              <label className="rda-field rdm-hol-add-name" htmlFor="rdm-hol-name">
                Name
                <input id="rdm-hol-name" className="rda-input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="e.g. Diwali"
                  onKeyDown={(e) => { if (e.key === "Enter" && date && name.trim()) add(); }} />
              </label>
              <button type="button" className="pg-btn primary rda-h36" disabled={pending || !date || !name.trim()} onClick={add}>Add</button>
            </div>
          )}
          {!rows ? (
            <p className="pg-empty">Loading…</p>
          ) : rows.length === 0 ? (
            <p className="pg-empty">No holidays added yet.</p>
          ) : yearList.map(([year, list]) => (
            <section key={year} className="rdm-hol-year" aria-labelledby={`rdm-hol-${year}`}>
              <h4 id={`rdm-hol-${year}`} className="rdm-hol-yh">{year} <span>· {list.length} day{list.length === 1 ? "" : "s"}</span></h4>
              {list.map((r) => {
                const past = r.date < today;
                if (editing && edit?.id === r.id) {
                  return (
                    <div key={r.id} className="rdm-hol-edit">
                      <div className="rdm-hol-add-date">
                        <DatePicker flow quick={false} value={edit.date} onChange={(v) => setEdit({ ...edit, date: v })} />
                      </div>
                      <input ref={nameRef} className="rda-input rdm-hol-add-name" aria-label="Holiday name" value={edit.label} maxLength={80}
                        onChange={(e) => setEdit({ ...edit, label: e.target.value })}
                        onKeyDown={(e) => { if (e.key === "Enter" && edit.date && edit.label.trim()) saveEdit(); }} />
                      <span className="rdm-hol-edit-btns">
                        <button type="button" className="pg-btn rda-h36" disabled={pending} onClick={() => setEdit(null)}>Cancel</button>
                        <button type="button" className="pg-btn primary rda-h36" disabled={pending || !edit.date || !edit.label.trim()} onClick={saveEdit}>Save</button>
                      </span>
                    </div>
                  );
                }
                return (
                  <div key={r.id} className={`rda-row-item rda-hol-row rdm-hol-row${past ? " is-past" : ""}`}>
                    <span className="rda-hol-date"><span className="rda-hol-d">{dayMonth(r.date)}</span> <span className="rda-hol-wk">{fmtWeekday(r.date).slice(0, 3)}</span></span>
                    <span className="rda-hol-name">{r.label}</span>
                    {r.id === nextId && <span className="att-tag is-holiday">Next</span>}
                    {canEdit && editing && (
                      <HolidayMenu label={r.label} pending={pending}
                        onRename={() => setEdit({ id: r.id, focus: "name", date: r.date, label: r.label })}
                        onMove={() => setEdit({ id: r.id, focus: "date", date: r.date, label: r.label })}
                        onRemove={() => setRemoving(r)} />
                    )}
                  </div>
                );
              })}
            </section>
          ))}
        </div>
      </div>
      {removing && (
        <ConfirmDialog
          title={`Remove ${removing.label}?`}
          body={`${dayMonth(removing.date)} ${removing.date.slice(0, 4)} will count as a normal working day again.`}
          confirmLabel="Remove"
          pendingLabel="Removing…"
          pending={pending}
          onConfirm={() => remove(removing.id)}
          onCancel={() => setRemoving(null)}
        />
      )}
    </div>,
    document.body,
  );
}

"use client";

import { useEffect, useState, useTransition } from "react";
import {
  myAttendanceAction,
  clockInAction,
  clockOutAction,
  myLeaveBalancesAction,
  myLeaveWfhRequestsAction,
  requestsToApproveAction,
  decideLeaveWfhAction,
  cancelLeaveWfhAction,
  holidayCalendarAction,
  addHolidayAction,
  removeHolidayAction,
  type AttendanceEventRow,
  type LeaveBalances,
  type LeaveWfhRow,
  type HolidayRow,
} from "@/app/leave-attendance-actions";
import { TeamAttendance } from "./team-attendance";
import { TeamBalances, TeamRecords } from "../leaves/team-leaves";
import { BalanceCard, ApplyForm, RequestList, Approvals } from "../leaves/leaves-client";
import { TYPE_LABEL } from "../leaves/leave-format";
import { DatePicker } from "../timeoff/timeoff-client";
import { TZ, pad2, todayIST, fmtWeekday, spanLabel } from "./attendance-format";

export type AttendanceTab = "me" | "apply" | "team" | "holidays";
export type TeamView = "attendance" | "balances" | "records";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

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

export function AttendanceClient({ isAdmin, isApprover, initialTab = "me", initialTeamView = "attendance" }: {
  isAdmin: boolean; isApprover: boolean; initialTab?: AttendanceTab; initialTeamView?: TeamView;
}) {
  const [tab, setTab] = useState<AttendanceTab>(initialTab);
  const [teamView, setTeamView] = useState<TeamView>(initialTeamView);
  const [balances, setBalances] = useState<LeaveBalances | null>(null);
  const [mine, setMine] = useState<LeaveWfhRow[] | null>(null);
  const [mineError, setMineError] = useState<string | null>(null);
  const [toApprove, setToApprove] = useState<LeaveWfhRow[] | null>(null);
  const [approveError, setApproveError] = useState<string | null>(null);
  const [holidays, setHolidays] = useState<HolidayRow[] | null>(null);
  const [, startTransition] = useTransition();

  function loadBalances() {
    startTransition(async () => { const r = await myLeaveBalancesAction(); if (r.ok) setBalances(r.balances); });
  }
  function loadMine() {
    startTransition(async () => { const r = await myLeaveWfhRequestsAction(); if (r.ok) setMine(r.rows); else setMineError(r.message); });
  }
  function loadApprovals() {
    if (!isApprover) return;
    startTransition(async () => { const r = await requestsToApproveAction(); if (r.ok) setToApprove(r.rows); else setApproveError(r.message); });
  }
  function loadHolidays() {
    startTransition(async () => { const r = await holidayCalendarAction(); if (r.ok) setHolidays(r.rows); });
  }
  useEffect(() => { loadBalances(); loadMine(); loadApprovals(); loadHolidays(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the URL in step with the tab, so a reload or a shared link opens the same view.
  useEffect(() => {
    const u = new URL(window.location.href);
    if (tab === "me") u.searchParams.delete("tab"); else u.searchParams.set("tab", tab);
    if (tab === "team" && teamView !== "attendance") u.searchParams.set("view", teamView); else u.searchParams.delete("view");
    window.history.replaceState(null, "", u.pathname + u.search);
  }, [tab, teamView]);

  function cancel(id: string) {
    startTransition(async () => { const r = await cancelLeaveWfhAction(id); if (!r.ok) setMineError(r.message); else loadMine(); });
  }
  function decide(id: string, action: "approve" | "deny") {
    startTransition(async () => { const r = await decideLeaveWfhAction(id, action); if (!r.ok) setApproveError(r.message); else loadApprovals(); });
  }

  const tabs: { key: AttendanceTab; label: string }[] = [
    { key: "me", label: "Attendance" },
    { key: "apply", label: "Apply" },
    // Admin-only. Not rendered for anyone else, and every action behind it refuses non-admins on the server too.
    ...(isAdmin ? [{ key: "team" as const, label: "Team" }] : []),
  ];

  return (
    <>
      <header className="att-head">
        <div>
          <h1 className="fl-title">Attendance</h1>
          <p className="fl-sub">Clock in, see your days, and ask for leave or work from home.</p>
        </div>
        <button type="button" className={`fl-btn ghost att-hol-btn${tab === "holidays" ? " is-on" : ""}`} aria-pressed={tab === "holidays"}
          onClick={() => setTab(tab === "holidays" ? "me" : "holidays")}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2z" /></svg>
          Holidays
        </button>
      </header>

      {/* Requests waiting on this manager, right at the top - only when there are some. */}
      {isApprover && (approveError || (toApprove && toApprove.length > 0)) && (
        <Approvals rows={toApprove} error={approveError} onDecide={decide} />
      )}

      <div className="fl-tabs" role="tablist" aria-label="Attendance">
        {tabs.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}>{t.label}</button>
        ))}
      </div>

      {tab === "me" && <MyDays requests={mine} holidays={holidays} />}

      {tab === "apply" && (
        <div className="att-apply">
          {balances && <BalanceCard b={balances} />}
          <ApplyForm balances={balances} onSubmitted={() => { loadBalances(); loadMine(); }} />
          <section aria-labelledby="fp-mine-h">
            <div className="fp-sec-head">
              <h2 id="fp-mine-h" className="fl-h">My requests</h2>
              <span className="fl-count">{mine?.length ?? 0}</span>
            </div>
            <RequestList rows={mine} error={mineError} onCancel={cancel} />
          </section>
        </div>
      )}

      {tab === "team" && isAdmin && (
        <>
          <div className="fp-seg" role="group" aria-label="Team view" style={{ alignSelf: "flex-start" }}>
            <button type="button" aria-pressed={teamView === "attendance"} onClick={() => setTeamView("attendance")}>Attendance</button>
            <button type="button" aria-pressed={teamView === "balances"} onClick={() => setTeamView("balances")}>Leave balances</button>
            <button type="button" aria-pressed={teamView === "records"} onClick={() => setTeamView("records")}>Leave records</button>
          </div>
          {teamView === "attendance" ? <TeamAttendance /> : teamView === "balances" ? <TeamBalances /> : <TeamRecords />}
        </>
      )}

      {tab === "holidays" && <Holidays rows={holidays} isAdmin={isAdmin} onChange={loadHolidays} />}
    </>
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
  function shift(n: number) {
    const [y, m] = month.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    setMonth(`${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`);
  }

  // Entries per day.
  const times = new Map<string, string[]>();
  for (const r of rows ?? []) times.set(r.date, [...(times.get(r.date) ?? []), r.time]);
  // Approved leave and WFH, and holidays, per day of this month.
  const label = new Map<string, string>();
  for (const h of holidays ?? []) if (h.date.startsWith(month)) label.set(h.date, h.label);
  for (const q of requests ?? []) {
    if (q.status !== "APPROVED" || q.type === "COMPOFF") continue;
    for (let d = q.startDate; d <= q.endDate; d = addDays(d, 1)) if (d.startsWith(month)) label.set(d, TYPE_LABEL[q.type]);
  }
  // The days to show: any day with entries or a label, plus today; nothing after today.
  const days = [...new Set([...times.keys(), ...label.keys(), ...(today.startsWith(month) ? [today] : [])])]
    .filter((d) => d <= today)
    .sort()
    .reverse();

  const todayCount = times.get(today)?.length ?? 0;
  const showClock = canClockIn === true;
  // The last two years, newest first, for the month dropdown.
  const monthOptions: string[] = [];
  for (let i = 0; i < 24; i++) {
    const [ty, tm] = thisMonth.split("-").map(Number);
    const d = new Date(Date.UTC(ty, tm - 1 - i, 1));
    monthOptions.push(`${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`);
  }
  if (!monthOptions.includes(month)) monthOptions.push(month);

  return (
    <section aria-label="Your attendance">
      {error && <div className="fp-error" role="alert" style={{ marginBottom: 10 }}>{error}</div>}
      <div className="att-month">
        <button type="button" className="fl-icon-btn" aria-label="Previous month" onClick={() => shift(-1)}>
          <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
        <select className="fl-input att-month-select" aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value)}>
          {monthOptions.map((o) => <option key={o} value={o}>{MONTH_FULL[Number(o.slice(5)) - 1]} {o.slice(0, 4)}</option>)}
        </select>
        <button type="button" className="fl-icon-btn" aria-label="Next month" disabled={month >= thisMonth} onClick={() => shift(1)}>
          <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M9 18l6-6-6-6" /></svg>
        </button>
      </div>
      {!rows ? (
        <p className="fl-empty" style={{ margin: 0 }}>Loading…</p>
      ) : days.length === 0 ? (
        <p className="fl-empty" style={{ margin: 0 }}>Nothing recorded this month.</p>
      ) : (
        <div>
          <div aria-hidden="true" className="att-cols"><span className="att-c-date">Date</span><span className="att-c-mid">First and last entry</span><span className="att-c-tot">Total</span></div>
          {days.map((d) => {
            const t = times.get(d) ?? [];
            const ms = t.map((x) => new Date(x).getTime());
            const first = t.length ? hm(new Date(Math.min(...ms)).toISOString()) : null;
            const last = t.length > 1 ? hm(new Date(Math.max(...ms)).toISOString()) : null;
            const isToday = d === today;
            const span = spanLabel(t);
            const isOpen = open.has(d);
            const toggle = () => t.length && setOpen((prev) => { const n = new Set(prev); if (n.has(d)) n.delete(d); else n.add(d); return n; });
            return (
              <div key={d}>
                <div className={`att-row${isToday ? " is-today" : ""}${t.length ? " has-times" : ""}`} onClick={toggle} aria-expanded={t.length ? isOpen : undefined}>
                  <span className="att-c-date">
                    <span className="att-date">{dayMonth(d)}</span>
                    <span className="att-sub">{fmtWeekday(d)}{isToday ? " · today" : ""}</span>
                  </span>
                  <span className="att-c-mid">
                    {label.get(d) && <span className="fl-chip">{label.get(d)}</span>}
                    {first
                      ? <span className="att-span">{first}{last ? ` - ${last}` : ""}</span>
                      : isToday && showClock ? <span className="fl-muted">Not clocked in yet</span> : null}
                    {t.length > 0 && <span className="att-sub">{t.length} entr{t.length === 1 ? "y" : "ies"}</span>}
                  </span>
                  <span className="att-c-tot" onClick={(e) => e.stopPropagation()}>
                    {isToday && showClock ? (
                      todayCount % 2 === 0
                        ? <button type="button" className="fl-btn sm" disabled={pending} onClick={() => tap(true)}>Clock in</button>
                        : <button type="button" className="fl-btn ghost sm" disabled={pending} onClick={() => tap(false)}>Clock out</button>
                    ) : (
                      <b className={span ? "" : "fl-muted"}>{span ?? (isToday && t.length ? "In progress" : "-")}</b>
                    )}
                  </span>
                </div>
                {isOpen && (
                  <div className="fp-times att-times" aria-label={`Every entry on ${dayMonth(d)}`}>
                    {[...t].reverse().map((x, i) => <span key={i} className="fp-time">{hm(x)}</span>)}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

/** The holiday calendar: everyone sees it; admins add and remove days (the server checks that too). */
function Holidays({ rows, isAdmin, onChange }: { rows: HolidayRow[] | null; isAdmin: boolean; onChange: () => void }) {
  const [date, setDate] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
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
  function remove(id: string) {
    startTransition(async () => { const r = await removeHolidayAction(id); if (!r.ok) setError(r.message); else onChange(); });
  }

  // Grouped by year, newest year first.
  const years = new Map<string, HolidayRow[]>();
  for (const r of rows ?? []) years.set(r.date.slice(0, 4), [...(years.get(r.date.slice(0, 4)) ?? []), r]);
  const yearList = [...years.entries()].sort((a, b) => b[0].localeCompare(a[0]));

  return (
    <section aria-label="Holidays" className="att-hol">
      {error && <div className="fp-error" role="alert">{error}</div>}
      {isAdmin && (
        <div className="att-hol-add">
          <div style={{ flex: "0 1 200px", minWidth: 160 }}>
            <label className="fp-label" htmlFor="att-hol-date">Date</label>
            <DatePicker flow id="att-hol-date" value={date} placeholder="Pick a date" onChange={setDate} />
          </div>
          <div style={{ flex: "1 1 220px", minWidth: 0 }}>
            <label className="fp-label" htmlFor="att-hol-name">Name</label>
            <input id="att-hol-name" className="fl-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Diwali"
              onKeyDown={(e) => { if (e.key === "Enter" && date && name.trim()) add(); }} />
          </div>
          <button type="button" className="fl-btn" disabled={pending || !date || !name.trim()} onClick={add}>Add holiday</button>
        </div>
      )}
      {!rows ? (
        <p className="fl-empty" style={{ margin: 0 }}>Loading…</p>
      ) : rows.length === 0 ? (
        <p className="fl-empty" style={{ margin: 0 }}>No holidays added yet.</p>
      ) : yearList.map(([year, list]) => (
        <div key={year}>
          <div className="fp-sec-head">
            <h2 className="fl-h">{year}</h2>
            <span className="fp-sec-note">Sundays are always off. These days are off too and don&rsquo;t count against leave.</span>
          </div>
          {list.map((r) => {
            const past = r.date < today;
            return (
              <div key={r.id} className={`att-row${r.id === nextId ? " is-today" : ""}`}>
                <span className="att-c-date">
                  <span className={`att-date${past ? " fl-muted" : ""}`}>{dayMonth(r.date)}</span>
                  <span className="att-sub">{fmtWeekday(r.date)}</span>
                </span>
                <span className="att-c-mid"><span className={past ? "fl-muted" : ""}>{r.label}</span>{r.id === nextId && <span className="att-next">Next</span>}</span>
                {isAdmin && <button type="button" className="fl-btn quiet sm" disabled={pending} onClick={() => remove(r.id)}>Remove</button>}
              </div>
            );
          })}
        </div>
      ))}
    </section>
  );
}

"use client";

import { Fragment, useEffect, useState, useTransition } from "react";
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
import { BalanceCard, ApplyForm, RequestList } from "../leaves/leaves-client";
import { PersonAvatar } from "../avatar";
import { typeLabelOf } from "../leaves/leave-format";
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
      <header className="pg-head att-pg-head">
        <div className="att-pg-top">
          <h1 className="pg-title">Attendance</h1>
          <button type="button" className={`pg-btn${tab === "holidays" ? " is-on" : ""}`} aria-pressed={tab === "holidays"}
            onClick={() => setTab(tab === "holidays" ? "me" : "holidays")}>
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
            Holidays
          </button>
        </div>
        <nav className="att-tabs" role="tablist" aria-label="Sections">
          {tabs.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={`att-tab${tab === t.key ? " on" : ""}`} onClick={() => setTab(t.key)}>{t.label}</button>
          ))}
        </nav>
      </header>

      <div className="pg-body">
        {/* Requests waiting on this manager, right at the top - only when there are some. */}
        {isApprover && (approveError || (toApprove && toApprove.length > 0)) && (
          <WaitingCard rows={toApprove} error={approveError} onDecide={decide} />
        )}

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
      </div>
    </>
  );
}

/** Leave and work-from-home requests waiting on this manager. */
function WaitingCard({ rows, error, onDecide }: { rows: LeaveWfhRow[] | null; error: string | null; onDecide: (id: string, action: "approve" | "deny") => void }) {
  const n = rows?.length ?? 0;
  return (
    <section className="pg-card" aria-labelledby="att-wait-h">
      <div className="pg-card-head">
        <span className="pg-ico" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 13h5l1.5 3h5L16 13h5M5 5h14l2 8v6H3v-6z" /></svg>
        </span>
        <div className="pg-card-titles">
          <h2 id="att-wait-h" className="pg-card-title">Waiting on you</h2>
          <div className="pg-card-sub">{n} request{n === 1 ? "" : "s"}</div>
        </div>
      </div>
      {error && <p className="pg-empty fp-error" role="alert">{error}</p>}
      {(rows ?? []).map((r) => {
        const who = r.requesterName || r.requesterEmail || "Someone";
        const when = r.startDate === r.endDate ? dayMonth(r.startDate) : `${dayMonth(r.startDate)} - ${dayMonth(r.endDate)}`;
        return (
          <div key={r.id} className="att-wait">
            <PersonAvatar name={who} size={28} />
            <span className="att-wait-main">
              <span className="att-wait-title">{who} · {when}</span>
              <span className="att-wait-sub">{typeLabelOf(r)}{r.reason ? <> · &ldquo;{r.reason}&rdquo;</> : null}</span>
            </span>
            <span className="att-wait-btns">
              <button type="button" className="pg-btn" onClick={() => onDecide(r.id, "deny")}>Deny</button>
              <button type="button" className="pg-btn primary" onClick={() => onDecide(r.id, "approve")}>Approve</button>
            </span>
          </div>
        );
      })}
    </section>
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
  // The last two years, newest first, for the month dropdown.
  const monthOptions: string[] = [];
  for (let i = 0; i < 24; i++) {
    const [ty, tm] = thisMonth.split("-").map(Number);
    const d = new Date(Date.UTC(ty, tm - 1 - i, 1));
    monthOptions.push(`${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`);
  }
  if (!monthOptions.includes(month)) monthOptions.push(month);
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
          <button type="button" className="pg-btn att-sq" aria-label="Previous month" onClick={() => shift(-1)}>
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m15 6-6 6 6 6" /></svg>
          </button>
          <select className="att-select" aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value)}>
            {monthOptions.map((o) => <option key={o} value={o}>{MONTH_FULL[Number(o.slice(5)) - 1]} {o.slice(0, 4)}</option>)}
          </select>
          <button type="button" className="pg-btn att-sq" aria-label="Next month" disabled={month >= thisMonth} onClick={() => shift(1)}>
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>
          </button>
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
    </section>
  );
}

const CLOCK = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;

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

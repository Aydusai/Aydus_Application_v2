"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import {
  myAttendanceAction,
  clockInAction,
  clockOutAction,
  type AttendanceEventRow,
} from "@/app/leave-attendance-actions";

const TZ = "Asia/Kolkata";

function pad2(n: number) {
  return String(n).padStart(2, "0");
}
function monthStartISO(d = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-01`;
}
function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", { timeZone: TZ, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });
}
function utcDay(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
function fmtDay(iso: string): string {
  return utcDay(iso).toLocaleDateString("en-US", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
}
function fmtWeekday(iso: string): string {
  return utcDay(iso).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long" });
}
/** Today's date in IST as YYYY-MM-DD, to match the rows' date column. */
function todayIST(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
/** First to last event of a day, as "8h 56m". */
function spanLabel(times: string[]): string | null {
  if (times.length < 2) return null;
  const ms = times.map((t) => new Date(t).getTime());
  const mins = Math.round((Math.max(...ms) - Math.min(...ms)) / 60000);
  return `${Math.floor(mins / 60)}h ${pad2(mins % 60)}m`;
}

const ICON_CLOCK = "M12 22a10 10 0 100-20 10 10 0 000 20zM12 6v6l4 2";
const ICON_OFFICE = "M6 22V4a2 2 0 012-2h8a2 2 0 012 2v18zM6 12H4a2 2 0 00-2 2v6a2 2 0 002 2h2M18 9h2a2 2 0 012 2v9a2 2 0 01-2 2h-2M10 6h4M10 10h4M10 14h4M10 18h4";

export function AttendanceClient() {
  const [rows, setRows] = useState<AttendanceEventRow[] | null>(null);
  // Starts unknown (not "true") so the buttons never flash visible for an
  // in-office employee before the real check comes back.
  const [canClockIn, setCanClockIn] = useState<boolean | null>(null);
  const [blockedReason, setBlockedReason] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function load() {
    startTransition(async () => {
      const res = await myAttendanceAction(monthStartISO());
      if (res.ok) { setRows(res.rows); setCanClockIn(res.canClockIn); setBlockedReason(res.blockedReason); setError(null); }
      else setError(res.message);
    });
  }
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps

  function clockIn() {
    startTransition(async () => {
      const res = await clockInAction();
      if (!res.ok) setError(res.message); else load();
    });
  }
  function clockOut() {
    startTransition(async () => {
      const res = await clockOutAction();
      if (!res.ok) setError(res.message); else load();
    });
  }

  // The month's events, one row per day (rows arrive newest first, so the
  // days and the times inside each day stay newest first too).
  const days: { date: string; times: string[] }[] = [];
  for (const r of rows ?? []) {
    const last = days[days.length - 1];
    if (last && last.date === r.date) last.times.push(r.time);
    else days.push({ date: r.date, times: [r.time] });
  }
  const today = rows ? todayIST() : "";
  const todayTimes = days.find((d) => d.date === today)?.times ?? [];
  const monthLabel = rows ? new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" }) : "";

  return (
    <>
      {error && <div className="fp-error" role="alert">{error}</div>}

      {canClockIn !== null && (
        <section className="fp-card" aria-labelledby="fp-today-h">
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
            <h2 id="fp-today-h" className="fp-card-title">Today</h2>
            <span className="fl-muted" style={{ fontSize: 14.5 }}>
              {new Date().toLocaleDateString("en-GB", { timeZone: TZ, weekday: "long", day: "numeric", month: "short", year: "numeric" })}
            </span>
          </div>

          <div className="fp-clock">
            <div className="fp-clock-now">
              <div className="fp-hint">Last event today</div>
              {todayTimes.length > 0 ? (
                <div className="fp-clock-time"><b>{fmtTime(todayTimes[0])}</b><span className="fl-muted">IST</span></div>
              ) : (
                <div className="fp-clock-time"><b>-</b></div>
              )}
              {canClockIn && (
                <div className="fp-hint" style={{ marginTop: 6 }}>
                  {todayTimes.length} event{todayTimes.length === 1 ? "" : "s"} so far · each tap records one timestamped event, same as a badge swipe.
                </div>
              )}
            </div>
            {canClockIn && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                <button type="button" className="fl-btn ghost" style={{ height: 40 }} disabled={pending} onClick={clockOut}>Clock out</button>
                <button type="button" className="fl-btn" style={{ height: 40 }} disabled={pending} onClick={clockIn}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICON_CLOCK} /></svg>
                  Clock in
                </button>
              </div>
            )}
          </div>

          {/* In-office with no approved WFH today: no clock-in/out at all,
              not even disabled buttons - they badge in at the office. */}
          {!canClockIn && (
            <div className="fp-foot" role="status">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8A867F" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICON_OFFICE} /></svg>
              <span>{(blockedReason ?? "").replace(/\s*—\s*/g, " - ")}</span>
              <Link href="/leaves">Apply for work from home</Link>
            </div>
          )}
        </section>
      )}

      <section aria-labelledby="fp-log-h">
        <div className="fp-sec-head">
          <h2 id="fp-log-h" className="fl-h">This month</h2>
          {monthLabel && <span className="fl-muted" style={{ fontSize: 12.5 }}>{monthLabel}</span>}
          <span className="fl-count">{rows?.length ?? 0}</span>
          <span className="fp-sec-note">Office swipes and online taps, newest first</span>
        </div>
        {!rows ? (
          <p className="fl-empty" style={{ margin: 0 }}>Loading…</p>
        ) : rows.length === 0 ? (
          <p className="fl-empty" style={{ margin: 0 }}>Nothing recorded yet this month.</p>
        ) : (
          <div>
            <div aria-hidden="true" className="fp-cols">
              <span style={{ width: 150 }}>Date</span><span style={{ flex: 1 }}>Time (IST)</span><span>First to last</span>
            </div>
            {days.map((d) => {
              const span = spanLabel(d.times);
              return (
                <div key={d.date} className="fp-row wrap">
                  <span className="fp-day">
                    <span className="fp-row-title">{fmtDay(d.date)}</span>
                    <span className="fp-row-meta">{fmtWeekday(d.date)}{d.date === today ? " · today" : ""}</span>
                  </span>
                  <span className="fp-times">
                    {d.times.map((t, i) => <span key={i} className="fp-time">{fmtTime(t)}</span>)}
                  </span>
                  <span className={`fp-span${span ? "" : " is-off"}`} title="First to last event">{span ?? "-"}</span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}

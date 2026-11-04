"use client";

import { useEffect, useState, useTransition } from "react";
import {
  myAttendanceAction,
  clockInAction,
  clockOutAction,
  type AttendanceEventRow,
} from "@/app/leave-attendance-actions";
import { TeamAttendance } from "./team-attendance";
import { TZ, pad2, monthStartISO, todayIST, fmtTime, fmtDay, fmtWeekday, spanLabel } from "./attendance-format";

const ICON_CLOCK = "M12 22a10 10 0 100-20 10 10 0 000 20zM12 6v6l4 2";
const ICON_OFFICE = "M6 22V4a2 2 0 012-2h8a2 2 0 012 2v18zM6 12H4a2 2 0 00-2 2v6a2 2 0 002 2h2M18 9h2a2 2 0 012 2v9a2 2 0 01-2 2h-2M10 6h4M10 10h4M10 14h4M10 18h4";

export type AttendanceTab = "me" | "team";

export function AttendanceClient({ isAdmin, initialTab = "me" }: { isAdmin: boolean; initialTab?: AttendanceTab }) {
  const [tab, setTab] = useState<AttendanceTab>(isAdmin ? initialTab : "me");
  return (
    <>
      {/* Admins see their own attendance and the team's on this one screen.
          The Team tab isn't rendered for anyone else, and every action behind
          it refuses non-admins on the server too. */}
      {isAdmin && (
        <div className="fl-tabs" role="tablist" aria-label="Attendance" style={{ marginTop: -6 }}>
          <button type="button" role="tab" aria-selected={tab === "me"} onClick={() => setTab("me")}>My attendance</button>
          <button type="button" role="tab" aria-selected={tab === "team"} onClick={() => setTab("team")}>Team</button>
        </div>
      )}
      {tab === "me" && <MyAttendance />}
      {tab === "team" && isAdmin && <TeamAttendance />}
    </>
  );
}

function MyAttendance() {
  const [rows, setRows] = useState<AttendanceEventRow[] | null>(null);
  // Starts unknown (not "true") so the buttons never flash visible for an
  // in-office employee before the real check comes back.
  const [canClockIn, setCanClockIn] = useState<boolean | null>(null);
  const [blockedReason, setBlockedReason] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [showToday, setShowToday] = useState(false);
  const [pending, startTransition] = useTransition();

  function load() {
    startTransition(async () => {
      const res = await myAttendanceAction(monthStartISO());
      if (res.ok) { setRows(res.rows); setCanClockIn(res.canClockIn); setBlockedReason(res.blockedReason); setError(null); }
      else setError(res.message);
    });
  }
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps

  function tap(action: typeof clockInAction) {
    startTransition(async () => {
      const res = await action();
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

          {canClockIn ? (
            <div className="fp-clock" style={{ alignItems: "center" }}>
              <div className="fp-clock-now">
                <div style={{ fontSize: 15, fontWeight: 500 }}>
                  {todayTimes.length === 0 ? "You haven't clocked in yet today" : `Last event ${fmtTime(todayTimes[0])} IST`}
                </div>
                <div className="fp-hint" style={{ marginTop: 4 }}>Each tap records one timestamped event, same as a badge swipe.</div>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                <button type="button" className="fl-btn ghost" style={{ height: 40 }} disabled={pending} onClick={() => tap(clockOutAction)}>Clock out</button>
                <button type="button" className="fl-btn" style={{ height: 40 }} disabled={pending} onClick={() => tap(clockInAction)}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICON_CLOCK} /></svg>
                  Clock in
                </button>
              </div>
            </div>
          ) : (
            // In-office: no clock-in at all, not even disabled buttons. Just say so.
            <div className="fp-note" role="status">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICON_OFFICE} /></svg>
              <span>{(blockedReason ?? "").replace(/\s*—\s*/g, " - ")}</span>
            </div>
          )}

          {todayTimes.length > 0 && (
            <div>
              <button type="button" className="fp-link-btn" style={{ padding: 0 }} aria-expanded={showToday} onClick={() => setShowToday((v) => !v)}>
                {showToday ? "Hide" : "Show"} today&rsquo;s {todayTimes.length} entr{todayTimes.length === 1 ? "y" : "ies"}
              </button>
              {showToday && (
                <div className="fp-times" style={{ marginTop: 8 }} aria-label="Today's entries">
                  {[...todayTimes].reverse().map((t, i) => <span key={i} className="fp-time">{fmtTime(t)}</span>)}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      <section aria-labelledby="fp-log-h">
        <div className="fp-sec-head">
          <h2 id="fp-log-h" className="fl-h">This month</h2>
          {monthLabel && <span className="fl-muted" style={{ fontSize: 12.5 }}>{monthLabel}</span>}
          <span className="fl-count">{rows?.length ?? 0}</span>
          <span className="fp-sec-note">Office swipes and online taps. Click a day to see every entry</span>
        </div>
        {!rows ? (
          <p className="fl-empty" style={{ margin: 0 }}>Loading…</p>
        ) : rows.length === 0 ? (
          <p className="fl-empty" style={{ margin: 0 }}>Nothing recorded yet this month.</p>
        ) : (
          <div>
            <div aria-hidden="true" className="fp-cols">
              <span style={{ width: 150 }}>Date</span><span style={{ flex: 1 }}>First and last entry</span><span>Total</span>
            </div>
            {days.map((d) => {
              const span = spanLabel(d.times);
              const ms = d.times.map((t) => new Date(t).getTime());
              const first = fmtTime(new Date(Math.min(...ms)).toISOString());
              const last = ms.length > 1 ? fmtTime(new Date(Math.max(...ms)).toISOString()) : null;
              const isOpen = open.has(d.date);
              const toggle = () => setOpen((prev) => { const n = new Set(prev); if (n.has(d.date)) n.delete(d.date); else n.add(d.date); return n; });
              return (
                <div key={d.date}>
                  <button type="button" className="fp-row wrap" style={{ width: "calc(100% + 24px)", border: 0, background: "none", font: "inherit", textAlign: "left", cursor: "pointer" }} aria-expanded={isOpen} onClick={toggle}>
                    <span className="fp-day">
                      <span className="fp-row-title">{fmtDay(d.date)}</span>
                      <span className="fp-row-meta">{fmtWeekday(d.date)}{d.date === today ? " · today" : ""}</span>
                    </span>
                    <span style={{ flex: "1 1 220px", minWidth: 0 }}>
                      <span style={{ fontVariantNumeric: "tabular-nums" }}>{first}{last ? ` – ${last}` : ""}</span>
                      <span className="fp-row-meta" style={{ marginLeft: 8 }}>{d.times.length} entr{d.times.length === 1 ? "y" : "ies"}</span>
                    </span>
                    <span className={`fp-span${span ? "" : " is-off"}`} title="Time between the first and last entry" style={{ fontWeight: 600 }}>{span ?? "-"}</span>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8A867F" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d={isOpen ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} /></svg>
                  </button>
                  {isOpen && (
                    <div className="fp-times" style={{ padding: "0 0 10px", margin: "0 0 4px" }} aria-label={`Every entry on ${fmtDay(d.date)}`}>
                      {[...d.times].reverse().map((t, i) => <span key={i} className="fp-time">{fmtTime(t)}</span>)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}

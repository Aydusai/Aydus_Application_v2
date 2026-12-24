"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { teamBoardAction, type BoardData } from "@/app/team-board-actions";
import { BOARD_LABEL, boardDays, mondayOf, type BoardStatus } from "@/lib/team-board";

const LEGEND: BoardStatus[] = ["OFFICE", "WFH", "REMOTE", "EL", "SL", "LEAVE", "HOLIDAY", "OFF"];
const DAYS_SHOWN = 14;

const todayIST = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const dayHead = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return {
    weekday: t.toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" }),
    date: t.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }),
  };
};
const ARROW = (d: "l" | "r") => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d === "l" ? "m15 18-6-6 6-6" : "m9 18 6-6-6-6"} />
  </svg>
);

/**
 * Who's in: everyone on the team against the next two weeks, one colour-coded
 * status a day (in office, WFH, leave, holiday, Sunday off). Open to everyone.
 */
export function TeamBoard({ compact = false }: {
  /** Home page: this week only, no week arrows, a link to the full view. */
  compact?: boolean;
} = {}) {
  const shown = compact ? 7 : DAYS_SHOWN;
  const [start, setStart] = useState(() => mondayOf(todayIST()));
  const [data, setData] = useState<BoardData | null>(null);
  const [error, setError] = useState("");
  const [pending, startT] = useTransition();

  useEffect(() => {
    startT(async () => {
      try {
        const r = await teamBoardAction(start, shown);
        if (r.ok) { setData(r.data); setError(""); } else setError(r.message);
      } catch {
        setError("Couldn't load the team board. Reload the page and try again.");
      }
    });
  }, [start, shown]);

  // A week earlier or later (dates are UTC calendar days, so no time-zone drift).
  const shift = (weeks: number) => {
    const [y, m, d] = start.split("-").map(Number);
    setStart(new Date(Date.UTC(y, m - 1, d + 7 * weeks)).toISOString().slice(0, 10));
  };
  const isThisWeek = start === mondayOf(todayIST());
  const first = dayHead(start), last = dayHead(boardDays(start, shown)[shown - 1]);

  return (
    <section className={`pg-card tb-card${compact ? " is-compact" : ""}`} aria-labelledby="tb-h">
      <div className="pg-card-head">
        <div className="pg-card-titles">
          <h2 id="tb-h" className="pg-card-title">{compact ? "Team this week" : "Who’s in"}</h2>
          <div className="pg-card-sub">{first.date} to {last.date}{data ? ` · ${data.rows.length} people` : ""}</div>
        </div>
        {compact ? (
          <div className="tb-nav"><Link href="/attendance?tab=board" className="pg-btn">Open full view</Link></div>
        ) : (
        <div className="tb-nav">
          <button type="button" className="pg-btn" onClick={() => shift(-1)} aria-label="Previous week" disabled={pending}>{ARROW("l")}</button>
          <button type="button" className="pg-btn" onClick={() => setStart(mondayOf(todayIST()))} disabled={pending || isThisWeek}>This week</button>
          <button type="button" className="pg-btn" onClick={() => shift(1)} aria-label="Next week" disabled={pending}>{ARROW("r")}</button>
        </div>
        )}
      </div>

      <div className="tb-legend" aria-label="Colour key">
        {LEGEND.map((s) => (
          <span key={s} className="tb-key"><span className={`tb-chip s-${s}`}>{BOARD_LABEL[s].short}</span>{BOARD_LABEL[s].long}</span>
        ))}
        <span className="tb-key"><span className="tb-chip s-EL is-pending">EL</span>Waiting for approval</span>
      </div>

      {error && <div className="ops-alert" role="alert" style={{ margin: "0 20px 14px" }}>{error}</div>}
      {!data ? (
        <p className="pg-empty">{pending ? "Loading…" : ""}</p>
      ) : data.rows.length === 0 ? (
        <p className="pg-empty">Nobody on the team yet.</p>
      ) : (
        <div className="tb-scroll" aria-busy={pending}>
          <table className="tb-t">
            <thead>
              <tr>
                <th scope="col" className="tb-name-h">Name</th>
                {data.days.map((d) => {
                  const h = dayHead(d);
                  return (
                    <th key={d} scope="col" className={d === data.today ? "is-today" : undefined} title={data.holidays[d] ?? undefined}>
                      <span className="tb-wd">{h.weekday}</span>
                      <span className="tb-dt">{h.date}</span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.id}>
                  <th scope="row" className="tb-name">
                    <span className="tb-person">{r.name}</span>
                    {r.designation && <span className="tb-role">{r.designation}</span>}
                  </th>
                  {r.cells.map((c, i) => {
                    const day = data.days[i];
                    const label = BOARD_LABEL[c.status];
                    const tip = `${r.name}, ${dayHead(day).weekday} ${dayHead(day).date}: ${label.long}${c.note ? ` (${c.note})` : ""}${c.pending ? ", waiting for approval" : ""}`
                      + (day === data.today && r.inToday ? ". Checked in today" : "");
                    return (
                      <td key={day} className={day === data.today ? "is-today" : undefined}>
                        <span className={`tb-chip s-${c.status}${c.pending ? " is-pending" : ""}`} title={tip} aria-label={tip}>
                          {label.short}
                          {day === data.today && r.inToday && c.status !== "OFF" && <span className="tb-in" aria-hidden="true" />}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="tb-foot">Sundays are weekly off. Menstrual leave shows as sick leave. A green dot on today means they&rsquo;ve checked in.</div>
    </section>
  );
}

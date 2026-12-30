"use client";

import { useEffect, useState, useTransition } from "react";
import { teamBoardAction, type BoardData } from "@/app/team-board-actions";
import { BOARD_LABEL, boardDays, isSunday, mondayOf, type BoardCell } from "@/lib/team-board";

const todayIST = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const parts = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return {
    weekday: t.toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" }),
    day: t.getUTCDate(),
    month: t.toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" }),
    monthLong: t.toLocaleDateString("en-IN", { month: "long", timeZone: "UTC" }),
  };
};
/** "29 Dec – 4 Jan", or "5 – 11 January" inside one month. */
const rangeLabel = (a: string, b: string) => {
  const x = parts(a), y = parts(b);
  return x.month === y.month ? `${x.day} – ${y.day} ${y.monthLong}` : `${x.day} ${x.month} – ${y.day} ${y.month}`;
};
const ARROW = (d: "l" | "r") => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d === "l" ? "m15 18-6-6 6-6" : "m9 18 6-6-6-6"} />
  </svg>
);

/** The day's taps under the status: "10:12–18:40". */
function Taps({ c }: { c: BoardCell }) {
  if (c.taps) return <span className="wb-tap">{c.taps.first}{c.taps.last ? `–${c.taps.last}` : ""}</span>;
  if (c.noTap) return <span className="wb-notap">No tap</span>;
  return null;
}

/** What a cell shows: time away, then the day's office swipes or clock-ins. */
function CellMark({ c }: { c: BoardCell }) {
  const mark = <StatusMark c={c} />;
  const taps = <Taps c={c} />;
  if (!c.taps && !c.noTap) return mark;
  return <span className="wb-stack">{mark}{taps}</span>;
}

function StatusMark({ c }: { c: BoardCell }) {
  const p = c.pending ? " is-pending" : "";
  switch (c.status) {
    case "OFFICE": return c.cameIn ? <span className="wb-soft">Office</span> : null;
    case "WFH": return <span className={`wb-soft${p}`}>WFH</span>;
    case "REMOTE": return <span className="wb-soft">Remote</span>;
    case "EL": return <span className={`wb-leave${p}`}>Earned leave</span>;
    case "SL": return <span className={`wb-leave${p}`}>Sick leave</span>;
    case "LEAVE": return <span className={`wb-leave${p}`}>Leave</span>;
    default: return null; // in office, holiday, Sunday
  }
}

/**
 * Who's in (admins only): everyone on the team, Monday to Sunday. Arrows move
 * a week back or forward, so past weeks can be looked at too.
 * A blank cell means in the office; only time away is written, and only
 * leave gets a colour. Holidays and Sundays are shaded columns.
 */
export function TeamBoard() {
  // The Monday of the week shown.
  const [week, setWeek] = useState(() => mondayOf(todayIST()));
  const today = todayIST();
  const thisWeek = week === mondayOf(today);
  const start = week;
  const count = 7;
  const [data, setData] = useState<BoardData | null>(null);
  const [error, setError] = useState("");
  const [pending, startT] = useTransition();

  useEffect(() => {
    startT(async () => {
      try {
        const r = await teamBoardAction(start, count);
        if (r.ok) { setData(r.data); setError(""); } else setError(r.message);
      } catch {
        setError("Couldn't load the team. Reload the page and try again.");
      }
    });
  }, [start, count]);

  // A week earlier or later (dates are UTC calendar days, so no time-zone drift).
  const shift = (weeks: number) => {
    const [y, m, d] = week.split("-").map(Number);
    setWeek(new Date(Date.UTC(y, m - 1, d + 7 * weeks)).toISOString().slice(0, 10));
  };
  const days = boardDays(start, count);
  const shaded = (d: string) => isSunday(d) || !!data?.holidays[d];

  return (
    <section className="pg-card wb" aria-labelledby="wb-h">
      <div className="wb-head">
        <div>
          <h2 id="wb-h" className="wb-title">Who&rsquo;s in</h2>
          <div className="wb-sub">{rangeLabel(days[0], days[days.length - 1])}{data ? ` · ${data.rows.length} people` : ""}</div>
        </div>
        <div className="wb-nav">
          <button type="button" className="wb-btn" onClick={() => shift(-1)} aria-label="Previous week" disabled={pending}>{ARROW("l")}</button>
          {!thisWeek && <button type="button" className="wb-btn wb-today" onClick={() => setWeek(mondayOf(todayIST()))} disabled={pending}>This week</button>}
          <button type="button" className="wb-btn" onClick={() => shift(1)} aria-label="Next week" disabled={pending}>{ARROW("r")}</button>
        </div>
      </div>

      {error && <div className="ops-alert" role="alert" style={{ margin: "0 28px 16px" }}>{error}</div>}
      {!data ? (
        <p className="pg-empty">{pending ? "Loading…" : ""}</p>
      ) : data.rows.length === 0 ? (
        <p className="pg-empty">Nobody on the team yet.</p>
      ) : (
        <div className="wb-scroll" aria-busy={pending}>
          <table className="wb-t">
            <thead>
              <tr>
                <th scope="col" className="wb-nm" style={{ width: "27%" }}>Name</th>
                {data.days.map((d) => {
                  const h = parts(d);
                  const hol = data.holidays[d];
                  return (
                    <th key={d} scope="col" className={shaded(d) ? "is-shade" : undefined} title={hol ?? undefined}>
                      <span className="wb-wd">{h.weekday}</span>
                      <span className={`wb-dt${d === data.today ? " is-today" : ""}`}>{h.day}</span>
                      <span className="wb-hl">{hol ? "Holiday" : isSunday(d) ? "Off" : "​"}</span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.id}>
                  <th scope="row" className="wb-nm">
                    <span className="wb-person">{r.name}</span>
                    {r.designation && <span className="wb-role">{r.designation}</span>}
                  </th>
                  {r.cells.map((c, i) => {
                    const day = data.days[i];
                    const h = parts(day);
                    const tapTip = c.taps ? `. ${c.taps.office ? "Office swipe" : "Clocked in"}${c.taps.office && c.taps.app ? " and app" : ""} ${c.taps.first}${c.taps.last ? `, last ${c.taps.last}` : ""}` : c.noTap ? ". No office swipe or clock-in recorded" : "";
                    const tip = `${r.name}, ${h.weekday} ${h.day} ${h.month}: ${BOARD_LABEL[c.status].long}${c.note ? ` (${c.note})` : ""}${c.pending ? ", waiting for approval" : ""}${tapTip}`;
                    return (
                      <td key={day} className={shaded(day) ? "is-shade" : day === data.today ? "is-today" : undefined} title={tip} aria-label={tip}>
                        <CellMark c={c} />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="wb-foot">
        Times are the day&rsquo;s first and last office swipe or clock-in (India time); <b>No tap</b> means none was recorded that day. <b>WFH</b> means working from home. Leave is shown by type; menstrual leave shows as sick leave.
        Faded means waiting for approval. Saturdays are work from home by default; <b>Office</b> marks anyone who came in.
      </p>
    </section>
  );
}

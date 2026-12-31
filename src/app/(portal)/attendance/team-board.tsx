"use client";

import { useEffect, useLayoutEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { teamBoardAction, myBoardAction, type BoardData } from "@/app/team-board-actions";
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

/** What a cell shows: Office when they tapped in, otherwise time away. */
function CellMark({ c, plainLeave = false }: { c: BoardCell; plainLeave?: boolean }) {
  if (c.tapped) return <span className="wb-soft">Office</span>;
  return <StatusMark c={c} plainLeave={plainLeave} />;
}

// plainLeave: every kind of leave reads just "Leave" (Home, which everyone sees).
function StatusMark({ c, plainLeave = false }: { c: BoardCell; plainLeave?: boolean }) {
  const p = c.pending ? " is-pending" : "";
  switch (c.status) {
    case "WFH": return <span className={`wb-soft${p}`}>WFH</span>;
    case "REMOTE": return <span className="wb-soft">Remote</span>;
    case "EL": return <span className={`wb-leave${p}`}>{plainLeave ? "Leave" : "Earned leave"}</span>;
    case "SL": return <span className={`wb-leave${p}`}>{plainLeave ? "Leave" : "Sick leave"}</span>;
    case "LEAVE": return <span className={`wb-leave${p}`}>Leave</span>;
    default: return null; // in office, holiday, Sunday
  }
}

/**
 * Who's in: one shared weekly table, Monday to Sunday. Arrows move a week back
 * or forward, so past weeks can be looked at too. Used in three places:
 * - Home and Team Records > Attendance (admins only): everyone on the team.
 * - Attendance > Attendance (`mine`): only the signed-in person's own row.
 * Only leave gets a colour. Holidays and Sundays are shaded columns with a
 * grey "-" in every cell.
 */
export function TeamBoard({ mine = false, title, actions, reloadKey = 0, onWeekChange, maxRows, plainLeave = false }: {
  /** Only the signed-in person's own row (any employee). */
  mine?: boolean;
  /** Card heading; "Who's in" for the team, "Your week" for `mine`. */
  title?: string;
  /** Buttons shown in the card head, next to the week arrows. */
  actions?: ReactNode;
  /** Change it to load the week again (after an upload, say). */
  reloadKey?: number;
  /** Told the Monday of the week shown, whenever it changes. */
  onWeekChange?: (monday: string) => void;
  /** Show at most this many people, and scroll inside the card for the rest. */
  maxRows?: number;
  /** Show every kind of leave as just "Leave". */
  plainLeave?: boolean;
} = {}) {
  // The Monday of the week shown.
  const [week, setWeek] = useState(() => mondayOf(todayIST()));
  const today = todayIST();
  const thisWeek = week === mondayOf(today);
  const start = week;
  const count = 7;
  const [data, setData] = useState<BoardData | null>(null);
  const [error, setError] = useState("");
  const [pending, startT] = useTransition();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [capHeight, setCapHeight] = useState<number | null>(null);

  useEffect(() => {
    startT(async () => {
      try {
        const r = await (mine ? myBoardAction(start, count) : teamBoardAction(start, count));
        if (r.ok) { setData(r.data); setError(""); } else setError(r.message);
      } catch {
        setError(mine ? "Couldn't load your week. Reload the page and try again." : "Couldn't load the team. Reload the page and try again.");
      }
    });
  }, [start, count, mine, reloadKey]);
  useEffect(() => { onWeekChange?.(week); }, [week]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cap the table at maxRows people: measure the header and the first rows, so
  // rows of any height fit exactly, and measure again when the width changes.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!maxRows || !el || !data || data.rows.length <= maxRows) { setCapHeight(null); return; }
    const measure = () => {
      const head = el.querySelector("thead");
      const rows = el.querySelectorAll("tbody > tr");
      let h = head ? head.getBoundingClientRect().height : 0;
      rows.forEach((r, i) => { if (i < maxRows) h += r.getBoundingClientRect().height; });
      setCapHeight(Math.ceil(h));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [maxRows, data]);

  // A week earlier or later (dates are UTC calendar days, so no time-zone drift).
  const shift = (weeks: number) => {
    const [y, m, d] = week.split("-").map(Number);
    setWeek(new Date(Date.UTC(y, m - 1, d + 7 * weeks)).toISOString().slice(0, 10));
  };
  const heading = title ?? (mine ? "Your week" : "Who’s in");
  const headId = mine ? "wb-h-me" : "wb-h";
  const days = boardDays(start, count);
  const shaded = (d: string) => isSunday(d) || !!data?.holidays[d];

  return (
    <section className={`pg-card wb${mine ? " is-mine" : ""}`} aria-labelledby={headId}>
      <div className="wb-head">
        <div className="wb-head-l">
          <h2 id={headId} className="wb-title">{heading}</h2>
          <div className="wb-sub">{rangeLabel(days[0], days[days.length - 1])}{data && !mine ? ` · ${data.rows.length} people` : ""}</div>
        </div>
        {actions && <div className="wb-acts">{actions}</div>}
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
        <p className="pg-empty">{mine ? "Nothing to show for this week." : "Nobody on the team yet."}</p>
      ) : (
        <div ref={scrollRef} className={`wb-scroll${capHeight ? " wb-capped" : ""}`} style={capHeight ? { maxHeight: capHeight } : undefined} aria-busy={pending}>
          <table className="wb-t">
            <thead>
              <tr>
                <th scope="col" className="wb-nm" style={{ width: "27%" }}>Name</th>
                {data.days.map((d) => {
                  const h = parts(d);
                  const hol = data.holidays[d];
                  return (
                    <th key={d} scope="col" className={shaded(d) ? "is-shade" : undefined}>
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
                    const tapTip = c.taps ? `. ${c.taps.office ? "Office swipe" : "App entry"}${c.taps.office && c.taps.app ? " and app" : ""} ${c.taps.first}${c.taps.last ? `, last ${c.taps.last}` : ""}` : "";
                    const tip = `${r.name}, ${h.weekday} ${h.day} ${h.month}: ${plainLeave && (c.status === "EL" || c.status === "SL") ? "Leave" : BOARD_LABEL[c.status].long}${c.note ? ` (${c.note})` : ""}${c.pending ? ", waiting for approval" : ""}${tapTip}`;
                    return (
                      <td key={day} className={shaded(day) ? "is-shade" : day === data.today ? "is-today" : undefined} aria-label={tip}>
                        {shaded(day) ? <span className="wb-dash" aria-hidden="true">-</span> : <CellMark c={c} plainLeave={plainLeave} />}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

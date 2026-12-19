"use client";

/**
 * The one calendar every date picker in the app draws: a month grid that
 * starts on Monday, violet for the chosen days, a ring on today, Sundays
 * greyed. Plus the quick picks (Today, Tomorrow, This Friday, Next week).
 * Pickers own their state; this only draws and reports clicks.
 */

export const CAL_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DOW = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

export const calISO = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** Today's date in India (the team's working day), as YYYY-MM-DD. */
export const calToday = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
const dowOf = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };

/** "Mon, 21 Dec 2026" (or "Mon, 21 Dec" without the year). */
export function calFmt(iso: string, withYear = true): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return `${WD[dowOf(iso)]}, ${d} ${SHORT[m - 1]}${withYear ? ` ${y}` : ""}`;
}

/** The quick picks, as dates: Today, Tomorrow, This Friday (today on a Friday), Next week (next Monday). */
export function quickDates(today = calToday()): { label: string; iso: string }[] {
  const dow = dowOf(today);
  return [
    { label: "Today", iso: today },
    { label: "Tomorrow", iso: addDays(today, 1) },
    { label: "This Friday", iso: addDays(today, (5 - dow + 7) % 7) },
    { label: "Next week", iso: addDays(today, ((8 - dow) % 7) || 7) },
  ];
}

export function QuickPicks({ onPick, allowed }: { onPick: (iso: string) => void; allowed?: (iso: string) => boolean }) {
  return (
    <div className="rds-cal-quick">
      {quickDates().map((q) => (
        <button key={q.label} type="button" className="rds-chip rds-cal-qchip" disabled={allowed ? !allowed(q.iso) : false} onClick={() => onPick(q.iso)}>
          {q.label}
        </button>
      ))}
    </div>
  );
}

const Chev = ({ d }: { d: string }) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);

export function CalMonth({ view, onShift, onPick, onHover, dayState }: {
  view: { y: number; m: number };
  onShift: (n: number) => void;
  onPick: (iso: string) => void;
  onHover?: (iso: string) => void;
  /** How a day looks: chosen (an end of the range, or the single date), between (inside the range), disabled. */
  dayState: (iso: string) => { chosen?: boolean; between?: boolean; disabled?: boolean };
}) {
  const first = new Date(Date.UTC(view.y, view.m, 1)).getUTCDay();
  const offset = (first + 6) % 7; // weeks start on Monday
  const days = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate();
  const cells: (number | null)[] = [...Array(offset).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const today = calToday();
  return (
    <div className="rds-cal-month">
      <div className="rds-cal-nav">
        <button type="button" className="rds-chip rds-cal-arrow" aria-label="Previous month" onClick={() => onShift(-1)}><Chev d="m15 6-6 6 6 6" /></button>
        <span className="rds-cal-title">{CAL_MONTHS[view.m]} {view.y}</span>
        <button type="button" className="rds-chip rds-cal-arrow" aria-label="Next month" onClick={() => onShift(1)}><Chev d="m9 6 6 6-6 6" /></button>
      </div>
      <div className="rds-cal-grid" onMouseLeave={() => onHover?.("")}>
        {DOW.map((d) => <span key={d} className="rds-cal-dow">{d}</span>)}
        {cells.map((d, i) => {
          if (d === null) return <span key={`e${i}`} />;
          const k = calISO(view.y, view.m, d);
          const st = dayState(k);
          const cls = ["rds-cal-day"];
          if (st.chosen) cls.push("is-chosen");
          else if (st.between) cls.push("is-between");
          if (k === today) cls.push("is-today");
          if ((offset + d) % 7 === 0) cls.push("is-sun");
          return (
            <button key={k} type="button" disabled={st.disabled} aria-label={`${d} ${CAL_MONTHS[view.m]} ${view.y}`} aria-pressed={!!st.chosen}
              className={cls.join(" ")} onMouseEnter={() => onHover?.(k)} onClick={() => onPick(k)}>
              {d}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function CalFoot({ onClear, onDone }: { onClear?: () => void; onDone: () => void }) {
  return (
    <div className="rds-cal-foot">
      {onClear ? <button type="button" className="rds-cal-clear" onClick={onClear}>Clear</button> : <span />}
      <button type="button" className="rds-chip is-primary rds-cal-done" onClick={onDone}>Done</button>
    </div>
  );
}

export const CalIcon = () => (
  <svg className="rds-date-ico" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" />
  </svg>
);

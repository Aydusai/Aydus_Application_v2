/**
 * Time-of-day helpers for <TimePicker>. Values are "HH:mm", 24-hour.
 * Kept free of React so they can be unit tested.
 */

/**
 * Reads what someone typed into a time box: "9", "9:30", "930", "930pm",
 * "9.30 am", "21:15", "12a". Returns "HH:mm" or null if it isn't a time.
 * With no am/pm, 0-23 is read as 24-hour ("9" is 9 AM, "21" is 9 PM).
 */
export function parseTime(raw: string): string | null {
  const s = raw.trim().toLowerCase().replace(/\s+/g, "").replace(/\./g, ":");
  const m = /^(\d{1,2})(?::?(\d{2}))?(a|p|am|pm|a:m:|p:m:|a:m|p:m)?$/.exec(s);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] === undefined ? 0 : Number(m[2]);
  if (min > 59) return null;
  const ap = m[3]?.[0];
  if (ap) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (ap === "p" ? 12 : 0);
  } else if (h > 23) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

/** "21:05" -> "9:05 PM". Empty or bad input gives "". */
export function formatTime(v: string | null | undefined): string {
  const p = splitTime(v);
  if (!p) return "";
  return `${p.h12}:${String(p.m).padStart(2, "0")} ${p.pm ? "PM" : "AM"}`;
}

export function splitTime(v: string | null | undefined): { h: number; m: number; h12: number; pm: boolean } | null {
  const m = /^(\d{2}):(\d{2})$/.exec(v ?? "");
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return { h, m: min, h12: h % 12 === 0 ? 12 : h % 12, pm: h >= 12 };
}

/** 12-hour clock parts back to "HH:mm". */
export function joinTime(h12: number, m: number, pm: boolean): string {
  const h = (h12 % 12) + (pm ? 12 : 0);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Whether "HH:mm" lies within [min, max] (either bound optional). */
export function timeInRange(v: string, min?: string, max?: string): boolean {
  return (min === undefined || min === "" || v >= min) && (max === undefined || max === "" || v <= max);
}

export const TZ = "Asia/Kolkata";

export const pad2 = (n: number) => String(n).padStart(2, "0");

export function monthStartISO(d = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-01`;
}
export function todayISOLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
/** Today's date in IST as YYYY-MM-DD, to match the rows' date column. */
export function todayIST(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
export function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", { timeZone: TZ, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });
}
/** "14:05" in IST, for a time input. */
export function hhmmIST(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
}
function utcDay(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
export function fmtDay(iso: string): string {
  return utcDay(iso).toLocaleDateString("en-US", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
}
export function fmtWeekday(iso: string): string {
  return utcDay(iso).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long" });
}
/** First to last event of a day, as "8h 56m". */
export function spanLabel(times: string[]): string | null {
  if (times.length < 2) return null;
  const ms = times.map((t) => new Date(t).getTime());
  const mins = Math.round((Math.max(...ms) - Math.min(...ms)) / 60000);
  return `${Math.floor(mins / 60)}h ${pad2(mins % 60)}m`;
}

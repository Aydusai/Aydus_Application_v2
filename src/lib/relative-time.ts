/** The IST calendar day of a time, as a day count, so "yesterday" means the day before in India. */
const IST_MS = 5.5 * 3600 * 1000;
const istDay = (d: Date) => Math.floor((d.getTime() + IST_MS) / 86_400_000);

/**
 * How long ago something was edited: "just now", "5 min ago", "3 hours ago",
 * "yesterday", "4 days ago", then the date ("12 Nov", with the year if it isn't this one).
 */
export function editedAgo(when: Date | string, now: Date = new Date()): string {
  const d = typeof when === "string" ? new Date(when) : when;
  if (Number.isNaN(d.getTime())) return "";
  const ms = Math.max(0, now.getTime() - d.getTime());
  const min = Math.floor(ms / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = istDay(now) - istDay(d);
  if (days <= 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  const sameYear = new Date(d.getTime() + IST_MS).getUTCFullYear() === new Date(now.getTime() + IST_MS).getUTCFullYear();
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }), timeZone: "Asia/Kolkata" });
}

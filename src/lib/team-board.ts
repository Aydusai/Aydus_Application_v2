/**
 * The team attendance board: who is in, and who isn't, day by day.
 *
 * Pure (no prisma): the server gathers the rows, this decides what each cell
 * says, so the rules are in one place and testable.
 *
 * One status per person per day, the first that applies:
 *   1. Sunday            → Weekly off   (Monday to Saturday are working days)
 *   2. Public holiday    → Holiday
 *   3. Leave             → Earned leave / Sick leave / Leave
 *                          (Menstrual leave shows as Sick leave, by request)
 *   4. Work from home    → WFH
 *   5. Remote people     → Remote (Saturdays too)
 *   6. Saturday          → WFH (unless they tap in; see the server)
 *   7. Otherwise         → In office
 * A leave or WFH request still waiting for approval shows the same status,
 * marked as pending.
 */

export type BoardStatus = "OFFICE" | "REMOTE" | "WFH" | "EL" | "SL" | "LEAVE" | "HOLIDAY" | "OFF";

export const BOARD_LABEL: Record<BoardStatus, { short: string; long: string }> = {
  OFFICE: { short: "Office", long: "In office" },
  REMOTE: { short: "Remote", long: "Works remotely" },
  WFH: { short: "WFH", long: "Work from home" },
  EL: { short: "EL", long: "Earned leave" },
  SL: { short: "SL", long: "Sick leave" },
  LEAVE: { short: "Leave", long: "On leave" },
  HOLIDAY: { short: "Holiday", long: "Public holiday" },
  OFF: { short: "Off", long: "Weekly off (Sunday)" },
};

export type BoardRequest = { type: string; status: string; start: string; end: string }; // dates "YYYY-MM-DD"
/** The day's attendance taps: office swipes (uploaded) and clock-ins in the app. Times "HH:MM" in India time. */
export type BoardTaps = { first: string; last: string | null; office: boolean; app: boolean };
export type BoardCell = {
  status: BoardStatus; pending: boolean; note?: string;
  taps?: BoardTaps;
  /** Tapped in that day (shows as Office). */
  tapped?: boolean;
  /** A past working day with attendance data for the team, but none for this person. */
  noTap?: boolean;
};

/** "2026-12-26" is a Saturday? */
export function isSaturday(iso: string): boolean {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 6;
}

/**
 * Add the day's taps (office swipes or clock-ins): approved leave beats a
 * tap; a tap beats everything else (a pending request, approved WFH, the
 * Saturday WFH default) and shows as Office.
 */
export function withTapsCell(c: BoardCell, tapped: boolean): BoardCell {
  if (!tapped) return c;
  const approvedLeave = !c.pending && (c.status === "EL" || c.status === "SL" || c.status === "LEAVE");
  if (approvedLeave) return c;
  return { status: "OFFICE", pending: false, tapped: true, ...(c.note ? { note: c.note } : {}) };
}

/** "2026-12-27" is a Sunday? (dates are calendar days, read in UTC). */
export function isSunday(iso: string): boolean {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 0;
}

/** A leave request's type as the board shows it. ML is shown as Sick leave. */
export function leaveStatus(type: string): BoardStatus | null {
  if (type === "EL") return "EL";
  if (type === "SL" || type === "ML") return "SL";
  if (type === "LEAVE") return "LEAVE";
  if (type === "WFH") return "WFH";
  return null; // comp off and anything else: a day worked, not an absence
}

export function cellFor(opts: {
  day: string;
  workMode: string;
  holiday?: string | null;
  requests: BoardRequest[];
}): BoardCell {
  if (isSunday(opts.day)) return { status: "OFF", pending: false };
  if (opts.holiday) return { status: "HOLIDAY", pending: false, note: opts.holiday };
  const covering = opts.requests.filter((r) => r.start <= opts.day && opts.day <= r.end && (r.status === "APPROVED" || r.status === "PENDING"));
  // Approved beats pending; leave beats work from home.
  const rank = (r: BoardRequest) => (r.status === "APPROVED" ? 0 : 2) + (leaveStatus(r.type) === "WFH" ? 1 : 0);
  for (const r of [...covering].sort((a, b) => rank(a) - rank(b))) {
    const s = leaveStatus(r.type);
    if (s) return { status: s, pending: r.status === "PENDING" };
  }
  if (opts.workMode === "REMOTE") return { status: "REMOTE", pending: false };
  if (isSaturday(opts.day)) return { status: "WFH", pending: false };
  return { status: "OFFICE", pending: false };
}

/** The days to show: `count` calendar days from `start` ("YYYY-MM-DD"). */
export function boardDays(start: string, count: number): string[] {
  const [y, m, d] = start.split("-").map(Number);
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const t = new Date(Date.UTC(y, m - 1, d + i));
    out.push(`${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`);
  }
  return out;
}

/** The Monday of the week holding `iso`. */
export function mondayOf(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  const back = (t.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(y, m - 1, d - back)).toISOString().slice(0, 10);
}

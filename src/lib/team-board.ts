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
 *   5. Otherwise         → In office, or Remote for people who work remotely
 * Saturdays are work from home by default: WFH unless the person is on leave,
 * or came in (an office swipe, or WFO marked on Home), which shows as Office.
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
  /** A past working day with attendance data for the team, but none for this person. */
  noTap?: boolean;
  /** Came in on a Saturday, so the board says Office instead of leaving the cell blank. */
  cameIn?: boolean;
};

/** "2026-12-27" is a Sunday? (dates are calendar days, read in UTC). */
export function isSunday(iso: string): boolean {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 0;
}

/** Saturdays are working days, worked from home unless someone chooses to come in. */
export function isSaturday(iso: string): boolean {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 6;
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
  /** They swiped in at the office or marked WFO. Only changes Saturdays. */
  inOffice?: boolean;
}): BoardCell {
  if (isSunday(opts.day)) return { status: "OFF", pending: false };
  if (opts.holiday) return { status: "HOLIDAY", pending: false, note: opts.holiday };
  const covering = opts.requests.filter((r) => r.start <= opts.day && opts.day <= r.end && (r.status === "APPROVED" || r.status === "PENDING"));
  // Approved beats pending; leave beats work from home.
  const rank = (r: BoardRequest) => (r.status === "APPROVED" ? 0 : 2) + (leaveStatus(r.type) === "WFH" ? 1 : 0);
  for (const r of [...covering].sort((a, b) => rank(a) - rank(b))) {
    const s = leaveStatus(r.type);
    if (s === "WFH" && isSaturday(opts.day)) continue; // no request needed on a Saturday; handled below
    if (s) return { status: s, pending: r.status === "PENDING" };
  }
  if (isSaturday(opts.day) && opts.workMode !== "REMOTE") {
    return opts.inOffice ? { status: "OFFICE", pending: false, cameIn: true } : { status: "WFH", pending: false };
  }
  return { status: opts.workMode === "REMOTE" ? "REMOTE" : "OFFICE", pending: false };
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

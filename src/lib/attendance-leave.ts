// Attendance & Leave/WFH — a new, standalone module.
//
// Deliberately kept out of src/lib/core.ts and src/app/actions.ts: nothing in
// here is imported by, or changes the behaviour of, any pre-existing code.
// The existing Time Off module (LeaveRequest + its balance math + its
// permission-based approvers) is untouched and keeps running side by side
// with this.
//
// Routing is manager-based, not permission-based: an admin sets each
// person's manager (User.managerId), and only that manager (or the Super
// Admin, as a safety net) sees and decides their Leave/WFH requests.

import ExcelJS from "exceljs";
import { prisma } from "@/lib/prisma";
import { isSaturday } from "@/lib/team-board";

export type RequestType = "LEAVE" | "WFH";
export type RequestStatus = "PENDING" | "APPROVED" | "DENIED" | "CANCELLED";

/** UTC-midnight Date → "YYYY-MM-DD", matching core.ts's toISODate convention. */
export function toISODate(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** Parse "YYYY-MM-DD" → UTC-midnight Date, or null. Mirrors core.ts's parseISODate. */
export function parseISODate(s: string | null | undefined): Date | null {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return isNaN(dt.getTime()) ? null : dt;
}

/** Today's date where the team is (IST), at UTC midnight — same rule core.ts uses. */
export const IST_OFFSET_MINUTES = 5 * 60 + 30;
export function today(): Date {
  const shifted = new Date(Date.now() + IST_OFFSET_MINUTES * 60_000);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()));
}

/**
 * Would setting `candidateManagerId` as `userId`'s manager create a loop?
 * Walks up the proposed manager's own chain (bounded, so a bad row can't spin
 * forever) looking for `userId`.
 */
/** Every manager of a person: the primary User.managerId plus any in UserManager. */
export async function managerIdsOf(id: string): Promise<string[]> {
  const row = await prisma.user.findUnique({ where: { id }, select: { managerId: true, managers: { select: { managerId: true } } } });
  if (!row) return [];
  return [...new Set([...(row.managerId ? [row.managerId] : []), ...row.managers.map((m) => m.managerId)])];
}

export async function wouldCreateManagerCycle(userId: string, candidateManagerId: string): Promise<boolean> {
  // Walk up through all of the candidate's managers (bounded) looking for userId.
  let frontier = [candidateManagerId];
  const seen = new Set<string>();
  for (let depth = 0; depth < 20 && frontier.length; depth++) {
    const next: string[] = [];
    for (const id of frontier) {
      if (id === userId) return true;
      if (seen.has(id)) continue;
      seen.add(id);
      next.push(...(await managerIdsOf(id)));
    }
    frontier = next;
  }
  return false;
}

export type WorkMode = "OFFICE" | "REMOTE";

/**
 * Whether this person may use the online clock-in/out right now.
 *
 * A REMOTE employee always may — the app is their only way to mark
 * attendance. An OFFICE employee only may on a day they hold an APPROVED
 * WFH request covering it; otherwise they're expected to badge in
 * physically, exactly as before this existed. Saturdays are work from home by
 * default, so everyone may then. Work mode is admin-set
 * (User.workMode) — never something the employee chooses themselves.
 */
export async function canClockInToday(userId: string): Promise<{ allowed: boolean; reason?: string }> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { workMode: true } });
  if (!user) return { allowed: false, reason: "Account not found." };
  if (user.workMode === "REMOTE") return { allowed: true };

  const day = today();
  if (isSaturday(toISODate(day))) return { allowed: true }; // work from home by default
  const approvedWfh = await prisma.leaveWfhRequest.findFirst({
    // A WFH day waiting for approval counts too: people clock in from home
    // while their manager gets to it (Home: "you can clock in now").
    where: { userId, type: "WFH", status: { in: ["PENDING", "APPROVED"] }, startDate: { lte: day }, endDate: { gte: day } },
    select: { id: true },
  });
  if (approvedWfh) return { allowed: true };

  return {
    allowed: false,
    reason: "You're set up as an in-office employee, so your attendance comes from the office badge.",
  };
}

// ==========================================
// Export, browse & upload — admin-only, same shape as the office's
// badge-access sheet
// ==========================================

const COMPANY = "Aydusai Techsolutions Private Limited";

/** "Oct 24, 2026" — matches the office sheet's Date column exactly. */
function sheetDateLabel(d: Date): string {
  return d.toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
}

/** "10:45:01 PM(IST)" — matches the office sheet's Time column exactly. */
function sheetTimeLabel(d: Date): string {
  const t = d.toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });
  return `${t}(IST)`;
}

export type AttendanceEventQuery = { userIds: string[] | "ALL"; startDate: Date; endDate: Date };

/** Every clock event (online + any uploaded office export) for the given people and range, newest first — the one source both the browse view and the export build on. */
async function fetchAttendanceRows(opts: AttendanceEventQuery) {
  return prisma.attendanceEvent.findMany({
    where: {
      ...(opts.userIds === "ALL" ? {} : { userId: { in: opts.userIds } }),
      date: { gte: opts.startDate, lte: opts.endDate },
      deletedAt: null, // soft-deleted entries stay in the table but out of every view and export
    },
    orderBy: [{ date: "desc" }, { time: "desc" }],
    include: { user: { select: { name: true, email: true } } },
  });
}

export type AttendanceBrowseRow = {
  id: string; userId: string; date: string; time: string; name: string; email: string; source: "ONLINE" | "OFFLINE";
  /** Added afterwards by the person (a forgotten clock out), not tapped live or swiped. */
  addedLater: boolean;
};

/** For the admin screen's on-page table — everyone's combined attendance, not a file. */
export async function browseAttendance(opts: AttendanceEventQuery): Promise<AttendanceBrowseRow[]> {
  const rows = await fetchAttendanceRows(opts);
  return rows.map((r) => ({
    id: r.id,
    userId: r.userId,
    date: toISODate(r.date),
    time: r.time.toISOString(),
    name: r.user.name?.trim() || r.user.email,
    email: r.user.email,
    source: r.source as "ONLINE" | "OFFLINE",
    addedLater: r.addedById != null,
  }));
}

/**
 * Build an .xlsx of everyone's combined clock events (online + any uploaded
 * office export) for the given people and date range, in the office
 * badge-access export's exact column shape (Date, Time, Name, Email,
 * Company) — source is never shown, so the file reads as one unbroken log.
 */
export async function buildAttendanceExport(opts: AttendanceEventQuery): Promise<{ buffer: ArrayBuffer; fileName: string }> {
  const rows = await fetchAttendanceRows(opts);

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Access History");
  ws.addRow(["Company", COMPANY]);
  ws.addRow(["Report Type", "Attendance"]);
  ws.addRow(["Date", `${sheetDateLabel(opts.startDate)} to ${sheetDateLabel(opts.endDate)}`]);
  ws.addRow(["Sites", "Office + Online / Remote"]);
  ws.addRow(["Date", "Time", "Name", "Email", "Company"]);
  for (const r of rows) {
    ws.addRow([sheetDateLabel(r.date), sheetTimeLabel(r.time), r.user.name?.trim() || r.user.email, r.user.email, COMPANY]);
  }
  ws.columns.forEach((c) => { c.width = 22; });

  const buffer = await wb.xlsx.writeBuffer();
  const stamp = `${toISODate(opts.startDate)}_to_${toISODate(opts.endDate)}`;
  return { buffer, fileName: `Aydus_Attendance_${stamp}.xlsx` };
}

/**
 * An admin types a calendar date and a clock time as people read them (IST);
 * this turns that into what's stored: the day (UTC midnight, the sheet's own
 * calendar date) and the exact instant.
 */
export function istInstant(dateISO: string, hhmm: string): { date: Date; time: Date } | null {
  const d = parseISODate(dateISO);
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm.trim());
  if (!d || !m) return null;
  const h = Number(m[1]), mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return { date: d, time: new Date(d.getTime() + h * 3_600_000 + mi * 60_000 - IST_OFFSET_MINUTES * 60_000) };
}

// ==========================================
// Upload — ingest the office's own badge-access export
// ==========================================

const MONTHS_SHORT = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "Oct 24, 2026" or a native Excel date cell → {y, m (0-indexed), d}. */
function parseSheetDateCell(cell: unknown): { y: number; m: number; d: number } | null {
  if (cell instanceof Date) return { y: cell.getUTCFullYear(), m: cell.getUTCMonth(), d: cell.getUTCDate() };
  const s = String(cell ?? "").trim();
  const match = s.match(/^([A-Za-z]{3,})\.?\s+(\d{1,2}),?\s+(\d{4})$/);
  if (!match) return null;
  const mi = MONTHS_SHORT.indexOf(match[1].slice(0, 3).toLowerCase());
  if (mi === -1) return null;
  return { y: Number(match[3]), m: mi, d: Number(match[2]) };
}

/** "10:45:01 PM(IST)" or a native Excel time cell → {h, mi, s} in whatever clock it was written (24h). */
function parseSheetTimeCell(cell: unknown): { h: number; mi: number; s: number } | null {
  if (cell instanceof Date) return { h: cell.getUTCHours(), mi: cell.getUTCMinutes(), s: cell.getUTCSeconds() };
  const s = String(cell ?? "").trim();
  const match = s.match(/^(\d{1,2}):(\d{2}):(\d{2})\s*([AP]M)/i);
  if (!match) return null;
  let h = Number(match[1]) % 12;
  if (/pm/i.test(match[4])) h += 12;
  return { h, mi: Number(match[2]), s: Number(match[3]) };
}

export type IngestResult = {
  inserted: number;
  duplicates: number;
  /** First and last day among the rows that matched someone, so the screen can show exactly what was just uploaded. */
  range: { from: string; to: string } | null;
  /** Names/emails that matched no account. Their swipes are held as "unverified" until an admin confirms who they are. */
  unmatched: { name: string; email: string; count: number }[];
  /** Swipes skipped because an admin earlier marked that name as not staff. */
  ignored: number;
};

/**
 * Ingests an office badge-access export (.xlsx) — finds the Date/Time/
 * Name/Email header row wherever it sits, matches each row to a User by
 * work email, then personal email, then name, and writes the matched rows
 * as source "OFFLINE". Rows that match nobody are counted and returned, not
 * silently dropped, so the admin can fix a name/email mismatch and re-
 * upload. Re-uploading an overlapping date range is safe — exact repeats
 * are skipped via the (userId, time, source) unique constraint.
 */
export async function ingestOfficeAttendance(fileBytes: Buffer): Promise<IngestResult | { error: string }> {
  const wb = new ExcelJS.Workbook();
  try {
    // exceljs's bundled types predate the current @types/node Buffer
    // generic, so the two Buffer types don't structurally unify even
    // through a cast; a Buffer is valid input at runtime regardless.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await wb.xlsx.load(fileBytes as any);
  } catch {
    return { error: "That doesn't look like a valid .xlsx file." };
  }
  const ws = wb.worksheets[0];
  if (!ws) return { error: "That file has no sheet to read." };

  let headerRow = -1;
  ws.eachRow((row, rowNumber) => {
    if (headerRow !== -1) return;
    const vals = [1, 2, 3, 4].map((c) => String(row.getCell(c).value ?? "").trim().toLowerCase());
    if (vals[0] === "date" && vals[1] === "time" && vals[2] === "name" && vals[3] === "email") headerRow = rowNumber;
  });
  if (headerRow === -1) {
    return { error: "Couldn't find the Date / Time / Name / Email header row in that file." };
  }

  const users = await prisma.user.findMany({ select: { id: true, email: true, personalEmail: true, name: true } });
  const byEmail = new Map<string, string>();
  const byName = new Map<string, string>();
  for (const u of users) {
    if (u.email) byEmail.set(u.email.toLowerCase(), u.id);
    if (u.personalEmail) byEmail.set(u.personalEmail.toLowerCase(), u.id);
    if (u.name) byName.set(u.name.trim().toLowerCase(), u.id);
  }

  // What an admin has already decided about names on past sheets.
  const aliases = await prisma.attendanceAlias.findMany({ select: { key: true, userId: true, ignored: true } });
  const aliasByKey = new Map(aliases.map((a) => [a.key, a]));
  const userIds = new Set(users.map((u) => u.id));

  const toInsert: { userId: string; date: Date; time: Date }[] = [];
  const unmatched = new Map<string, { name: string; email: string; count: number }>();
  const held: { sheetName: string; sheetEmail: string; date: Date; time: Date }[] = [];
  const matchedKeys = new Map<string, { sheetName: string; sheetEmail: string }>();
  let ignored = 0;

  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const name = String(row.getCell(3).value ?? "").trim();
    const email = String(row.getCell(4).value ?? "").trim();
    const d = parseSheetDateCell(row.getCell(1).value);
    if (!d) continue; // blank row, a trailing footer, or something unparseable — skip quietly

    const t = parseSheetTimeCell(row.getCell(2).value) ?? { h: 0, mi: 0, s: 0 };
    const date = new Date(Date.UTC(d.y, d.m, d.d)); // the sheet's own calendar date, not shifted by timezone math
    const time = new Date(Date.UTC(d.y, d.m, d.d, t.h, t.mi, t.s) - IST_OFFSET_MINUTES * 60_000); // sheet times are IST

    const aliasKey = sheetKey(name, email);
    const alias = aliasByKey.get(aliasKey);
    if (alias?.ignored) { ignored++; continue; }

    // An admin's earlier confirmation wins; then work email, personal email, name.
    const userId =
      (alias?.userId && userIds.has(alias.userId) ? alias.userId : null) ||
      (email && byEmail.get(email.toLowerCase())) ||
      (name && byName.get(name.toLowerCase())) ||
      null;
    if (!userId) {
      const key = `${name}|${email}`;
      const existing = unmatched.get(key);
      if (existing) existing.count++; else unmatched.set(key, { name, email, count: 1 });
      held.push({ sheetName: name, sheetEmail: email, date, time });
      continue;
    }
    matchedKeys.set(`${name}|${email}`, { sheetName: name, sheetEmail: email });
    toInsert.push({ userId, date, time });
  }

  // Hold what matched nobody, so an admin can verify it without re-uploading,
  // and clear any held swipes for names that match an account now.
  if (held.length) await prisma.unmatchedAttendance.createMany({ data: held, skipDuplicates: true });
  if (matchedKeys.size) {
    await prisma.unmatchedAttendance.deleteMany({ where: { OR: Array.from(matchedKeys.values()) } });
  }

  const days = toInsert.map((r) => r.date.getTime());
  const range = days.length ? { from: toISODate(new Date(Math.min(...days))), to: toISODate(new Date(Math.max(...days))) } : null;

  if (toInsert.length === 0) {
    return { inserted: 0, duplicates: 0, range, ignored, unmatched: Array.from(unmatched.values()).sort((a, b) => b.count - a.count) };
  }

  const result = await prisma.attendanceEvent.createMany({
    data: toInsert.map((r) => ({ userId: r.userId, date: r.date, time: r.time, source: "OFFLINE" })),
    skipDuplicates: true,
  });

  return {
    inserted: result.count,
    duplicates: toInsert.length - result.count,
    range,
    ignored,
    unmatched: Array.from(unmatched.values()).sort((a, b) => b.count - a.count),
  };
}

// ==========================================
// Unverified names — confirm who a sheet name is
// ==========================================

/** The key an admin's decision is stored under: name|email, lowercased, as written on the sheet. */
export function sheetKey(name: string, email: string): string {
  return `${name.trim().toLowerCase()}|${email.trim().toLowerCase()}`;
}

const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Likely accounts for a name from the sheet — "Test" suggests "Test
 * employee". Only a hint to speed up the admin's confirmation; nothing is
 * matched until they confirm it.
 */
export function suggestAccounts(
  sheetName: string,
  sheetEmail: string,
  users: { id: string; name: string | null; email: string; personalEmail: string | null }[]
): { id: string; label: string }[] {
  const tokens = norm(sheetName).split(" ").filter(Boolean);
  const local = sheetEmail.split("@")[0]?.toLowerCase() ?? "";
  const scored = users.map((u) => {
    const uTokens = norm(u.name ?? "").split(" ").filter(Boolean);
    let score = 0;
    if (tokens.length && tokens.every((t) => uTokens.some((x) => x.startsWith(t) || t.startsWith(x)))) score += 3;
    else if (tokens.some((t) => uTokens.includes(t))) score += 2;
    const emails = [u.email, u.personalEmail].filter(Boolean).map((e) => e!.split("@")[0].toLowerCase());
    if (local && emails.some((e) => e === local)) score += 3;
    else if (tokens[0] && emails.some((e) => e.startsWith(tokens[0]))) score += 1;
    return { id: u.id, label: u.name?.trim() || u.email, score };
  });
  return scored.filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 3).map(({ id, label }) => ({ id, label }));
}

export type UnverifiedGroup = {
  name: string;
  email: string;
  count: number;
  from: string;
  to: string;
  suggestions: { id: string; label: string }[];
};

/** Held swipes grouped by the name/email on the sheet, biggest first, each with likely accounts. */
export async function listUnverified(): Promise<UnverifiedGroup[]> {
  const [rows, users] = await Promise.all([
    prisma.unmatchedAttendance.findMany({ select: { sheetName: true, sheetEmail: true, date: true } }),
    prisma.user.findMany({
      where: { status: "ACTIVE", userType: "EMPLOYEE" },
      select: { id: true, name: true, email: true, personalEmail: true },
    }),
  ]);
  const groups = new Map<string, { name: string; email: string; count: number; min: number; max: number }>();
  for (const r of rows) {
    const k = `${r.sheetName}|${r.sheetEmail}`;
    const t = r.date.getTime();
    const g = groups.get(k);
    if (g) { g.count++; g.min = Math.min(g.min, t); g.max = Math.max(g.max, t); }
    else groups.set(k, { name: r.sheetName, email: r.sheetEmail, count: 1, min: t, max: t });
  }
  return Array.from(groups.values())
    .sort((a, b) => b.count - a.count)
    .map((g) => ({
      name: g.name, email: g.email, count: g.count,
      from: toISODate(new Date(g.min)), to: toISODate(new Date(g.max)),
      suggestions: suggestAccounts(g.name, g.email, users),
    }));
}

/** Confirm that a sheet name is this account: its held swipes join their log, and later uploads match it automatically. */
export async function verifyUnverified(name: string, email: string, userId: string, by: string): Promise<{ added: number; alreadyThere: number }> {
  const rows = await prisma.unmatchedAttendance.findMany({ where: { sheetName: name, sheetEmail: email } });
  const created = rows.length
    ? await prisma.attendanceEvent.createMany({
        data: rows.map((r) => ({ userId, date: r.date, time: r.time, source: "OFFLINE" })),
        skipDuplicates: true,
      })
    : { count: 0 };
  const key = sheetKey(name, email);
  await prisma.attendanceAlias.upsert({
    where: { key },
    create: { key, sheetName: name, sheetEmail: email, userId, createdByName: by },
    update: { userId, ignored: false, createdByName: by },
  });
  await prisma.unmatchedAttendance.deleteMany({ where: { sheetName: name, sheetEmail: email } });
  return { added: created.count, alreadyThere: rows.length - created.count };
}

/** This name isn't staff (a visitor, a test card): drop its swipes and skip it on future uploads. */
export async function ignoreUnverified(name: string, email: string, by: string): Promise<{ removed: number }> {
  const key = sheetKey(name, email);
  await prisma.attendanceAlias.upsert({
    where: { key },
    create: { key, sheetName: name, sheetEmail: email, userId: null, ignored: true, createdByName: by },
    update: { userId: null, ignored: true, createdByName: by },
  });
  const res = await prisma.unmatchedAttendance.deleteMany({ where: { sheetName: name, sheetEmail: email } });
  return { removed: res.count };
}

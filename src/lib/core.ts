import { PrismaClient } from "@prisma/client";
import { randomBytes, timingSafeEqual } from "crypto";
import nodemailer, { type Transporter } from "nodemailer";
import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { mailFrom } from "@/lib/mail-from";

export type LeaveStatus = "PENDING" | "APPROVED" | "DENIED" | "CANCELLED";
export type UserStatus = "ACTIVE" | "EXITED";

// ==========================================
// 1. Roles & Permissions Catalog (formerly rbac.ts)
// ==========================================

/**
 * Display names for a set of user ids.
 *
 * Goal.createdById and Task.createdById are plain ids with no relation behind
 * them, so "created by" / "assigned by" is resolved with one lookup rather than
 * a schema change. Ids belonging to deleted accounts simply don't come back.
 */
export async function namesByIds(ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = Array.from(new Set(ids.filter((i): i is string => !!i)));
  if (unique.length === 0) return new Map();
  const users = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, name: true, email: true },
  });
  return new Map(users.map((u) => [u.id, u.name?.trim() || u.email]));
}

/**
 * Tell people something happened to them.
 *
 * Never notifies the actor about their own action - assigning yourself a task
 * shouldn't ping you - and never throws: a notification failing must not undo
 * the thing it was announcing, so it's logged and swallowed.
 */
export async function notify(
  recipientIds: (string | null | undefined)[],
  message: string,
  opts: { href?: string; exceptUserId?: string } = {}
): Promise<void> {
  const ids = Array.from(
    new Set(recipientIds.filter((i): i is string => !!i && i !== opts.exceptUserId))
  );
  if (ids.length === 0) return;
  try {
    await prisma.notification.createMany({
      data: ids.map((userId) => ({ userId, message, href: opts.href ?? null })),
    });
  } catch (err) {
    console.error("notify failed:", err);
  }
}

/**
 * "Ann, Ben" → ["Ann", "Ben"]. Goal.owner is a single free-text label, so
 * several owners are stored as a comma-separated list and split back out here.
 */
export function splitOwners(label: string | null | undefined): string[] {
  return (label || "").split(",").map((s) => s.trim()).filter(Boolean);
}

/**
 * The people behind free-text owner labels. Goal.owner stores the same strings
 * the pickers show - a name, or an email when someone has no name - so this
 * matches on either. Labels that match nothing are simply absent from the
 * result rather than guessed at.
 */
export async function usersByLabels(
  labels: string[]
): Promise<{ id: string; name: string | null; email: string }[]> {
  const clean = Array.from(new Set(labels.map((l) => l.trim()).filter(Boolean)));
  if (clean.length === 0) return [];
  return prisma.user.findMany({
    where: { status: "ACTIVE", OR: [{ name: { in: clean } }, { email: { in: clean } }] },
    select: { id: true, name: true, email: true },
  });
}

export const PERMISSIONS = [
  // Time Off
  // Seeing your own history and balance isn't a separate decision from being
  // able to request leave - it's part of it. There was a "timeoff.view_own"
  // toggle; it only ever created the chance to grant one without the other.
  // Full-time people can always request leave: the switch is shown (and only
  // counts) for interns and freelancers, who need it turned on for them one by
  // one - see effectivePermissions and LEAVE_GRANT_EMPLOYMENT_TYPES.
  { key: "timeoff.request", label: "Request leave", category: "Time Off", description: "Submit leave requests, and see their own history and balance." },
  // Approving inherently means seeing everyone's pending requests, so there's no
  // separate "view all" - it was a toggle you could switch off without taking
  // anything away.
  // Leave approval is the requester's manager(s) only now (and the Super
  // Admin), so this switch decides nothing. Hidden but kept so existing grants stay.
  { key: "timeoff.approve", label: "Approve / deny leave", category: "Time Off", description: "See every pending request and decide on it.", hidden: true },
  { key: "timeoff.view_records", label: "View team attendance", category: "Time Off", description: "See team records in Attendance." },
  // Holidays used to be editable by anyone who read as admin.
  { key: "holidays.edit", label: "Edit Holidays", category: "Time Off", description: "Add, edit and remove holidays in Attendance." },

  // Reimbursements - deciding claims moves money, so it's its own switch (was
  // "anyone with Admin access" before the Admin preset went away).
  // Hidden from the permissions screen (31 Dec 2026) but still in force: the
  // people who already hold it keep deciding claims.
  { key: "claims.approve", label: "Approve reimbursements", category: "Reimbursements", description: "Approve or reject reimbursement claims and mark them paid. They also get an email for each new claim.", hidden: true },

  // Kanban - boards are private by default: a personal board belongs to its
  // owner alone, and a shared board is visible only to the people added to it.
  // Nothing grants a view across other people's boards, so creating them is the
  // only thing left worth gating.
  // Was read-only; changed by product decision - someone trusted to see every
  // board is trusted to keep it moving too, the same as a shared board's
  // members. Deleting the board itself is still out of reach: only its owner
  // and the Super Admin can do that.
  { key: "kanban.view_team", label: "All team boards", category: "Team Boards", description: "See and edit every teammate's board." },

  // Weekly Goals - the page under Dashboard where goals are set for anyone.
  // Covers weekly goals only; other tasks on someone's board stay theirs.
  // Folded into "Team boards" now that a Board holds goals and tasks together.
  // Kept in the catalog (hidden) so existing grants aren't deleted by the seed.
  { key: "weeklygoals.manage", label: "Team Weekly Goals access", category: "Weekly Goals", description: "See everyone's weekly goals and set, edit or remove them. Without it, people see and update only their own.", hidden: true },

  // Dashboard - off for everyone; turned on per person for leads.
  // Comes with "Team boards" now; hidden but kept so existing grants stay.
  { key: "dashboard.alerts", label: "Team alerts", category: "Dashboard", description: "See the Alerts card on the Dashboard: overdue and due-today work across everyone's Boards, and who missed last week's goals." , hidden: true },

  // Tickets - visible only to the raiser and the assignees now (see
  // ticketVisibleWhere), so this grants nothing any more. Hidden but kept so
  // the seed doesn't delete existing grants.
  { key: "tickets.view_all", label: "See all tickets", category: "Tickets", description: "See every ticket anyone raises, and resolve or comment on them. Without it, people see only the tickets they raised. Everyone can raise tickets.", hidden: true },



  // Knowledge Base - no longer in the menu, so both are hidden from the
  // permissions screen. Kept so the grants and documents stay as they were.
  // Creating a doc is the gate. Reading one is decided per
  // document by its own reader list, so there's nothing else to grant here.
  { key: "docs.view", label: "Knowledge base access", category: "Knowledge Base", description: "See the Knowledge Base and open the documents shared with them. Off hides it entirely.", hidden: true },
  { key: "docs.manage", label: "Create documents", category: "Knowledge Base", description: "Create documents, and choose who can read or edit each one.", hidden: true },

  // Spaces - everyone on the team can create one now (see canCreateSpaces), so
  // this is hidden. Kept so the seed doesn't delete the existing grants.
  { key: "sheets.manage", label: "Create spaces", category: "Spaces", description: "Create new spaces. Access to each space's sheets is then managed per-space (member list).", hidden: true },

  // Administration
  // "Assign roles" and "View audit log" were dropped: Employee is the only
  // assignable role now that Super Admin is off the table, and the audit trail
  // has no screen to read it from - both toggles governed nothing.
  // One switch for the whole page (31 Dec 2026). The four older switches below
  // are hidden and kept (so their rows stay), but they no longer grant anything
  // by themselves: they resolve through admin.access (see ADMIN_ACCESS_KEYS).
  { key: "admin.access", label: "Administration", category: "Administration", description: "See and edit the whole Administration page." },
  { key: "users.view", label: "View employees and external", category: "Administration", description: "Read the employee and external login lists. Can't add, edit or reset anyone.", hidden: true },
  { key: "users.manage", label: "Employees", category: "Administration", description: "See the employee and external login lists, add, edit and deactivate people, and set join date and leave entitlement.", hidden: true },
  { key: "access.manage", label: "Access provisioning", category: "Administration", description: "Set job roles and tool access, and onboard or offboard people's tools in one click.", hidden: true },
  { key: "permissions.manage", label: "Toggle permissions", category: "Administration", description: "Control what each person can do (this screen).", hidden: true },

  // Integrations - the escalation ladder lists internal email addresses and
  // decides who hears about client messages, so it's gated like the rest of
  // Administration rather than left open to everyone with tickets.create.
  { key: "escalation.manage", label: "Slack escalation settings", category: "Integrations", description: "Set who gets emailed about unanswered Slack messages in each channel, and when." },
] as const;

export type PermissionKey = (typeof PERMISSIONS)[number]["key"];

/** Toggles shown on the permissions screen (hidden ones stay in the catalog). */
// Administration goes last: it's the rarest to hand out.
export const VISIBLE_PERMISSIONS = PERMISSIONS
  .filter((p) => !("hidden" in p && p.hidden))
  .sort((a, b) => Number(a.category === "Administration") - Number(b.category === "Administration"));

// There's no Admin / Employee access preset any more: what someone can do is
// just the switches turned on for them on the permissions screen.

/**
 * The older Administration switches. Each now means exactly "holds
 * Administration" (admin.access): granted with it, gone without it, whatever
 * rows are stored for them.
 */
export const ADMIN_ACCESS_KEYS = ["users.view", "users.manage", "access.manage", "permissions.manage"] as const;

/** Who sees Administration: the Super Admin and whoever holds "Administration" (admin.access). */
export function isAdminAccess(user: { role: string; permissions: string[] }): boolean {
  return user.role === "SUPER_ADMIN" || user.permissions.includes("admin.access");
}

/** Employment types that need "Request leave" switched on for them; everyone else (full time, or not set) always has it. */
export const LEAVE_GRANT_EMPLOYMENT_TYPES = ["INTERNSHIP", "FREELANCE"] as const;
export function needsLeaveGrant(employmentType: string | null | undefined): boolean {
  return (LEAVE_GRANT_EMPLOYMENT_TYPES as readonly string[]).includes(employmentType ?? "");
}

/** Every key the Super Admin's session carries (they pass every check by role as well). */
export const SUPER_ADMIN_SESSION_KEYS = [
  "timeoff.request", "timeoff.view_records", "holidays.edit",
  "sheets.manage",
  "tickets.view_all",
  "admin.access", ...ADMIN_ACCESS_KEYS,
];

/**
 * What someone's session can do, from their stored grants (pure, so it can be
 * tested). Applied when the session's permissions are read:
 *  - Administration: the older switches follow admin.access, added with it and
 *    removed without it.
 *  - Request leave: always on for full-time people (and an unset employment
 *    type); interns and freelancers need their own per-person grant, so a role
 *    default never gives it to them. External logins keep what is stored.
 */
export function effectivePermissions(u: {
  role: string;
  userType?: string | null;
  employmentType?: string | null;
  roleKeys: string[];
  userKeys: string[];
}): string[] {
  if (u.role === "SUPER_ADMIN") return [...SUPER_ADMIN_SESSION_KEYS];
  const keys = new Set([...u.roleKeys, ...u.userKeys]);
  for (const k of ADMIN_ACCESS_KEYS) keys.delete(k);
  if (keys.has("admin.access")) for (const k of ADMIN_ACCESS_KEYS) keys.add(k);
  if (u.userType !== "EXTERNAL") {
    if (!needsLeaveGrant(u.employmentType)) keys.add("timeoff.request");
    else if (!u.userKeys.includes("timeoff.request")) keys.delete("timeoff.request");
  }
  return [...keys];
}

/**
 * Whether someone may request leave right now, read from the database rather
 * than a session that may be up to a minute old. Server actions use this.
 */
export async function canRequestLeaveNow(userId: string): Promise<boolean> {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      employmentType: true, userType: true,
      role: { select: { name: true, permissions: { select: { permission: { select: { key: true } } } } } },
      userPermissions: { select: { permission: { select: { key: true } } } },
    },
  });
  if (!u) return false;
  return effectivePermissions({
    role: u.role?.name ?? "EMPLOYEE",
    userType: u.userType,
    employmentType: u.employmentType,
    roleKeys: u.role?.permissions.map((p) => p.permission.key) ?? [],
    userKeys: u.userPermissions.map((p) => p.permission.key),
  }).includes("timeoff.request");
}

/** Team views on the Attendance page (Team Records, everyone's Who's in): "View team attendance", or the Super Admin. */
export function canViewTeamAttendance(user: { role: string; permissions: string[] }): boolean {
  return user.role === "SUPER_ADMIN" || user.permissions.includes("timeoff.view_records");
}

/**
 * Changing things inside Team Records (attendance entries, balances, deleting
 * or cancelling records): seeing them, plus Administration. The Super Admin
 * always can.
 */
export function canEditTeamAttendance(user: { role: string; permissions: string[] }): boolean {
  return canViewTeamAttendance(user) && isAdminAccess(user);
}

/** Adding, editing and removing holidays: "Edit Holidays", or the Super Admin. */
export function canEditHolidays(user: { role: string; permissions: string[] }): boolean {
  return user.role === "SUPER_ADMIN" || user.permissions.includes("holidays.edit");
}

/** Holds team-board access by permission: "All team boards" (or the older "Team Weekly Goals access" folded into it). */
export function hasTeamBoardPermission(user: { role: string; permissions: string[] }): boolean {
  return user.role === "SUPER_ADMIN" || user.permissions.includes("kanban.view_team") || user.permissions.includes("weeklygoals.manage");
}

/** People someone manages: their direct reports (User.managerId) and anyone listing them among several managers. */
export function managedByWhere(managerId: string) {
  return { OR: [{ managerId }, { managers: { some: { managerId } } }] };
}

/** Whether `managerId` is one of `userId`'s managers. */
export async function isManagerOf(managerId: string, userId: string): Promise<boolean> {
  if (!managerId || !userId || managerId === userId) return false;
  return (await prisma.user.count({ where: { id: userId, ...managedByWhere(managerId) } })) > 0;
}

// What one person may do on someone's personal board (pure, so it can be tested).
export { personalBoardLevel, boardLevelOf, type BoardLevel } from "@/lib/board-access";

/**
 * Which other people's personal boards this person may see, as a Prisma filter
 * on Board. "All team boards" sees every board that isn't private; everyone
 * else sees the boards of the people they manage (if not private). Anyone sees
 * the boards they were given access to (members). The Super Admin sees all.
 */
export function personalBoardsVisibleWhere(user: { id: string; role: string; permissions: string[] }) {
  if (user.role === "SUPER_ADMIN") return {};
  const granted = { members: { some: { userId: user.id } } };
  return hasTeamBoardPermission(user)
    ? { OR: [{ isPrivate: false }, granted] }
    : { OR: [{ isPrivate: false, owner: managedByWhere(user.id) }, granted] };
}

/** Everyone on the team can create a space; external logins can't. */
export function canCreateSpaces(user: { role: string; userType?: string | null }): boolean {
  return user.role === "SUPER_ADMIN" || user.userType !== "EXTERNAL";
}

/** The statuses every Board starts with, one per task state, for goals and for tasks. */
export const GOAL_STATUS_BUILTINS = [
  { id: "wg-not-done", scope: "GOAL", label: "Not done", tone: "red", category: "NOT_STARTED", order: 0 },
  { id: "wg-in-progress", scope: "GOAL", label: "In progress", tone: "amber", category: "IN_PROGRESS", order: 1 },
  { id: "wg-done", scope: "GOAL", label: "Done", tone: "green", category: "COMPLETE", order: 2 },
  { id: "task-not-started", scope: "TASK", label: "Not started", tone: "blue", category: "NOT_STARTED", order: 0 },
  { id: "task-in-progress", scope: "TASK", label: "In Progress", tone: "amber", category: "IN_PROGRESS", order: 1 },
  { id: "task-complete", scope: "TASK", label: "Complete", tone: "green", category: "COMPLETE", order: 2 },
  { id: "prio-urgent", scope: "PRIORITY", label: "Urgent", tone: "red", category: "NOT_STARTED", order: 0 },
  { id: "prio-high", scope: "PRIORITY", label: "High", tone: "orange", category: "NOT_STARTED", order: 1 },
  { id: "prio-normal", scope: "PRIORITY", label: "Normal", tone: "grey", category: "NOT_STARTED", order: 2 },
  { id: "prio-low", scope: "PRIORITY", label: "Low", tone: "green", category: "NOT_STARTED", order: 3 },
] as const;
export type StatusScope = "GOAL" | "TASK" | "PRIORITY";
export const DEFAULT_PRIORITY_ID = "prio-normal";

/** Which priority an item shows: its own while it still exists, else Normal. */
export function priorityIdFor(t: { priorityId: string | null }, priorities: GoalStatusItem[]): string {
  if (t.priorityId && priorities.some((p) => p.id === t.priorityId)) return t.priorityId;
  return priorities.find((p) => p.id === DEFAULT_PRIORITY_ID)?.id ?? priorities[0]?.id ?? "";
}
export type GoalStatusItem = { id: string; label: string; tone: string; category: "NOT_STARTED" | "IN_PROGRESS" | "PARTLY_DONE" | "COMPLETE"; builtIn: boolean };

/** One shared status list, in order; falls back to the built-ins before the seed has run. */
export async function loadGoalStatuses(scope: StatusScope = "GOAL"): Promise<GoalStatusItem[]> {
  const rows = await prisma.goalStatus.findMany({ where: { scope }, orderBy: [{ order: "asc" }, { createdAt: "asc" }] });
  if (rows.length === 0) {
    return GOAL_STATUS_BUILTINS.filter((s) => s.scope === scope).map((s) => ({ id: s.id, label: s.label, tone: s.tone, category: s.category, builtIn: true }));
  }
  return rows.map((r) => ({ id: r.id, label: r.label, tone: r.tone, category: r.category as GoalStatusItem["category"], builtIn: r.builtIn }));
}

/** Which status a goal shows: its own pick while that still matches its state, else the state's built-in. */
export function goalStatusIdFor(t: { goalStatusId: string | null; status: string }, statuses: GoalStatusItem[]): string {
  const own = t.goalStatusId ? statuses.find((s) => s.id === t.goalStatusId) : null;
  if (own && own.category === t.status) return own.id;
  return statuses.find((s) => s.builtIn && s.category === t.status)?.id ?? statuses.find((s) => s.category === t.status)?.id ?? statuses[0]?.id ?? "";
}

export const ROLES = [
  { name: "SUPER_ADMIN", label: "Super Admin", isSystem: true, description: "Admin account with full control." },
  { name: "EMPLOYEE", label: "Employee", isSystem: true, description: "Standard employee. Features enabled via Admin panel." },
] as const;

export type RoleName = (typeof ROLES)[number]["name"];

/** Default grants applied on seed. Super Admin is handled specially (gets all). */
export const DEFAULT_GRANTS: Record<RoleName, PermissionKey[]> = {
  SUPER_ADMIN: PERMISSIONS.map((p) => p.key), // everything
  // Employees hold ZERO role-level permissions - everything is a per-user grant,
  // so an admin can toggle ANY permission on/off per person (grant AND revoke).
  // New employees start with EMPLOYEE_DEFAULT_PERMISSIONS applied as user grants.
  EMPLOYEE: [],
};

/**
 * What a brand-new employee starts with, applied as per-user grants.
 *
 * These are the things everyone on the team needs on day one: booking leave and
 * flagging something that needs attention. Everything else is granted
 * deliberately. External logins get none of it - see createEmployee.
 */
// "timeoff.request" is no longer handed out here: full-time people always
// have it, and interns and freelancers get it switched on one by one.
export const EMPLOYEE_DEFAULT_PERMISSIONS: PermissionKey[] = [
  "sheets.manage",
];

/**
 * Permissions that must ALWAYS belong to SUPER_ADMIN and can never be toggled
 * off (prevents locking yourself out of the permission screen).
 */
export const LOCKED_FOR_SUPER_ADMIN: PermissionKey[] = ["permissions.manage", "admin.access"];

// -- Kanban board naming & bootstrap --

/** A person's first name for board labels (falls back to a tidy email prefix). */
export function firstNameOf(u: { name?: string | null; email: string }): string {
  const n = (u.name || "").trim();
  if (n) return n.split(/\s+/)[0];
  const local = (u.email || "").split("@")[0] || "My";
  return local.charAt(0).toUpperCase() + local.slice(1);
}

/** The personal board name for a user, e.g. "Sathya's Board". */
export function defaultBoardName(u: { name?: string | null; email: string }): string {
  return `${firstNameOf(u)}’s Board`;
}

/** Convert any text to a URL-safe slug (lowercase, hyphens, no special chars). */
export function toSlug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "board";
}

/**
 * Find a unique board slug. Tries `base`, then `base-2`, `base-3`, …
 * Queries only boards that already start with `base` to keep it fast.
 */
/**
 * Page names a board or project slug must never take: a person's Board and a
 * project both live at /<slug>.
 */
export const RESERVED_SLUGS = [
  "dashboard", "kanban", "weekly-goals", "sheets", "spaces", "projects", "campaigns", "divisions", "tickets", "timeoff",
  "knowledge", "escalation", "admin", "access", "change-password", "login", "reset-password", "invite", "join", "api", "reimbursements",
  // New Attendance & Leave/WFH module (see src/lib/attendance-leave.ts).
  "attendance", "leaves",
  // Everyone's tasks and goals on one page.
  "team-boards",
  // My Team: the read-only list of who's on the team.
  "team",
];

export async function uniqueBoardSlug(base: string): Promise<string> {
  // Boards and projects share the top-level address space, so a project's
  // slug is as taken as another board's.
  const [boards, projects] = await Promise.all([
    prisma.board.findMany({ where: { slug: { startsWith: base } }, select: { slug: true } }),
    prisma.campaign.findMany({ where: { slug: { startsWith: base } }, select: { slug: true } }),
  ]);
  const taken = new Set<string | null>([...boards.map((b) => b.slug), ...projects.map((c) => c.slug), ...RESERVED_SLUGS]);
  if (!taken.has(base)) return base;
  for (let i = 2; i < 1000; i++) {
    const candidate = `${base}-${i}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base}-${Date.now()}`;
}

/**
 * A URL name for a project, e.g. "VEED Labs" -> "veed-labs" (team.aydus.co/veed-labs).
 * Unique across projects, people's Boards and the app's own pages, which all
 * share the top-level address space.
 */
export async function uniqueCampaignSlug(name: string): Promise<string> {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "project";
  const [projects, boards] = await Promise.all([
    prisma.campaign.findMany({ where: { slug: { startsWith: base } }, select: { slug: true } }),
    prisma.board.findMany({ where: { slug: { startsWith: base } }, select: { slug: true } }),
  ]);
  const taken = new Set<string | null>([...projects.map((c) => c.slug), ...boards.map((b) => b.slug), ...RESERVED_SLUGS]);
  if (!taken.has(base)) return base;
  for (let i = 2; i < 1000; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
  return `${base}-${Date.now()}`;
}

/**
 * Ensure a user has their personal (DEFAULT) board, creating it on first need.
 * There's a unique constraint on ownerId, so a race just re-fetches the winner.
 */
/**
 * The boards someone with team access can jump between from a board's title:
 * their own, shared boards they're on, then everyone else's personal board.
 * Null for people who see no one else's board - they get a plain title.
 */
export async function boardSwitcherOptions(
  user: SessionUser
): Promise<{ id: string; label: string; href: string }[] | null> {
  const isSuper = user.role === "SUPER_ADMIN";
  // "All team boards" opens other people's Boards; so does managing someone
  // (their boards) or being given access to a board by its owner.
  // A person's Board lives at /<slug>; a shared board at /kanban/<slug>.
  const personHref = (b: { id: string; slug: string | null }) => (b.slug ? `/${b.slug}` : `/kanban?b=${b.id}`);
  const href = (b: { id: string; slug: string | null }) => (b.slug ? `/kanban/${b.slug}` : `/kanban?b=${b.id}`);

  const [mine, shared, team] = await Promise.all([
    prisma.board.findFirst({ where: { type: "DEFAULT", ownerId: user.id }, select: { id: true, slug: true } }),
    prisma.board.findMany({
      where: { type: "CUSTOM", ...(isSuper ? {} : { members: { some: { userId: user.id } } }) },
      orderBy: { name: "asc" },
      select: { id: true, slug: true, name: true },
    }),
    prisma.board.findMany({
      where: {
        type: "DEFAULT",
        ownerId: { not: user.id },
        owner: { role: { name: { not: "SUPER_ADMIN" } }, status: "ACTIVE", ...(isSuper ? {} : { userType: "EMPLOYEE" }) },
        ...personalBoardsVisibleWhere(user),
      },
      select: { id: true, slug: true, owner: { select: { name: true, email: true } } },
    }),
  ]);

  if (!hasTeamBoardPermission(user) && team.length === 0) return null;
  return [
    ...(mine ? [{ id: mine.id, label: "Your board", href: personHref(mine) }] : []),
    ...shared.map((b) => ({ id: b.id, label: b.name, href: href(b) })),
    ...team
      .filter((b) => b.owner)
      .map((b) => ({ id: b.id, label: defaultBoardName(b.owner!), href: personHref(b) }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  ];
}

/**
 * The tickets one person can see: the ones they raised and the ones they're
 * assigned to (TicketAssignee, or the older single assignedToId). Nobody
 * else's - not even a Super Admin's or "See all tickets" holder's view.
 * Every ticket read and write goes through this.
 */
export function ticketVisibleWhere(userId: string) {
  return {
    // Deleted tickets are kept (soft delete) but nobody sees them.
    deletedAt: null,
    OR: [
      { raisedById: userId },
      { assignees: { some: { userId } } },
      { assignedToId: userId },
    ],
  };
}

export async function ensureDefaultBoard(
  u: { id: string; name?: string | null; email: string }
): Promise<{ id: string; slug: string | null }> {
  const existing = await prisma.board.findFirst({
    where: { type: "DEFAULT", ownerId: u.id },
    select: { id: true, slug: true },
  });
  if (existing) return existing;
  // Slug is the owner's first name, e.g. "Akshara Sharma" → "akshara".
  const firstName = (u.name || u.email).split(/\s+/)[0];
  const slug = await uniqueBoardSlug(toSlug(firstName));
  try {
    return await prisma.board.create({
      data: { name: defaultBoardName(u), type: "DEFAULT", ownerId: u.id, createdById: u.id, slug },
      select: { id: true, slug: true },
    });
  } catch {
    const again = await prisma.board.findFirst({
      where: { type: "DEFAULT", ownerId: u.id },
      select: { id: true, slug: true },
    });
    if (again) return again;
    throw new Error("Could not create the personal board.");
  }
}


/**
 * A space's Board: the same engine as everyone's Board (weeks, List / Board,
 * statuses, logs), holding the space's goals and tasks. Made the first time
 * it's opened; its people are the space's members.
 *
 * The space's older goals are copied in once each (marked with goal.taskId),
 * and the goal rows themselves are left exactly as they were.
 */
export async function ensureSpaceBoard(campaign: { id: string; name: string }): Promise<{ id: string }> {
  let board = await prisma.board.findUnique({ where: { campaignId: campaign.id }, select: { id: true } });
  if (!board) {
    try {
      board = await prisma.board.create({ data: { name: campaign.name, type: "SPACE", campaignId: campaign.id }, select: { id: true } });
    } catch {
      board = await prisma.board.findUnique({ where: { campaignId: campaign.id }, select: { id: true } });
      if (!board) throw new Error("Could not create the space's board.");
    }
  }
  await copySpaceGoals(campaign.id, board.id);
  return board;
}

/** A goal's free-text owner ("Akshara, Deepak") as the space members it names. */
async function ownersAsIds(campaignId: string, owner: string | null): Promise<string | null> {
  const names = (owner ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (names.length === 0) return null;
  const members = await prisma.campaignMember.findMany({ where: { campaignId }, select: { userId: true, user: { select: { name: true, email: true } } } });
  const ids = members
    .filter((m) => names.some((n) => (m.user.name ?? "").trim().toLowerCase() === n || (m.user.name ?? "").trim().toLowerCase().split(/\s+/)[0] === n || m.user.email.toLowerCase() === n))
    .map((m) => m.userId);
  return ids.length ? ids.join(",") : null;
}

async function copySpaceGoals(campaignId: string, boardId: string) {
  // Goals copied before Assigned to existed: their owners become who they're assigned to (once).
  const copied = await prisma.goal.findMany({ where: { campaignId, taskId: { not: null }, owner: { not: null } }, select: { taskId: true, owner: true } });
  for (const g of copied) {
    const ids = await ownersAsIds(campaignId, g.owner);
    if (ids) await prisma.task.updateMany({ where: { id: g.taskId!, assignedTo: null }, data: { assignedTo: ids } });
  }
  const goals = await prisma.goal.findMany({ where: { campaignId, taskId: null }, orderBy: { order: "asc" } });
  if (goals.length === 0) return;
  const members = goals.some((g) => g.starred)
    ? (await prisma.campaignMember.findMany({ where: { campaignId }, select: { userId: true } })).map((m) => m.userId)
    : [];
  const prios = new Set((await prisma.goalStatus.findMany({ where: { scope: "PRIORITY" }, select: { id: true } })).map((p) => p.id));
  for (const g of goals) {
    const f = g.format === "CHECK" ? (g.current >= 1 ? 1 : 0) : g.format === "PERCENT" ? g.current / 100 : g.target > 0 ? g.current / g.target : 0;
    const status = f >= 1 ? "COMPLETE" : g.current > 0 ? "IN_PROGRESS" : "NOT_STARTED";
    // What the Board has no column for goes into the description, so nothing is lost.
    const extra = [
      g.owner ? `Owner: ${g.owner}` : null,
      g.format === "NUMBER" ? `Progress: ${g.current} of ${g.target}${g.unit ? ` ${g.unit}` : ""}` : g.format === "PERCENT" ? `Progress: ${g.current}%` : null,
    ].filter(Boolean).join("\n");
    const description = [g.description?.trim() || null, extra || null].filter(Boolean).join("\n\n") || null;
    const priorityId = g.commitment === "NON_NEGOTIABLE" && prios.has("prio-urgent") ? "prio-urgent" : prios.has("prio-normal") ? "prio-normal" : null;
    const task = await prisma.task.create({
      data: {
        boardId, title: g.title, description, status, isWeeklyGoal: true,
        weekOf: weekMondayOf(g.deadline ?? g.createdAt), deadline: g.deadline, order: g.order,
        priorityId, createdById: g.createdById, weeklyGoalCampaignId: campaignId,
        assignedTo: await ownersAsIds(campaignId, g.owner),
        ...(g.starred && members.length ? { stars: { create: members.map((userId) => ({ userId })) } } : {}),
      },
      select: { id: true },
    });
    // Claim the goal; if another request copied it first, drop this copy.
    const claimed = await prisma.goal.updateMany({ where: { id: g.id, taskId: null }, data: { taskId: task.id } });
    if (claimed.count === 0) await prisma.task.delete({ where: { id: task.id } });
  }
}

// ==========================================
// 2. Date & Leave Math Helpers (formerly leave.ts)
// ==========================================

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Parse "YYYY-MM-DD" → UTC-midnight Date, or null. */
export function parseISODate(s: string | null | undefined): Date | null {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return isNaN(dt.getTime()) ? null : dt;
}

/** UTC-midnight Date → "YYYY-MM-DD". */
export function toISODate(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** ISO date (YYYY-MM-DD) of the Monday of the UTC week containing d. */
export function weekMondayOf(d: Date): string {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dow = x.getUTCDay();
  x.setUTCDate(x.getUTCDate() + (dow === 0 ? -6 : 1 - dow));
  return x.toISOString().slice(0, 10);
}

/** "1 Nov 2025" */
export function fmtDate(d: Date): string {
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/**
 * Today's date where the team actually is.
 *
 * The server runs in UTC, and India is 5½ hours ahead, so between midnight and
 * 5:30am IST a plain `new Date()` still reports yesterday. That's enough to put
 * a goal in last week on a Monday morning, or accrue leave against the wrong
 * month on the 1st.
 *
 * Returned at UTC midnight so it compares cleanly against stored dates, which
 * parseISODate also anchors to UTC midnight. India has had no daylight saving
 * since 1945, so a fixed offset is exact rather than an approximation.
 */
const IST_OFFSET_MINUTES = 5 * 60 + 30;

export function today(): Date {
  const shifted = new Date(Date.now() + IST_OFFSET_MINUTES * 60_000);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()));
}

const MONTHS_FULL = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/**
 * The Monday (UTC midnight) of the week containing `d`. Weeks run Monday to
 * Sunday, so every date belongs to exactly one of them.
 */
export function weekStart(d: Date): Date {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dow = t.getUTCDay(); // 0 = Sunday, the last day of its week
  t.setUTCDate(t.getUTCDate() - (dow === 0 ? 6 : dow - 1));
  return t;
}

/** "3 – 9 August 2026" - Monday to Sunday, collapsing whatever repeats. */
export function weekLabel(start: Date): string {
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 6); // Sunday
  const d1 = start.getUTCDate(), d2 = end.getUTCDate();
  const m1 = MONTHS_FULL[start.getUTCMonth()], m2 = MONTHS_FULL[end.getUTCMonth()];
  const y1 = start.getUTCFullYear(), y2 = end.getUTCFullYear();
  if (y1 !== y2) return `${d1} ${m1} ${y1} - ${d2} ${m2} ${y2}`;
  if (m1 !== m2) return `${d1} ${m1} - ${d2} ${m2} ${y1}`;
  return `${d1} - ${d2} ${m1} ${y1}`;
}

/** Inclusive count of Mon–Sat days between two dates (Sunday is the only day off). */
export function countWorkingDays(start: Date, end: Date): number {
  if (end < start) return 0;
  let count = 0;
  const d = new Date(start.getTime());
  while (d <= end) {
    if (d.getUTCDay() !== 0) count++;
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return count;
}

/** Round to one decimal - accrual is in half-days, so floats need taming. */
export const round1 = (n: number): number => Math.round(n * 10) / 10;

/**
 * Paid leave accrues monthly rather than being available in full on day one:
 * entitlement ÷ 12 per calendar month (18/year → 1.5/month).
 */
export function monthlyRate(entitlement: number): number {
  return round1(entitlement / 12);
}

/**
 * Paid days accrued by `ref`, within the leave-year that began at `windowStart`.
 *
 * Credited on the MONTHLY ANNIVERSARY of the cycle start, beginning with the
 * start itself. Someone who joined on 16 April holds 1.5 days that day, 3.0 on
 * 16 May, and 6.0 by 8 August - the fifth 1.5 lands on 16 August, not on the
 * 1st. Counting calendar months entered instead credited a full month for
 * turning the page of a calendar, which paid people for time they hadn't served.
 *
 * A cycle starting on the 31st falls back to the last day of shorter months, so
 * a January joiner accrues on 28 February rather than skipping the month.
 *
 * Capped at the annual entitlement, and measured from the cycle start - so it
 * resets to zero each anniversary and nothing carries forward.
 */
export function accruedBy(windowStart: Date, ref: Date, entitlement: number): number {
  if (ref < windowStart) return 0;

  let months =
    (ref.getUTCFullYear() - windowStart.getUTCFullYear()) * 12 +
    (ref.getUTCMonth() - windowStart.getUTCMonth());

  // Day 0 of the next month is the last day of this one.
  const daysInRefMonth = new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth() + 1, 0)).getUTCDate();
  const anniversaryDay = Math.min(windowStart.getUTCDate(), daysInRefMonth);
  if (ref.getUTCDate() < anniversaryDay) months -= 1; // this month's hasn't come round yet

  const grants = months + 1; // the cycle's first day earns straight away
  if (grants <= 0) return 0;
  return Math.min(entitlement, round1(grants * monthlyRate(entitlement)));
}

/**
 * How many of a leave's working days can be paid, taken a day at a time.
 *
 * Judging the whole stretch by the accrual on its first day understated any
 * leave that crosses a monthly anniversary: somebody off from the 14th to the
 * 17th who earns 1.5 more on the 16th should have the 17th paid, and reading
 * only the 14th's balance said otherwise.
 *
 * Fractions fall out naturally - a day with only half a day's allowance behind
 * it comes out half paid, which is what half days already meant everywhere else.
 */
export function paidDaysFor(
  windowStart: Date,
  start: Date,
  end: Date,
  entitlement: number,
  alreadyUsed: number
): number {
  let allocated = 0;
  const d = new Date(start.getTime());
  while (d <= end) {
    if (d.getUTCDay() !== 0) {
      const earnedByToday = accruedBy(windowStart, d, entitlement);
      const spare = Math.max(0, round1(earnedByToday - alreadyUsed - allocated));
      allocated = round1(allocated + Math.min(1, spare));
    }
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return allocated;
}

/**
 * How each still-undecided request would split, worked out together rather than
 * one at a time.
 *
 * A request's split can't be settled the moment it's made: another request may
 * be approved before it, or a later month's accrual may land first. So pending
 * splits are recomputed from current data every time they're shown, and only
 * fixed when the request is decided.
 *
 * Earliest leave draws first - whoever is off soonest has the better claim on
 * days already earned, and it stops two pending requests each counting the same
 * day as paid.
 */
export function splitPending(
  requests: { id: string; startDate: Date; endDate: Date; workingDays: number }[],
  windowStart: Date,
  entitlement: number,
  approvedUsed: number
): { id: string; paid: number; unpaid: number }[] {
  let allocated = 0;
  return [...requests]
    .sort((a, b) => a.startDate.getTime() - b.startDate.getTime())
    .map((r) => {
      const paid = paidDaysFor(windowStart, r.startDate, r.endDate, entitlement, approvedUsed + allocated);
      allocated = round1(allocated + paid);
      return { id: r.id, paid, unpaid: round1(r.workingDays - paid) };
    });
}

export type LeaveWindow = { start: Date; end: Date; label: string };

/**
 * The rolling leave-year window (18-day cycle) that `ref` falls into, based on
 * the join-date anniversary.
 */
export function leaveWindow(joinDate: Date, ref: Date): LeaveWindow {
  const jm = joinDate.getUTCMonth();
  const jd = joinDate.getUTCDate();
  let start = new Date(Date.UTC(ref.getUTCFullYear(), jm, jd));
  if (start > ref) start = new Date(Date.UTC(ref.getUTCFullYear() - 1, jm, jd));
  const end = new Date(Date.UTC(start.getUTCFullYear() + 1, jm, jd));
  end.setUTCDate(end.getUTCDate() - 1); // inclusive last day
  return { start, end, label: `${fmtDate(start)} - ${fmtDate(end)}` };
}


// ==========================================
// 3. Authentication & Access Control (formerly authz.ts)
// ==========================================

export type SessionUser = {
  id: string;
  email?: string | null;
  name?: string | null;
  image?: string | null;
  role: string;
  roleLabel: string;
  status: string;
  userType: string; // "EMPLOYEE" | "EXTERNAL"
  permissions: string[];
};

/** The signed-in user, or null. */
export async function currentUser(): Promise<SessionUser | null> {
  const session = await auth();
  return (session?.user as SessionUser) ?? null;
}

/**
 * Require a signed-in, still-active user in a server component.
 *
 * The status check matters because sessions outlive the database: marking
 * someone Exited (or deleting them) previously left their existing session
 * working until the token expired. Their session refreshes status within a
 * minute, and from then on it no longer opens any door. A missing status is
 * treated as fine, so tokens issued before this shipped aren't locked out.
 */
export async function requireUser(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.status && user.status !== "ACTIVE") redirect("/login?revoked=1");
  return user;
}

/** Permission check helper (pure). */
export function can(user: SessionUser | null, key: PermissionKey): boolean {
  if (!user) return false;
  // The older Administration switches resolve through admin.access, so a
  // session issued before the change can't use a leftover grant.
  if ((ADMIN_ACCESS_KEYS as readonly string[]).includes(key)) return isAdminAccess(user);
  if (user.role === "SUPER_ADMIN" && (key === "admin.access" || key === "holidays.edit" || key === "timeoff.view_records")) return true;
  return !!user.permissions?.includes(key);
}

/** Knowledge Base access: its own toggle, implied by Create documents. Never for external logins. */
export function canUseKnowledgeBase(user: { role: string; userType?: string; permissions?: string[] }): boolean {
  if (user.role === "SUPER_ADMIN") return true;
  if (user.userType === "EXTERNAL") return false;
  const perms = user.permissions ?? [];
  return perms.includes("docs.view") || perms.includes("docs.manage");
}

/**
 * Require a specific permission in a server component; redirects home if the
 * user lacks it. (API routes use `guardApi` instead - see lib/api-guard.)
 */
export async function requirePermission(key: PermissionKey): Promise<SessionUser> {
  const user = await requireUser();
  if (!can(user, key)) redirect("/?denied=1");
  return user;
}


// ==========================================
// 4. Audit Log Helpers (formerly audit.ts)
// ==========================================

/** Append a security/audit entry. Never throws (best-effort). */
export async function audit(entry: {
  actorId?: string | null;
  actorEmail?: string | null;
  action: string;
  target?: string | null;
  meta?: Record<string, unknown>;
}) {
  try {
    await prisma.auditLog.create({
      data: {
        actorId: entry.actorId ?? null,
        actorEmail: entry.actorEmail ?? null,
        action: entry.action,
        target: entry.target ?? null,
        meta: entry.meta ? JSON.stringify(entry.meta) : undefined,
      },
    });
  } catch (e) {
    console.error("audit log failed:", e);
  }
}


// ==========================================
// 5. Mailing Integration (formerly mail.ts)
// ==========================================

const COMPANY = process.env.COMPANY_NAME || "Aydus";
const HR_EMAIL = process.env.HR_EMAIL || "";
const BASE_URL = process.env.AUTH_URL || "http://localhost:3000";
// FOUNDER_EMAIL used to be an extra recipient of leave-request emails (with
// Approve/Deny buttons). Leave is decided by the requester's managers only now,
// so it is no longer read.

let cached: Transporter | null = null;
function transport(): Transporter | null {
  if (cached) return cached;
  if (!process.env.SMTP_HOST) return null;
  cached = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT || 587) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  return cached;
}

/** Send email. Best-effort: logs and continues if SMTP isn't configured. */
export async function sendMail(opts: {
  to: string | string[];
  subject: string;
  html: string;
  replyTo?: string;
}) {
  const t = transport();
  if (!t) {
    console.warn(`[mail] SMTP not configured - skipping: "${opts.subject}"`);
    return;
  }
  try {
    await t.sendMail({ from: mailFrom(), ...opts });
  } catch (e) {
    console.error("[mail] send failed:", e);
  }
}

// -- HTML fragments (inline styles for email-client support)
function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// The email look (locked design): grey ground, the wordmark, a white card with
// a violet stripe on top, details in a clean table, violet buttons. Table
// layout and inline styles only, so Gmail and Outlook draw it the same.
const EM_SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
/** A body paragraph. */
const EP = `margin:0 0 14px;font-family:${EM_SANS};font-size:14.5px;line-height:1.55;color:#475569;`;
/** A small grey line under the buttons ("Or review it in the portal..."). */
const EP_NOTE = `margin:18px 0 0;font-family:${EM_SANS};font-size:12.5px;line-height:1.5;color:#64748B;`;
/** A link inside text. */
const EA = "color:#27272A;text-decoration:none;";

/**
 * Wraps an email body in the Aydus shell.
 *
 * `module` (e.g. "Time Off") used to label the email; the current design has
 * no label, so it is accepted and ignored.
 */
export function emailShell(heading: string, body: string, module?: string): string {
  void module;
  const W = 520;
  return (
    '<div style="margin:0;padding:0;background:#F1F5F9;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#F1F5F9" style="background:#F1F5F9;"><tr><td align="center" style="padding:28px 16px;">' +
    `<table role="presentation" width="${W}" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:${W}px;">` +
    `<tr><td style="padding:0 4px 14px;font-family:${EM_SANS};font-size:20px;font-weight:600;letter-spacing:-0.4px;color:#0F172A;">aydus</td></tr>` +
    "<tr><td>" +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFFFF" style="width:100%;background:#FFFFFF;border:1px solid #E5E5E5;border-radius:12px;border-collapse:separate;overflow:hidden;">' +
    '<tr><td height="4" bgcolor="#18181B" style="height:4px;line-height:4px;font-size:0;background:#18181B;border-radius:12px 12px 0 0;">&nbsp;</td></tr>' +
    `<tr><td style="padding:26px 28px 28px;font-family:${EM_SANS};color:#0F172A;">` +
    `<h1 style="margin:0 0 14px;font-family:${EM_SANS};font-size:20px;font-weight:600;letter-spacing:-0.3px;line-height:1.3;color:#0F172A;">${esc(heading)}</h1>` +
    body +
    "</td></tr></table>" +
    "</td></tr>" +
    `<tr><td style="padding:14px 4px 0;font-family:${EM_SANS};font-size:12px;color:#94A3B8;">Sent automatically by Team ${esc(COMPANY)}.</td></tr>` +
    "</table>" +
    "</td></tr></table></div>"
  );
}

const ROW_LINE = "border-top:1px solid #F1F5F9;";

export function detailTable(rows: string): string {
  // Every row draws a line above itself; the first one doesn't need it.
  let n = 0;
  const body = rows.split(ROW_LINE).reduce((acc, part, i) => (i === 0 ? part : acc + (n++ < 2 ? "" : ROW_LINE) + part), "");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border:1px solid #F1F5F9;border-radius:8px;border-collapse:separate;">${body}</table>`;
}

/** The status word as a small coloured pill. */
function statusPill(value: string): string {
  const v = value.toLowerCase();
  const [bg, fg] = v.startsWith("approved") ? ["#F0FDF4", "#15803D"] : v.startsWith("denied") || v.startsWith("declined") ? ["#FEF3F2", "#B42318"] : ["#FFFAEB", "#B54708"];
  return `<span style="display:inline-block;padding:2px 9px;border-radius:999px;background:${bg};color:${fg};font-size:12px;font-weight:500;line-height:18px;white-space:nowrap;">${esc(value)}</span>`;
}

/** `note` renders as a small sub-heading beneath the label, e.g. "For this request". */
export function detailRow(label: string, value: string, note?: string): string {
  const sub = note
    ? `<div style="margin-top:2px;font-size:11.5px;color:#94A3B8;">${esc(note)}</div>`
    : "";
  const shown = label === "Status" ? statusPill(value) : esc(value);
  return (
    "<tr>" +
    `<td valign="top" style="${ROW_LINE}width:96px;padding:10px 12px 10px 14px;font-family:${EM_SANS};font-size:13.5px;line-height:1.45;color:#64748B;vertical-align:top;">${esc(label)}${sub}</td>` +
    `<td valign="top" style="${ROW_LINE}padding:10px 14px 10px 0;font-family:${EM_SANS};font-size:13.5px;line-height:1.45;font-weight:500;color:#0F172A;vertical-align:top;word-break:break-word;">${shown}</td></tr>`
  );
}

export function warnBanner(text: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:0 0 14px;"><tr><td bgcolor="#FFFAEB" style="background:#FFFAEB;border:1px solid #FEDF89;border-radius:8px;padding:12px 14px;font-family:${EM_SANS};font-size:13px;line-height:1.5;color:#B54708;">⚠ &nbsp;${esc(text)}</td></tr></table>`;
}

/** One button cell. "danger" is the white Deny button. `labelHtml` is already escaped. */
function buttonCell(url: string, labelHtml: string, kind: "primary" | "danger" = "primary"): string {
  const [bg, fg, line] = kind === "danger" ? ["#FFFFFF", "#B42318", "#FECDCA"] : ["#18181B", "#FFFFFF", "#18181B"];
  return (
    `<td bgcolor="${bg}" style="background:${bg};border-radius:8px;">` +
    `<a href="${url}" style="display:inline-block;padding:11px 20px;border:1px solid ${line};border-radius:8px;background:${bg};color:${fg};font-family:${EM_SANS};font-size:14px;font-weight:600;line-height:18px;text-decoration:none;">${labelHtml}</a></td>`
  );
}

/** A single button. `bg` / `fg` are kept for old callers; the design has one violet button (or the white Deny one, `bordered`). */
export function emailButton(url: string, label: string, bg?: string, fg?: string, bordered = false): string {
  void bg; void fg;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 0;"><tr>${buttonCell(url, esc(label), bordered ? "danger" : "primary")}</tr></table>`;
}

export function twoButtons(approveUrl: string, denyUrl: string): string {
  return (
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 0;"><tr>' +
    buttonCell(approveUrl, "Approve") +
    '<td width="10" style="width:10px;font-size:0;line-height:0;">&nbsp;</td>' +
    buttonCell(denyUrl, "Deny", "danger") +
    "</tr></table>"
  );
}


// ==========================================
// 6. Leave Balance & Submission / Approval database operations (formerly timeoff.ts)
// ==========================================

export type Balance = {
  entitlement: number; // annual allowance for the cycle, e.g. 18
  monthlyRate: number; // earned per calendar month, e.g. 1.5
  accrued: number;     // earned so far this cycle
  used: number;        // paid days already committed (approved + pending) - what draws down the allowance
  availed: number;     // paid days actually taken: approved, and already begun
  /**
   * Provisional split for each request still awaiting a decision, worked out
   * live rather than read from the row. See splitPending.
   */
  pending: { id: string; paid: number; unpaid: number }[];
  available: number;   // accrued − used → what can be taken as PAID right now
  remaining: number;   // entitlement − used → headroom left in the whole cycle
  windowLabel: string;
  cycleEnd: string;
  joinDateLabel: string;
};

type UserForBalance = {
  id: string;
  name: string | null;
  email: string;
  joinDate: Date | null;
  annualEntitlement: number;
};

/** Current balance for a user, for the leave-year that `ref` falls in. */
export async function getBalance(user: UserForBalance, ref: Date = today()): Promise<Balance> {
  const entitlement = user.annualEntitlement;
  const rate = monthlyRate(entitlement);

  // No join date → no cycle to accrue against, so nothing is earned yet.
  // (createLeaveRequest refuses these users anyway and asks an admin to set one.)
  if (!user.joinDate) {
    return {
      entitlement, monthlyRate: rate, accrued: 0, used: 0, availed: 0, available: 0, pending: [],
      remaining: entitlement, windowLabel: "-", cycleEnd: "-", joinDateLabel: "-",
    };
  }

  // Before their first day there is no cycle to accrue against. Without this
  // guard leaveWindow() rolls back to a phantom cycle a year earlier and reports
  // it as complete, so someone added with a start date in the future saw the
  // full 18 days available before they'd worked at all.
  if (ref < user.joinDate) {
    const upcoming = leaveWindow(user.joinDate, user.joinDate);
    return {
      entitlement, monthlyRate: rate, accrued: 0, used: 0, availed: 0, available: 0, pending: [],
      remaining: entitlement,
      windowLabel: upcoming.label,
      cycleEnd: fmtDate(upcoming.end),
      joinDateLabel: fmtDate(user.joinDate),
    };
  }

  const win = leaveWindow(user.joinDate, ref);
  const rows = await prisma.leaveRequest.findMany({
    where: {
      userId: user.id,
      status: { in: ["APPROVED", "PENDING"] },
      startDate: { gte: win.start, lte: win.end },
    },
    select: { id: true, paidDays: true, status: true, startDate: true, endDate: true, workingDays: true },
  });
  // Only the PAID portion draws down the allowance - days already taken as
  // unpaid cost the employee nothing from their balance.
  //
  // Two different sums, deliberately:
  //   used   - approved AND pending, so a day can't be booked twice while a
  //            request is waiting on a decision.
  //   availed- approved and already begun. "Availed till date" has to mean days
  //            actually taken; counting a pending request for next week as
  //            leave someone has had would be a plain untruth.
  const now = today();
  const accrued = accruedBy(win.start, ref, entitlement);

  const approved = rows.filter((r) => r.status === "APPROVED");
  const approvedUsed = round1(approved.reduce((s, r) => s + r.paidDays, 0));
  const availed = round1(
    approved.filter((r) => r.startDate <= now).reduce((s, r) => s + r.paidDays, 0)
  );

  const pending = splitPending(
    rows.filter((r) => r.status === "PENDING"),
    win.start,
    entitlement,
    approvedUsed
  );
  const used = round1(approvedUsed + pending.reduce((s, p) => s + p.paid, 0));

  return {
    entitlement,
    monthlyRate: rate,
    accrued,
    used,
    availed,
    pending,
    available: round1(Math.max(0, accrued - used)),
    remaining: round1(Math.max(0, entitlement - used)),
    windowLabel: win.label,
    cycleEnd: fmtDate(win.end),
    joinDateLabel: fmtDate(user.joinDate),
  };
}

/**
 * Active users holding a permission - whether it came from their role OR from a
 * per-user grant.
 *
 * Both paths matter: employees hold ZERO role-level permissions by design (see
 * DEFAULT_GRANTS), so every toggle an admin flips on the permissions screen is a
 * per-user grant. Checking only the role would have meant nobody but the Super
 * Admin ever appeared here, and a person given "Approve / deny leave" could
 * approve in the app yet never be emailed about it.
 */
async function usersWithPermission(key: PermissionKey): Promise<{ name: string | null; email: string }[]> {
  return prisma.user.findMany({
    where: {
      status: "ACTIVE",
      OR: [
        { role: { permissions: { some: { permission: { key } } } } },
        { userPermissions: { some: { permission: { key } } } },
      ],
    },
    select: { name: true, email: true },
  });
}

/** Normalise, de-duplicate and drop empties from a recipient list. */
function recipientList(emails: (string | null | undefined)[], exclude?: string): string[] {
  const skip = (exclude || "").trim().toLowerCase();
  return Array.from(
    new Set(emails.map((e) => (e || "").trim().toLowerCase()).filter(Boolean))
  ).filter((e) => e !== skip);
}

export type SubmitResult =
  | { ok: false; message: string }
  | { ok: true; message: string; workingDays: number; balance: Balance & { after: number; over: number } };

/** Create a leave request (status PENDING) and notify approvers. */
export async function createLeaveRequest(
  userId: string,
  input: { startDate: string; endDate: string; reason?: string }
): Promise<SubmitResult> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) return { ok: false, message: "User not found." };
  if (!user.joinDate) return { ok: false, message: "Your join date isn't set yet - please ask an admin to set it before requesting leave." };

  const start = parseISODate(input.startDate);
  const end = parseISODate(input.endDate);
  if (!start || !end) return { ok: false, message: "Please choose valid dates." };
  if (end < start) return { ok: false, message: "End date cannot be before the start date." };
  if (start < user.joinDate) {
    return { ok: false, message: `You can't request leave before your join date (${fmtDate(user.joinDate)}).` };
  }

  const workingDays = countWorkingDays(start, end);
  if (workingDays < 1) {
    return { ok: false, message: "That range has no working days - Sunday is excluded." };
  }

  // Day by day, so leave that crosses an accrual anniversary picks up the days
  // it earns partway through.
  const bal = await getBalance(user, start);
  const win = leaveWindow(user.joinDate, start);
  const paidDays = paidDaysFor(win.start, start, end, user.annualEntitlement, bal.used);
  const unpaidDays = round1(workingDays - paidDays);
  // "After this" counts against the CYCLE allowance, not what's accrued today -
  // it's the number people track, and it matches the balance panel's headline.
  const after = round1(bal.remaining - paidDays);
  const over = unpaidDays;

  const token = randomBytes(24).toString("base64url");
  const req = await prisma.leaveRequest.create({
    data: {
      userId: user.id,
      startDate: start,
      endDate: end,
      workingDays,
      paidDays,
      unpaidDays,
      reason: input.reason?.trim() || null,
      status: "PENDING",
      token,
    },
  });

  await audit({
    actorId: user.id, actorEmail: user.email, action: "leave.request", target: req.id,
    meta: { startDate: input.startDate, endDate: input.endDate, workingDays, paidDays, unpaidDays }
  });

  // Confirmation to the employee that their request was received.
  await notifyEmployeeSubmitted({
    to: user.email, name: user.name || user.email,
    startDate: input.startDate, endDate: input.endDate, workingDays,
    paidDays, unpaidDays, reason: input.reason?.trim() || "",
  });

  // Notify approvers (email with in-app link + one-click buttons).
  await notifyApprovers({
    userId: user.id,
    reqId: req.id, token, name: user.name || user.email, email: user.email,
    startDate: input.startDate, endDate: input.endDate, workingDays,
    paidDays, unpaidDays, reason: input.reason?.trim() || "",
  });

  let message = `Your request was submitted. ${COMPANY} will email you once it's reviewed.`;
  if (unpaidDays > 0) {
    message +=
      ` This request is ${workingDays} working day(s) - ${paidDays} paid + ${unpaidDays} unpaid.` +
      ` Paid leave builds up at ${bal.monthlyRate} day(s) a month, and you'd accrued ${bal.accrued} of ${bal.entitlement} by then.`;
  } else {
    message += ` If approved, you'll have ${after} of ${bal.entitlement} paid day(s) left this cycle.`;
  }

  return { ok: true, message, workingDays, balance: { ...bal, after, over } };
}

export type DecisionResult =
  | { ok: false; message: string }
  | { ok: true; status: "APPROVED" | "DENIED"; employeeName: string; workingDays: number; alreadyDecided?: boolean; message: string };

/** Approve or deny a request. Used by the in-app dashboard AND email links. */
/** Compares two secrets in constant time, so timing can't reveal how much of a guess was right. */
function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

export async function decideLeaveRequest(args: {
  requestId: string;
  action: "approve" | "deny";
  via: "In-app" | "Email link";
  token?: string;      // required for email path
  deciderId?: string;  // set for in-app path
  deciderEmail?: string;
}): Promise<DecisionResult> {
  const req = await prisma.leaveRequest.findUnique({
    where: { id: args.requestId },
    include: { user: true },
  });
  if (!req) return { ok: false, message: "We couldn't find that leave request." };
  if (args.token !== undefined && !sameSecret(req.token ?? "", args.token)) {
    return { ok: false, message: "This approval link is not valid." };
  }
  // Nobody approves their own leave, however much access they have.
  if (args.deciderId && args.deciderId === req.userId) {
    return { ok: false, message: "You can't decide your own leave. Someone else has to." };
  }

  const employeeName = req.user.name || req.user.email;

  if (req.status !== "PENDING") {
    return {
      ok: true, status: req.status as "APPROVED" | "DENIED", alreadyDecided: true,
      employeeName, workingDays: req.workingDays,
      message: `This request was already ${req.status.toLowerCase()}. No action taken.`,
    };
  }

  const newStatus: LeaveStatus = args.action === "approve" ? "APPROVED" : "DENIED";

  // Settle the split at the moment of approval, from the balance as it stands
  // now - not as it stood when the request was made. Between those two moments
  // another request may have been approved or withdrawn, or a month's accrual
  // may have landed, and the employee should get whichever is true on the day.
  let paidDays = req.paidDays;
  let unpaidDays = req.unpaidDays;
  if (newStatus === "APPROVED") {
    const bal = await getBalance(req.user);
    const settled = bal.pending.find((p) => p.id === req.id);
    if (settled) {
      paidDays = settled.paid;
      unpaidDays = settled.unpaid;
    }
  }

  await prisma.leaveRequest.update({
    where: { id: req.id },
    data: {
      status: newStatus,
      paidDays,
      unpaidDays,
      decidedById: args.deciderId ?? null,
      decidedAt: new Date(),
      decidedVia: args.via,
    },
  });

  await audit({
    actorId: args.deciderId ?? null, actorEmail: args.deciderEmail ?? null,
    action: `leave.${args.action}`, target: req.id, meta: { via: args.via }
  });

  // The split settled just above is what the employee is told, and what the
  // record now holds - the two can't disagree.
  await notifyEmployeeDecision({
    to: req.user.email, name: employeeName, decision: newStatus,
    startDate: fmtDate(req.startDate), endDate: fmtDate(req.endDate),
    workingDays: req.workingDays, paidDays, unpaidDays,
    reason: req.reason || "",
  });
  if (newStatus === "APPROVED") {
    // Copy the approval to HR plus whoever keeps the leave records - minus the
    // requester, who already received their own decision email above.
    const watchers = await usersWithPermission("timeoff.view_records");
    const to = recipientList([HR_EMAIL, ...watchers.map((w) => w.email)], req.user.email);
    if (to.length > 0) {
      await notifyApprovedCopy({
        to,
        name: employeeName, email: req.user.email,
        startDate: fmtDate(req.startDate), endDate: fmtDate(req.endDate),
        workingDays: req.workingDays, paidDays, unpaidDays,
        reason: req.reason || "",
      });
    }
  }

  return {
    ok: true, status: newStatus as "APPROVED" | "DENIED", employeeName, workingDays: req.workingDays,
    message: `${employeeName}'s leave (${req.workingDays} working day(s)) has been ${newStatus.toLowerCase()}.`,
  };
}

// -- Email composition

/** Where new-hire joining forms are announced. Override with HR_INTAKE_EMAIL. */
const HR_INTAKE_EMAIL = process.env.HR_INTAKE_EMAIL || "talent@aydus.co";
const TYPE_NAMES: Record<string, string> = { FULL_TIME: "Full time", INTERNSHIP: "Internship", FREELANCE: "Freelance" };

/**
 * Tells HR a new hire has filled in their joining form. Names and dates only:
 * KYC numbers and documents never go out by email - the button opens the
 * person in the portal, where the admin-only KYC card shows them.
 */
export async function sendIntakeSubmittedEmail(p: {
  userId: string; name: string; workEmail: string; personalEmail: string; joinDate: string; employmentType: string;
}) {
  const [y, m, d] = p.joinDate.split("-").map(Number);
  const joining = y ? new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : p.joinDate;
  const url = `${BASE_URL}/admin/employees/${p.userId}`;
  const rows =
    detailRow("Name", p.name) +
    detailRow("Joining", joining) +
    detailRow("Type", TYPE_NAMES[p.employmentType] ?? p.employmentType) +
    detailRow("Personal email", p.personalEmail) +
    detailRow("Work email", p.workEmail, "Created when you onboard them in Administration");
  const html = emailShell(
    `${p.name} filled in their joining form`,
    `<p style="${EP}">${esc(p.name)} has submitted their details, KYC documents and bank details. Check them in the portal, then onboard them from Administration.</p>` +
    detailTable(rows) +
    `${ctaButton(esc(url), `Open ${esc(p.name.split(" ")[0] || p.name)}'s profile`)}` +
    `<p style="${EP_NOTE}">KYC numbers and documents aren't included in this email. Only admins can see them in the portal.</p>`,
    "People",
  );
  await sendMail({ to: HR_INTAKE_EMAIL, replyTo: p.personalEmail, subject: `New joiner: ${p.name} filled in their joining form`, html });
}

/**
 * A new joiner's joining link (sent from Administration › Joining to the
 * personal email Ashby gave): their details, KYC and bank details, and the
 * agreement to sign.
 */
export async function sendJoiningLinkEmail(to: string, name: string, url: string, days: number, startDate: Date | null) {
  const first = name.split(" ")[0] || name;
  const start = startDate ? startDate.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : null;
  const html = emailShell(
    `Welcome to ${COMPANY}`,
    `<p style="${EP}">Hi ${esc(first)},</p>` +
    `<p style="${EP}">We're glad you're joining ${COMPANY}${start ? ` on ${esc(start)}` : ""}. Use the link below to fill in your details, KYC and bank details, and to sign your agreement. You'll only need to do this once. The link works for ${days} days.</p>` +
    `${ctaButton(url, "Fill in my details and sign")}` +
    `<p style="${EP_NOTE}">If you weren't expecting this, you can ignore this email.</p>`,
    "People",
  );
  await sendMail({ to, replyTo: HR_INTAKE_EMAIL, subject: `Your ${COMPANY} joining form and agreement`, html });
}

/** Invite to join the portal, with a one-time, expiring link. */
export async function sendInviteEmail(to: string, inviteUrl: string, invitedBy: string, days: number) {
  void invitedBy; // The canvas copy doesn't name who invited them.
  const html = emailShell(
    `Welcome to ${COMPANY}`,
    `<p style="${EP}">Hi,</p>` +
    `<p style="${EP}">You've been invited to the ${COMPANY} team portal. Fill in your details and choose a password to set up your account. The link works for ${days} days.</p>` +
    `${ctaButton(inviteUrl, `Set up my account`)}` +
    `<p style="${EP_NOTE}">If you weren't expecting this, you can ignore this email.</p>`
  );
  await sendMail({ to, subject: `You're invited to Team ${COMPANY}`, html });
}

/**
 * Sent once, right after Access provisioning creates someone's Google
 * Workspace account: their new work email and the one-time password it was
 * created with. The password is otherwise only ever shown once in-app
 * ("Reveal temporary password"), so losing this email means asking an admin
 * to reset it instead.
 */
export async function sendOnboardingCredentialsEmail(to: string, name: string, workEmail: string, tempPassword: string) {
  const rows =
    detailRow("Work email", workEmail) +
    detailRow("Temporary password", tempPassword, "You'll be asked to set your own on first sign-in");
  const html = emailShell(
    `Your ${COMPANY} account is ready`,
    `<p style="${EP}">Hi ${esc(name.split(" ")[0] || name)},</p>` +
    `<p style="${EP}">Your ${COMPANY} Google Workspace account has been created. Use these to sign in for the first time - you'll be asked to choose your own password straight away.</p>` +
    detailTable(rows) +
    `<p style="${EP_NOTE}">Keep this email private. If you weren't expecting it, let us know.</p>`
  );
  await sendMail({ to, subject: `Your ${COMPANY} account is ready`, html });
}

/**
 * For tools with no provisioning API: the account only comes into existence
 * when the person signs in themselves via "Continue with Google," so instead
 * of a real grant step this just points them at it. Nothing to reveal later -
 * unlike sendOnboardingCredentialsEmail, there's no secret, just a link.
 */
export async function sendToolAccessEmail(to: string, name: string, toolName: string, signInUrl: string) {
  const html = emailShell(
    `${toolName} access is ready`,
    `<p style="${EP}">Hi ${esc(name.split(" ")[0] || name)},</p>` +
    `<p style="${EP}">You now have ${esc(toolName)} access. Sign in with your ${COMPANY} Google account - no separate password needed.</p>` +
    `${ctaButton(esc(signInUrl), `Open ${esc(toolName)}`)}`
  );
  await sendMail({ to, subject: `${toolName} access is ready`, html });
}

/** Offboarding: tell admins which shared passwords the person could see, so they get changed. */
export async function sendPasswordRotationEmail(to: string[], person: string, task: string, link: string) {
  if (to.length === 0) return;
  const html = emailShell(
    `Change shared passwords: ${person} was offboarded`,
    `<p style="${EP}">${esc(person)} has been offboarded. They could open shared logins in Bitwarden, and a password someone already knows still works after their access is removed.</p>` +
    `<p style="${EP}"><b>${esc(task)}</b>, then mark the step done in the portal.</p>` +
    `${ctaButton(esc(link), "Open the offboarding")}`
  );
  await sendMail({ to, subject: `Change shared passwords: ${person} was offboarded`, html });
}

/**
 * Bitwarden emails the organization invite itself, to the person's work
 * address - this is just the heads-up to their personal inbox so they know
 * to go look for it, same best-effort pattern as the other access emails.
 */
export async function sendBitwardenInviteEmail(to: string, name: string, toolName: string, workEmail: string) {
  const rows = detailRow("Check your inbox at", workEmail, "Bitwarden emails the invite there, not here");
  const html = emailShell(
    `${toolName} access is on the way`,
    `<p style="${EP}">Hi ${esc(name.split(" ")[0] || name)},</p>` +
    `<p style="${EP}">You've been granted ${esc(toolName)} access through our shared password vault (Bitwarden). Bitwarden is sending you an organization invite by email - but to your work inbox, not this one.</p>` +
    detailTable(rows) +
    `<p style="margin:14px 0 0;font-family:${EM_SANS};font-size:14.5px;line-height:1.55;color:#475569;">Open that invite, set a master password to create your Bitwarden account, and you'll see the ${esc(toolName)} login once it's confirmed on our end.</p>`
  );
  await sendMail({ to, subject: `${toolName} access is on the way`, html });
}

/**
 * When Google Workspace isn't part of onboarding, there's no account-ready
 * email to send - but the person still just got real tool access, usually
 * through Bitwarden invites landing straight in this same inbox. This ties
 * it together with one summary so it doesn't look like nothing happened.
 */
/** One tool in the "your tools" email: how the person gets into it. */
export type ToolHowTo = {
  name: string;
  /** workspace: their Aydus Google account; group: sign in with Google/SSO; vault: shared login in Bitwarden;
   *  google: "Continue with Google" on the tool's site; invite: the tool emails them an invite; manual: set up by hand. */
  kind: "workspace" | "group" | "vault" | "google" | "invite" | "manual";
  url?: string | null;
};

/**
 * Sent once an onboarding run finishes: every tool they now have and exactly
 * what to do to get into each one (Bitwarden steps included). The Google
 * password itself goes in its own email (sendOnboardingCredentialsEmail).
 */
export async function sendOnboardingToolsEmail(to: string, name: string, workEmail: string | null, inviteInbox: string, tools: ToolHowTo[]) {
  const P = (html: string, last = false) => `<p style="${last ? EP.replace("0 0 14px", "0") : EP}">${html}</p>`;
  const H = (t: string) => `<p style="margin:18px 0 8px;font-family:${EM_SANS};font-size:13.5px;font-weight:600;color:#0F172A;">${esc(t)}</p>`;
  const LI = (html: string) => `<li style="margin:0 0 4px;">${html}</li>`;
  const UL = (items: string[]) => `<ul style="margin:0 0 14px;padding-left:20px;font-family:${EM_SANS};font-size:14px;line-height:1.7;color:#475569;">${items.join("")}</ul>`;
  const OL = (items: string[]) => `<ol style="margin:0 0 14px;padding-left:20px;font-family:${EM_SANS};font-size:14px;line-height:1.7;color:#475569;">${items.join("")}</ol>`;
  const link = (url: string) => `<a href="${esc(url)}" style="${EA}">${esc(url.replace(/^https?:\/\//, "").replace(/\/$/, ""))}</a>`;
  const b = (t: string) => `<b style="color:#0F172A;">${esc(t)}</b>`;
  const acct = workEmail ? b(workEmail) : "your work email";

  const of = (k: ToolHowTo["kind"]) => tools.filter((t) => t.kind === k);
  let body =
    P(`Hi ${esc(name.split(" ")[0] || name)},`) +
    P(`Welcome aboard! Here's how to get into each tool.`);

  const ws = of("workspace");
  if (ws.length) {
    body += H("1. Your Aydus Google account") +
      P(`Sign in at ${link("https://mail.google.com")} with ${acct} and the temporary password from our other email ("Your ${COMPANY} account is ready"). You'll choose your own password straight away. Do this first: most other tools use this account.`, true);
  }
  const vault = of("vault");
  if (vault.length) {
    body += H("Shared logins in Bitwarden") +
      P(`${vault.map((t) => b(t.name)).join(", ")} ${vault.length === 1 ? "is a shared login" : "are shared logins"}, kept in our password manager, Bitwarden. To use ${vault.length === 1 ? "it" : "them"}:`) +
      OL([
        LI(`Open the email from Bitwarden sent to ${b(inviteInbox)} and click <b>Join organization</b>.`),
        LI(`Create your Bitwarden account with a strong master password. Write it down somewhere safe: Bitwarden can't reset it for you.`),
        LI(`Install the Bitwarden browser extension from ${link("https://bitwarden.com/download/")} and log in to it.`),
        LI(`Once we confirm you (usually the same day), the login${vault.length === 1 ? "" : "s"} appear in your vault. Open the tool's site and let Bitwarden fill in the username and password.`),
      ]);
  }
  const sso = [...of("group"), ...of("google")];
  if (sso.length) {
    body += H("Sign in with your Aydus Google account") +
      UL(sso.map((t) => LI(`${b(t.name)}: ${t.url ? `go to ${link(t.url)} and ` : ""}choose <b>Continue with Google</b>`)));
  }
  const inv = of("invite");
  if (inv.length) {
    body += H("Invites from the tool itself") +
      UL(inv.map((t) => LI(`${b(t.name)}: you'll get an invite email from ${esc(t.name)} at ${b(inviteInbox)}. Accept it to get in.`)));
  }
  const man = of("manual");
  if (man.length) {
    body += H("Being set up by the team") +
      UL(man.map((t) => LI(`${b(t.name)}: an invite will reach ${b(inviteInbox)} shortly`)));
  }
  body += `<p style="${EP_NOTE}">Stuck on any of these? Just reply to this email.</p>`;

  const html = emailShell(`Your ${COMPANY} tools`, body);
  await sendMail({ to, replyTo: HR_INTAKE_EMAIL, subject: `Your ${COMPANY} tools: how to get in`, html });
}

export async function sendWelcomeToolsEmail(to: string, name: string, toolNames: string[]) {
  const list = toolNames.map((t) => `<li style="margin:0 0 6px;">${esc(t)}</li>`).join("");
  const html = emailShell(
    `Welcome to ${COMPANY}`,
    `<p style="${EP}">Hi ${esc(name.split(" ")[0] || name)},</p>` +
    `<p style="${EP}">Welcome aboard! You've just been granted access to:</p>` +
    `<ul style="margin:0 0 14px;padding-left:20px;font-family:${EM_SANS};font-size:14px;line-height:1.7;color:#0F172A;">${list}</ul>` +
    `<p style="margin:0;font-family:${EM_SANS};font-size:14.5px;line-height:1.55;color:#475569;">Any shared-login tools in that list invite you by email separately - keep an eye on this inbox for those.</p>`
  );
  await sendMail({ to, subject: `Welcome to ${COMPANY} - your tool access`, html });
}

/** Password-reset email with a one-time, expiring link. */
export async function sendPasswordResetEmail(to: string, name: string, resetUrl: string) {
  const html = emailShell(
    "Reset your password",
    `<p style="${EP}">Hi ${esc(name.split(" ")[0])},</p>` +
    `<p style="${EP}">We received a request to reset your ${COMPANY} portal password. Click below to choose a new one. This link expires in 1 hour and can be used once.</p>` +
    `${ctaButton(resetUrl, `Reset password`)}` +
    `<p style="${EP_NOTE}">If you didn't request this, ignore this email. Your password won't change.</p>`
  );
  await sendMail({ to, subject: `Reset your ${COMPANY} password`, html });
}

/**
 * "Someone put work in your name" - the email twin of the in-app notification.
 *
 * Both assignment emails are best-effort: sendMail swallows its own failures,
 * so a bounced address can never undo the assignment that triggered it.
 */
function greetingFor(name: string | null, email: string): string {
  const first = (name || "").trim().split(" ")[0] || email;
  return `<p style="${EP}">Hi ${esc(first)},</p>`;
}

function ctaButton(href: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 0;"><tr>${buttonCell(href, label)}</tr></table>`;
}

/**
 * To each manager when someone applies for leave or work from home, with
 * Approve / Deny buttons. Each button opens a confirm page (mail scanners
 * open links by themselves, so opening one never decides anything) and the
 * link only works for that manager, on that request, while it's pending.
 */
export async function sendLeaveWfhRequestEmail(opts: {
  to: string;
  managerName: string | null;
  name: string;
  email: string;
  type: string;
  startDate: string;
  endDate: string;
  reason: string | null;
  requestId: string;
  managerId: string;
  token: string;
}) {
  const link = (action: "approve" | "deny") =>
    `${BASE_URL}/api/leave/decision?id=${encodeURIComponent(opts.requestId)}&m=${encodeURIComponent(opts.managerId)}&t=${encodeURIComponent(opts.token)}&action=${action}`;
  const dates = opts.startDate === opts.endDate ? opts.startDate : `${opts.startDate}  →  ${opts.endDate}`;
  const rows =
    detailRow("Employee", opts.name) +
    detailRow("Type", opts.type) +
    detailRow("Dates", dates) +
    detailRow("Reason", opts.reason || "-");
  const html = emailShell(
    `${opts.name} asked for ${opts.type}`,
    greetingFor(opts.managerName, opts.to) +
    `<p style="${EP}">${esc(opts.name)} has asked for ${esc(opts.type)}. You can decide right here.</p>` +
    detailTable(rows) +
    twoButtons(link("approve"), link("deny")) +
    `<p style="${EP_NOTE}">Or review it in the portal: <a href="${BASE_URL}/attendance" style="${EA}">Attendance</a>.</p>`,
    "Attendance"
  );
  await sendMail({ to: opts.to, replyTo: opts.email, subject: `${opts.type} request from ${opts.name} - ${dates}`, html });
}

/** To the employee once their request is approved or denied. */
export async function sendLeaveWfhDecisionEmail(opts: {
  to: string;
  name: string | null;
  type: string;
  startDate: string;
  endDate: string;
  approved: boolean;
  decidedBy: string;
  note: string | null;
}) {
  const dates = opts.startDate === opts.endDate ? opts.startDate : `${opts.startDate}  →  ${opts.endDate}`;
  const verdict = opts.approved ? "approved" : "denied";
  const rows =
    detailRow("Type", opts.type) +
    detailRow("Dates", dates) +
    detailRow("Status", opts.approved ? "Approved" : "Denied") +
    detailRow("Decided by", opts.decidedBy) +
    (opts.note ? detailRow("Note", opts.note) : "");
  const html = emailShell(
    `Your ${opts.type} request was ${verdict}`,
    greetingFor(opts.name, opts.to) +
    detailTable(rows) +
    ctaButton(`${BASE_URL}/attendance?tab=apply`, "Open Attendance"),
    "Attendance"
  );
  await sendMail({ to: opts.to, subject: `Your ${opts.type} request was ${verdict} - ${dates}`, html });
}

export async function sendTaskAssignedEmail(opts: {
  to: string;
  recipientName: string | null;
  actorName: string;
  title: string;
  description?: string | null;
  deadline?: string | null;
}) {
  const rows =
    detailRow("Task", opts.title) +
    (opts.description ? detailRow("Details", opts.description) : "") +
    (opts.deadline ? detailRow("Deadline", opts.deadline) : "") +
    detailRow("Assigned by", opts.actorName);

  const html = emailShell(
    `${opts.actorName} assigned a task to you`,
    greetingFor(opts.recipientName, opts.to) +
    `<p style="${EP}">It's on your board.</p>` +
    detailTable(rows) +
    ctaButton(`${BASE_URL}/kanban`, "Open your board"),
    "Kanban"
  );
  await sendMail({ to: opts.to, subject: `${opts.actorName} assigned a task to you - ${opts.title}`, html });
}

export async function sendWeeklyGoalsAddedEmail(opts: {
  to: string;
  recipientName: string | null;
  addedBy: string;
  goals: { title: string; deadline: string | null }[];
  boardPath: string;
}) {
  const n = opts.goals.length;
  const rows = opts.goals.map((g) => detailRow(g.deadline ? `Due ${g.deadline}` : "Weekly goal", g.title)).join("");
  const html = emailShell(
    `${n} new weekly goal${n === 1 ? "" : "s"} for you`,
    greetingFor(opts.recipientName, opts.to) +
    `<p style="${EP}">${esc(opts.addedBy)} added ${n === 1 ? "this goal" : "these goals"} to your Kanban board.</p>` +
    detailTable(rows) +
    ctaButton(`${BASE_URL}${opts.boardPath}`, "Open your board"),
    "Weekly Goals"
  );
  await sendMail({ to: opts.to, subject: `${opts.addedBy} added ${n} weekly goal${n === 1 ? "" : "s"} for you`, html });
}

export async function sendGoalAssignedEmail(opts: {
  to: string;
  recipientName: string | null;
  actorName: string;
  title: string;
  spaceName: string;
  campaignId: string;
  description?: string | null;
  deadline?: string | null;
}) {
  const rows =
    detailRow("Goal", opts.title) +
    detailRow("Space", opts.spaceName) +
    (opts.description ? detailRow("Details", opts.description) : "") +
    (opts.deadline ? detailRow("Deadline", opts.deadline) : "") +
    detailRow("Added by", opts.actorName);

  const html = emailShell(
    `${opts.actorName} added a goal to you in ${opts.spaceName}`,
    greetingFor(opts.recipientName, opts.to) +
    `<p style="${EP}">You're named as its owner.</p>` +
    detailTable(rows) +
    ctaButton(`${BASE_URL}/sheets?c=${encodeURIComponent(opts.campaignId)}`, "Open the space"),
    "Spaces"
  );
  await sendMail({
    to: opts.to,
    subject: `${opts.actorName} added a goal to you in ${opts.spaceName} - ${opts.title}`,
    html,
  });
}

export async function sendTicketAssignedEmail(opts: {
  to: string;
  recipientName: string | null;
  actorName: string;
  title: string;
  assignees: string;
  description?: string | null;
  deadline?: string | null;
}) {
  const rows =
    detailRow("Ticket", opts.title) +
    (opts.description ? detailRow("Details", opts.description) : "") +
    detailRow("Assigned to", opts.assignees || "Nobody") +
    (opts.deadline ? detailRow("Deadline", opts.deadline) : "") +
    detailRow("Assigned by", opts.actorName);

  const html = emailShell(
    `${opts.actorName} assigned a ticket to you`,
    greetingFor(opts.recipientName, opts.to) +
    detailTable(rows) +
    ctaButton(`${BASE_URL}/tickets`, "Open Tickets"),
    "Tickets"
  );
  await sendMail({ to: opts.to, subject: `${opts.actorName} assigned a ticket to you - ${opts.title}`, html });
}

/** Told to the raiser and everyone it was on, once a ticket is closed. */
export async function sendTicketClosedEmail(opts: {
  to: string;
  recipientName: string | null;
  actorName: string;
  title: string;
  raisedBy: string;
  assignees: string;
  resolution: string;
}) {
  const rows =
    detailRow("Ticket", opts.title) +
    detailRow("Resolution", opts.resolution) +
    detailRow("Closed by", opts.actorName);

  const html = emailShell(
    `${opts.actorName} closed a ticket`,
    greetingFor(opts.recipientName, opts.to) +
    detailTable(rows) +
    ctaButton(`${BASE_URL}/tickets`, "Open Tickets"),
    "Tickets"
  );
  await sendMail({ to: opts.to, subject: `${opts.actorName} closed a ticket - ${opts.title}`, html });
}

/** Told to the raiser and everyone it's on when a closed ticket comes back. */
export async function sendTicketReopenedEmail(opts: {
  to: string;
  recipientName: string | null;
  actorName: string;
  title: string;
  raisedBy: string;
  assignees: string;
}) {
  const rows =
    detailRow("Ticket", opts.title) +
    detailRow("Raised by", opts.raisedBy) +
    detailRow("Assigned to", opts.assignees || "Nobody") +
    detailRow("Reopened by", opts.actorName);

  const html = emailShell(
    `${opts.actorName} reopened a ticket`,
    greetingFor(opts.recipientName, opts.to) +
    detailTable(rows) +
    ctaButton(`${BASE_URL}/tickets`, "Open Tickets"),
    "Tickets"
  );
  await sendMail({ to: opts.to, subject: `${opts.actorName} reopened a ticket - ${opts.title}`, html });
}

async function notifyApprovers(r: {
  userId: string;
  reqId: string; token: string; name: string; email: string;
  startDate: string; endDate: string; workingDays: number;
  paidDays: number; unpaidDays: number; reason: string;
}) {
  // Leave is approved by the requester's manager(s) only (31 Dec 2026), so the
  // email with its one-click buttons goes to them alone - no longer to the
  // "Approve / deny leave" holders or the FOUNDER_EMAIL extra recipient.
  const approvers = await prisma.user.findMany({
    where: { status: "ACTIVE", deletedAt: null, id: { not: r.userId }, OR: [{ directReports: { some: { id: r.userId } } }, { managees: { some: { userId: r.userId } } }] },
    select: { email: true },
  });
  const recipients = recipientList(approvers.map((a) => a.email));
  if (recipients.length === 0) return;

  const approveUrl = `${BASE_URL}/api/timeoff/decision?id=${encodeURIComponent(r.reqId)}&token=${encodeURIComponent(r.token)}&action=approve`;
  const denyUrl = `${BASE_URL}/api/timeoff/decision?id=${encodeURIComponent(r.reqId)}&token=${encodeURIComponent(r.token)}&action=deny`;

  // Kept: an approver deciding on a request should see at a glance that part of
  // it isn't covered, without reading down the table.
  const warn = r.unpaidDays > 0
    ? warnBanner(`Exceeds accrued paid leave - ${r.paidDays} of these ${r.workingDays} days are paid, ${r.unpaidDays} would be unpaid.`)
    : "";

  const rows =
    detailRow("Employee", r.name) +
    detailRow("Email", r.email) +
    detailRow("Dates", `${r.startDate}  →  ${r.endDate}`) +
    detailRow("Working days", String(r.workingDays)) +
    detailRow("Paid days", String(r.paidDays), "For this request") +
    detailRow("Unpaid days", String(r.unpaidDays), "For this request") +
    detailRow("Reason", r.reason || "-");

  const html = emailShell(
    "New leave request",
    warn +
    `<p style="${EP}">${esc(r.name)} has requested <strong>${r.workingDays} working day(s)</strong> of leave.</p>` +
    detailTable(rows) +
    twoButtons(approveUrl, denyUrl) +
    `<p style="${EP_NOTE}">Or review it in the portal: <a href="${BASE_URL}/timeoff" style="${EA}">Time Off</a>.</p>`,
    "Time Off"
  );

  await sendMail({
    to: recipients,
    replyTo: r.email,
    subject: `Leave request from ${r.name} - ${r.workingDays} day(s)`,
    html,
  });
}

/** Confirmation to the employee that their request was received (pending). */
async function notifyEmployeeSubmitted(r: {
  to: string; name: string;
  startDate: string; endDate: string; workingDays: number;
  paidDays: number; unpaidDays: number; reason: string;
}) {
  // Just this request. Balance and accrual belong on the Time Off screen, where
  // they're live - an emailed figure is only true at the moment it was sent.
  const rows =
    detailRow("Dates", `${r.startDate}  →  ${r.endDate}`) +
    detailRow("Working days", String(r.workingDays)) +
    detailRow("Paid days", String(r.paidDays), "For this request") +
    detailRow("Unpaid days", String(r.unpaidDays), "For this request") +
    detailRow("Reason", r.reason || "-") +
    detailRow("Status", "Pending approval");

  const html = emailShell(
    "Leave request received",
    `<p style="${EP}">Hi ${esc(r.name.split(" ")[0])},</p>` +
    `<p style="${EP}">We’ve received your leave request. It’s now awaiting approval - you’ll get another email once it’s decided.</p>` +
    detailTable(rows),
    "Time Off"
  );

  await sendMail({
    to: r.to,
    subject: `📨 Leave request received - ${COMPANY}`,
    html,
  });
}

async function notifyEmployeeDecision(r: {
  to: string; name: string; decision: "APPROVED" | "DENIED";
  startDate: string; endDate: string; workingDays: number;
  paidDays: number; unpaidDays: number; reason: string;
}) {
  const approved = r.decision === "APPROVED";
  const rows =
    detailRow("Dates", `${r.startDate}  →  ${r.endDate}`) +
    detailRow("Working days", String(r.workingDays)) +
    detailRow("Paid days", String(r.paidDays), "For this request") +
    detailRow("Unpaid days", String(r.unpaidDays), "For this request") +
    detailRow("Reason", r.reason || "-") +
    detailRow("Status", approved ? "Approved" : "Denied");

  const html = emailShell(
    approved ? "Your leave is approved" : "Your leave request was declined",
    `<p style="${EP}">Hi ${esc(r.name.split(" ")[0])},</p>` +
    `<p style="${EP}">${approved ? "Good news - your leave request has been approved." : "Your leave request was not approved this time. Please reach out to discuss."}</p>` +
    detailTable(rows),
    "Time Off"
  );

  await sendMail({
    to: r.to,
    subject: `${approved ? "✅" : "❌"} Leave ${approved ? "Approved" : "Denied"} - ${COMPANY}`,
    html,
  });
}

/** Approved-leave copy for HR and anyone holding "View all requests". */
async function notifyApprovedCopy(r: {
  to: string[];
  name: string; email: string; startDate: string; endDate: string; workingDays: number;
  paidDays: number; unpaidDays: number; reason: string;
}) {
  const rows =
    detailRow("Employee", r.name) +
    detailRow("Email", r.email) +
    detailRow("Dates", `${r.startDate}  →  ${r.endDate}`) +
    detailRow("Working days", String(r.workingDays)) +
    detailRow("Paid days", String(r.paidDays), "For this request") +
    detailRow("Unpaid days", String(r.unpaidDays), "For this request") +
    detailRow("Reason", r.reason || "-") +
    detailRow("Status", "Approved");

  await sendMail({
    to: r.to,
    subject: `[Leave] Approved - ${r.name} (${r.workingDays} day(s))`,
    html: emailShell(
      "Leave approved - for your records",
      `<p style="${EP}"><strong>${esc(r.name)}</strong>’s leave has been <strong>approved</strong>.</p>` +
      detailTable(rows),
      "Time Off"
    ),
  });
}

// ==========================================
// Reimbursements and payments: emails
// ==========================================

const CLAIM_KIND_NAME: Record<string, string> = { REIMBURSEMENT: "reimbursement", PAYMENT: "payment request" };
const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** To the admins: someone filed a claim and it needs a decision. */
export async function sendClaimFiledEmail(to: string[], c: {
  id: string; kind: string; personName: string; category: string; description: string; spend: number; claimable: number; expenseDate: string;
}) {
  if (to.length === 0) return;
  const url = `${BASE_URL}/reimbursements?tab=approvals&focus=${encodeURIComponent(c.id)}`;
  const what = CLAIM_KIND_NAME[c.kind] ?? "claim";
  const rows =
    detailRow("From", c.personName) +
    detailRow("Type", c.category) +
    detailRow("Expense date", c.expenseDate) +
    detailRow("Description", c.description) +
    detailRow("Bill amount", rupees(c.spend)) +
    detailRow("To pay", rupees(c.claimable), c.claimable < c.spend ? "After the policy rate and monthly limit" : undefined);
  const html = emailShell(
    `${c.personName} filed a ${what}`,
    `<p style="${EP}">It's waiting for an admin to approve or deny it. Once approved, it goes to Razorpay for payment.</p>` +
    detailTable(rows) +
    ctaButton(esc(url), "Review it in the portal"),
    "Reimbursements",
  );
  await sendMail({ to, subject: `New ${what} from ${c.personName}: ${rupees(c.claimable)}`, html });
}

/** To the claimant: their claim was approved or denied. */
export async function sendClaimDecidedEmail(to: string, c: {
  kind: string; approved: boolean; category: string; description: string; amount: number; note: string | null; deciderName: string;
}) {
  const url = `${BASE_URL}/reimbursements?tab=${c.kind === "PAYMENT" ? "payments" : "reimbursements"}`;
  const what = CLAIM_KIND_NAME[c.kind] ?? "claim";
  const rows =
    detailRow("Type", c.category) +
    detailRow("Description", c.description) +
    detailRow(c.approved ? "Approved amount" : "Amount", rupees(c.amount)) +
    detailRow("Decided by", c.deciderName) +
    (c.note ? detailRow(c.approved ? "Note" : "Reason", c.note) : "");
  const html = emailShell(
    c.approved ? `Your ${what} was approved` : `Your ${what} was not approved`,
    `<p style="${EP}">${c.approved
      ? "It's now with finance for payment. You'll see it marked Paid in the portal once the money is sent."
      : "If you think this is a mistake, reply to the admin who decided it or file it again with the right details."}</p>` +
    detailTable(rows) +
    ctaButton(esc(url), "Open my claims"),
    "Reimbursements",
  );
  await sendMail({ to, subject: c.approved ? `Approved: your ${what} of ${rupees(c.amount)}` : `Not approved: your ${what}`, html });
}

/** To the claimant: the money has gone out. */
export async function sendClaimPaidEmail(to: string, c: { kind: string; description: string; amount: number; utr: string | null }) {
  const what = CLAIM_KIND_NAME[c.kind] ?? "claim";
  const rows = detailRow("Description", c.description) + detailRow("Paid", rupees(c.amount)) + (c.utr ? detailRow("Bank reference (UTR)", c.utr) : "");
  const html = emailShell(
    `Your ${what} has been paid`,
    `<p style="${EP}">The money has been sent to the bank account on your profile. Banks can take a few hours to show it.</p>` + detailTable(rows),
    "Reimbursements",
  );
  await sendMail({ to, subject: `Paid: ${rupees(c.amount)} for your ${what}`, html });
}

import { PrismaClient } from "@prisma/client";
import { randomBytes, timingSafeEqual } from "crypto";
import nodemailer, { type Transporter } from "nodemailer";
import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";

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
  { key: "timeoff.request", label: "Request leave", category: "Time Off", description: "Submit leave requests, and see their own history and balance." },
  // Approving inherently means seeing everyone's pending requests, so there's no
  // separate "view all" - it was a toggle you could switch off without taking
  // anything away.
  { key: "timeoff.approve", label: "Approve / deny leave", category: "Time Off", description: "See every pending request and decide on it." },
  { key: "timeoff.view_records", label: "View leave records", category: "Time Off", description: "Open the Leave records tab - the history of decided leave for everyone." },

  // Kanban - boards are private by default: a personal board belongs to its
  // owner alone, and a shared board is visible only to the people added to it.
  // Nothing grants a view across other people's boards, so creating them is the
  // only thing left worth gating.
  // Was read-only; changed by product decision - someone trusted to see every
  // board is trusted to keep it moving too, the same as a shared board's
  // members. Deleting the board itself is still out of reach: only its owner
  // and the Super Admin can do that.
  { key: "kanban.view_team", label: "Team boards", category: "Team Boards", description: "Open anyone's Board and edit it: their weekly goals and their tasks." },

  // Weekly Goals - the page under Dashboard where goals are set for anyone.
  // Covers weekly goals only; other tasks on someone's board stay theirs.
  // Folded into "Team boards" now that a Board holds goals and tasks together.
  // Kept in the catalog (hidden) so existing grants aren't deleted by the seed.
  { key: "weeklygoals.manage", label: "Team Weekly Goals access", category: "Weekly Goals", description: "See everyone's weekly goals and set, edit or remove them. Without it, people see and update only their own.", hidden: true },

  // Dashboard - off for everyone; turned on per person for leads.
  // Comes with "Team boards" now; hidden but kept so existing grants stay.
  { key: "dashboard.alerts", label: "Team alerts", category: "Dashboard", description: "See the Alerts card on the Dashboard: overdue and due-today work across everyone's Boards, and who missed last week's goals." , hidden: true },

  // Tickets - everyone raises and sees their own; this one widens it to all.
  { key: "tickets.view_all", label: "See all tickets", category: "Tickets", description: "See every ticket anyone raises, and resolve or comment on them. Without it, people see only the tickets they raised. Everyone can raise tickets." },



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
  // Folded into "Employees" (users.manage); hidden but kept so grants stay.
  { key: "users.view", label: "View employees and external", category: "Administration", description: "Read the employee and external login lists. Can't add, edit or reset anyone.", hidden: true },
  { key: "users.manage", label: "Employees", category: "Administration", description: "See the employee and external login lists, add, edit and deactivate people, and set join date and leave entitlement." },
  { key: "access.manage", label: "Access provisioning", category: "Administration", description: "Set job roles and tool access, and onboard or offboard people's tools in one click." },
  { key: "permissions.manage", label: "Toggle permissions", category: "Administration", description: "Control what each person can do (this screen)." },

  // Integrations - the escalation ladder lists internal email addresses and
  // decides who hears about client messages, so it's gated like the rest of
  // Administration rather than left open to everyone with tickets.create.
  { key: "escalation.manage", label: "Slack escalation settings", category: "Integrations", description: "Set who each Slack channel's unanswered-message ladder emails, and when." },
] as const;

export type PermissionKey = (typeof PERMISSIONS)[number]["key"];

/** Toggles shown on the permissions screen (hidden ones stay in the catalog). */
// Administration goes last: it's the rarest to hand out.
export const VISIBLE_PERMISSIONS = PERMISSIONS
  .filter((p) => !("hidden" in p && p.hidden))
  .sort((a, b) => Number(a.category === "Administration") - Number(b.category === "Administration"));

/**
 * Access presets on the Administration page. Admin: every permission on the
 * permissions screen. Employee: Request leave only. Older hidden toggles that
 * a visible one took over go with it when someone is set to Employee.
 */
export type AccessLevel = "ADMIN" | "EMPLOYEE";
// Access provisioning can create and suspend company accounts, so it is
// granted on its own rather than bundled into "Admin access".
export const ADMIN_ACCESS_KEYS: string[] = VISIBLE_PERMISSIONS.filter((p) => p.key !== "access.manage").map((p) => p.key);
export const EMPLOYEE_ACCESS_KEYS: string[] = ["timeoff.request", "sheets.manage"];
export const FOLDED_PERMISSION_KEYS: string[] = ["weeklygoals.manage", "dashboard.alerts", "users.view"];
/** Admin when they hold every visible permission; anything less reads as Employee. */
export function accessOf(keys: string[]): AccessLevel {
  return ADMIN_ACCESS_KEYS.every((k) => keys.includes(k)) ? "ADMIN" : "EMPLOYEE";
}

/**
 * Who sees Administration: anyone with an Administration permission switched
 * on (Employees or Toggle permissions), which Admin access always includes.
 */
export function isAdminAccess(user: { role: string; permissions: string[] }): boolean {
  return user.role === "SUPER_ADMIN" || user.permissions.includes("users.manage") || user.permissions.includes("permissions.manage");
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
export const EMPLOYEE_DEFAULT_PERMISSIONS: PermissionKey[] = [
  "timeoff.request",
  "sheets.manage",
];

/**
 * Permissions that must ALWAYS belong to SUPER_ADMIN and can never be toggled
 * off (prevents locking yourself out of the permission screen).
 */
export const LOCKED_FOR_SUPER_ADMIN: PermissionKey[] = ["permissions.manage"];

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
  "knowledge", "escalation", "admin", "access", "change-password", "login", "reset-password", "invite", "join", "api",
  // New Attendance & Leave/WFH module (see src/lib/attendance-leave.ts).
  "attendance", "leaves",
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
 * Null for people without "View team boards" - they get a plain title.
 */
export async function boardSwitcherOptions(
  user: SessionUser
): Promise<{ id: string; label: string; href: string }[] | null> {
  const isSuper = user.role === "SUPER_ADMIN";
  // Either team permission opens other people's Boards (each its own half).
  if (!isSuper && !user.permissions.includes("kanban.view_team") && !user.permissions.includes("weeklygoals.manage")) return null;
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
      },
      select: { id: true, slug: true, owner: { select: { name: true, email: true } } },
    }),
  ]);

  return [
    ...(mine ? [{ id: mine.id, label: "Your board", href: personHref(mine) }] : []),
    ...shared.map((b) => ({ id: b.id, label: b.name, href: href(b) })),
    ...team
      .filter((b) => b.owner)
      .map((b) => ({ id: b.id, label: defaultBoardName(b.owner!), href: personHref(b) }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  ];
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
  return !!user?.permissions?.includes(key);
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
// An optional extra recipient for leave-request emails (with Approve/Deny
// buttons), on top of whoever holds `timeoff.approve` in-app. Left unset it is
// simply skipped - never hardcode a personal address here, since those buttons
// approve real leave without requiring a login.
const FOUNDER_EMAIL = process.env.FOUNDER_EMAIL || "";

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
    await t.sendMail({
      from: process.env.MAIL_FROM || `${COMPANY} <no-reply@aydus.co>`,
      ...opts,
      html: studioizeEmail(opts.html),
    });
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

/**
 * Wraps an email body in the Aydus shell.
 *
 * `module` labels which part of the portal the email came from (e.g. "Time Off").
 * Omit it for account-level mail like password resets - the portal spans several
 * modules, so branding everything as one of them would be wrong.
 */
export function emailShell(heading: string, body: string, module?: string): string {
  const sans = "'Helvetica Neue',Helvetica,Arial,sans-serif";
  const eyebrow = esc(COMPANY) + (module ? ` &nbsp;·&nbsp; ${esc(module)}` : "");
  // The portal's Studio look, in email-safe markup: grey ground, a white card
  // with a soft blue band on top, bold heading, pill buttons.
  return (
    '<div style="margin:0;padding:0;background:#F2F3F7;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F2F3F7;padding:32px 12px;"><tr><td align="center">' +
    `<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;"><tr><td style="padding:0 6px 14px;font-family:${sans};font-size:22px;font-weight:600;letter-spacing:-0.5px;color:#14161F;">aydus</td></tr></table>` +
    '<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#FFFFFF;border-radius:24px;overflow:hidden;">' +
    `<tr><td style="background:#E3E8FF;padding:26px 34px 24px;font-family:${sans};">` +
    `<div style="font-size:12px;letter-spacing:1.6px;text-transform:uppercase;color:#1B2F9E;font-weight:700;margin:0 0 10px;">${eyebrow}</div>` +
    `<h1 style="margin:0;font-family:${sans};font-weight:800;font-size:26px;line-height:1.2;letter-spacing:-0.5px;color:#14161F;">${esc(heading)}</h1></td></tr>` +
    `<tr><td style="padding:26px 34px 32px;font-family:${sans};">${body}</td></tr>` +
    "</table>" +
    `<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;"><tr><td style="padding:16px 6px 0;font-family:${sans};color:#8A90A2;font-size:12px;">Sent automatically by Team ${esc(COMPANY)}.</td></tr></table>` +
    "</td></tr></table></div>"
  );
}

/**
 * Bodies were written for the old cream-and-serif look; this maps their
 * inline colours and serif text onto the Studio palette so every email
 * matches without rewriting each one.
 */
function studioizeEmail(html: string): string {
  const map: [RegExp, string][] = [
    [/font-family:\s*Georgia,\s*(?:"Times New Roman",\s*)?serif/g, "font-family:'Helvetica Neue',Helvetica,Arial,sans-serif"],
    [/#6b675d/gi, "#555B6E"],
    [/#17150f/gi, "#14161F"],
    [/#faf8f3/gi, "#FFFFFF"],
    [/#b0aa9c/gi, "#8A90A2"],
    [/#98917f/gi, "#767C90"],
    [/#8a8578/gi, "#767C90"],
    [/#e8e3d8/gi, "#E8EAF0"],
    [/#e2ddd1/gi, "#E8EAF0"],
    [/#4b3fd6/gi, "#2847E0"],
    [/#f6ece0/gi, "#FFE6DA"],
    [/#e6cba6/gi, "#FFD2BA"],
    [/#8a4b12/gi, "#8A3A0E"],
    [/#f4f1ea/gi, "#F2F3F7"],
  ];
  return map.reduce((h, [re, to]) => h.replace(re, to), html);
}

export function detailTable(rows: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border-top:1px solid #e2ddd1;">${rows}</table>`;
}

/** `note` renders as a small sub-heading beneath the label, e.g. "For this request". */
export function detailRow(label: string, value: string, note?: string): string {
  const sub = note
    ? `<div style="margin-top:3px;font-size:10.5px;letter-spacing:0;text-transform:none;color:#b0aa9c;">${esc(note)}</div>`
    : "";
  return (
    "<tr>" +
    `<td style="padding:12px 0;border-bottom:1px solid #e8e3d8;font-family:Helvetica,Arial,sans-serif;font-size:11px;letter-spacing:1.4px;text-transform:uppercase;color:#98917f;width:150px;vertical-align:top;">${esc(label)}${sub}</td>` +
    `<td style="padding:12px 0;border-bottom:1px solid #e8e3d8;font-family:Georgia,serif;font-size:16px;color:#17150f;">${esc(value)}</td></tr>`
  );
}

export function warnBanner(text: string): string {
  return `<div style="background:#f6ece0;border:1px solid #e6cba6;border-radius:10px;padding:12px 15px;margin:0 0 22px;font-family:Helvetica,Arial,sans-serif;font-size:13px;color:#8a4b12;">⚠ &nbsp;${esc(text)}</div>`;
}

export function emailButton(url: string, label: string, bg: string, fg: string, bordered = false): string {
  const border = bordered ? "border:1.5px solid #D9DCE5;" : `border:1.5px solid ${bg};`;
  return `<a href="${url}" style="display:inline-block;padding:13px 32px;background:${bg};color:${fg};text-decoration:none;font-family:Helvetica,Arial,sans-serif;font-size:14px;font-weight:600;letter-spacing:.3px;border-radius:999px;${border}">${esc(label)}</a>`;
}

export function twoButtons(approveUrl: string, denyUrl: string): string {
  return (
    '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:28px 0 6px;"><tr>' +
    `<td style="padding-right:12px;">${emailButton(approveUrl, "Approve", "#2847E0", "#FFFFFF")}</td>` +
    `<td>${emailButton(denyUrl, "Deny", "#faf8f3", "#17150f", true)}</td>` +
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
    detailRow("Work email", p.workEmail, "Created when you onboard them in Tool access");
  const html = emailShell(
    `${p.name} filled in their joining form`,
    `<p style="margin:0 0 22px;color:#6b675d;font-family:Georgia,serif;font-size:16px;">${esc(p.name)} has submitted their details, KYC documents and bank details. Check them in the portal, then onboard them from Tool access.</p>` +
    detailTable(rows) +
    `<p style="margin:24px 0 8px;"><a href="${esc(url)}" style="display:inline-block;padding:13px 28px;background:#17150f;color:#faf8f3;text-decoration:none;font-family:Helvetica,Arial,sans-serif;font-size:14px;font-weight:600;border-radius:999px;">Open ${esc(p.name.split(" ")[0] || p.name)}'s profile</a></p>` +
    `<p style="margin:18px 0 0;font-family:Helvetica,Arial,sans-serif;font-size:12px;color:#b0aa9c;">KYC numbers and documents aren't included in this email. Only admins can see them in the portal.</p>`,
    "People",
  );
  await sendMail({ to: HR_INTAKE_EMAIL, replyTo: p.personalEmail, subject: `New joiner: ${p.name} filled in their joining form`, html });
}

/** Invite to join the portal, with a one-time, expiring link. */
export async function sendInviteEmail(to: string, inviteUrl: string, invitedBy: string, days: number) {
  const html = emailShell(
    `You're invited to Team ${COMPANY}`,
    `<p style="margin:0 0 20px;color:#6b675d;font-family:Georgia,serif;font-size:16px;">Hi,</p>` +
    `<p style="margin:0 0 22px;color:#6b675d;font-family:Georgia,serif;font-size:16px;">${esc(invitedBy)} has invited you to Team ${COMPANY}. Click below to fill in your details and choose a password. The link works once and expires in ${days} days.</p>` +
    `<p style="margin:0 0 8px;"><a href="${inviteUrl}" style="display:inline-block;padding:13px 28px;background:#17150f;color:#faf8f3;text-decoration:none;font-family:Helvetica,Arial,sans-serif;font-size:14px;font-weight:600;border-radius:999px;">Set up my account</a></p>` +
    `<p style="margin:18px 0 0;font-family:Helvetica,Arial,sans-serif;font-size:12px;color:#b0aa9c;">If you weren't expecting this, you can ignore it.</p>`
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
    `<p style="margin:0 0 20px;color:#6b675d;font-family:Georgia,serif;font-size:16px;">Hi ${esc(name.split(" ")[0] || name)},</p>` +
    `<p style="margin:0 0 22px;color:#6b675d;font-family:Georgia,serif;font-size:16px;">Your ${COMPANY} Google Workspace account has been created. Use these to sign in for the first time - you'll be asked to choose your own password straight away.</p>` +
    detailTable(rows) +
    `<p style="margin:22px 0 0;font-family:Helvetica,Arial,sans-serif;font-size:12px;color:#b0aa9c;">Keep this email private. If you weren't expecting it, let us know.</p>`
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
    `<p style="margin:0 0 20px;color:#6b675d;font-family:Georgia,serif;font-size:16px;">Hi ${esc(name.split(" ")[0] || name)},</p>` +
    `<p style="margin:0 0 22px;color:#6b675d;font-family:Georgia,serif;font-size:16px;">You now have ${esc(toolName)} access. Sign in with your ${COMPANY} Google account - no separate password needed.</p>` +
    `<p style="margin:0 0 8px;"><a href="${esc(signInUrl)}" style="display:inline-block;padding:13px 28px;background:#17150f;color:#faf8f3;text-decoration:none;font-family:Helvetica,Arial,sans-serif;font-size:14px;font-weight:600;border-radius:999px;">Open ${esc(toolName)}</a></p>`
  );
  await sendMail({ to, subject: `${toolName} access is ready`, html });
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
    `<p style="margin:0 0 20px;color:#6b675d;font-family:Georgia,serif;font-size:16px;">Hi ${esc(name.split(" ")[0] || name)},</p>` +
    `<p style="margin:0 0 22px;color:#6b675d;font-family:Georgia,serif;font-size:16px;">You've been granted ${esc(toolName)} access through our shared password vault (Bitwarden). Bitwarden is sending you an organization invite by email - but to your work inbox, not this one.</p>` +
    detailTable(rows) +
    `<p style="margin:22px 0 0;color:#6b675d;font-family:Georgia,serif;font-size:16px;">Open that invite, set a master password to create your Bitwarden account, and you'll see the ${esc(toolName)} login once it's confirmed on our end.</p>`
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
  const P = (html: string, last = false) => `<p style="margin:0 0 ${last ? 0 : 16}px;color:#6b675d;font-family:Georgia,serif;font-size:16px;line-height:1.5;">${html}</p>`;
  const H = (t: string) => `<p style="margin:26px 0 10px;font-family:Helvetica,Arial,sans-serif;font-size:12px;letter-spacing:.12em;text-transform:uppercase;font-weight:700;color:#17150f;">${esc(t)}</p>`;
  const LI = (html: string) => `<li style="margin:0 0 10px;">${html}</li>`;
  const UL = (items: string[]) => `<ul style="margin:0;padding-left:20px;font-family:Georgia,serif;font-size:16px;line-height:1.5;color:#17150f;">${items.join("")}</ul>`;
  const OL = (items: string[]) => `<ol style="margin:0;padding-left:20px;font-family:Georgia,serif;font-size:16px;line-height:1.5;color:#17150f;">${items.join("")}</ol>`;
  const link = (url: string) => `<a href="${esc(url)}" style="color:#5b45c8;">${esc(url.replace(/^https?:\/\//, "").replace(/\/$/, ""))}</a>`;
  const b = (t: string) => `<b>${esc(t)}</b>`;
  const acct = workEmail ? b(workEmail) : "your work email";

  const of = (k: ToolHowTo["kind"]) => tools.filter((t) => t.kind === k);
  let body =
    P(`Hi ${esc(name.split(" ")[0] || name)},`) +
    P(`Welcome to ${COMPANY}! Here are the tools you now have, and what to do to get into each one.`) +
    UL(tools.map((t) => LI(b(t.name))));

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
      UL(sso.map((t) => LI(`${b(t.name)}: ${t.url ? `go to ${link(t.url)} and ` : ""}choose <b>Continue with Google</b> (or <b>Continue with SSO</b>), using ${acct}.`)));
  }
  const inv = of("invite");
  if (inv.length) {
    body += H("Invites from the tool itself") +
      UL(inv.map((t) => LI(`${b(t.name)}: you'll get an invite email from ${esc(t.name)} at ${b(inviteInbox)}. Accept it to get in.`)));
  }
  const man = of("manual");
  if (man.length) {
    body += H("Being set up by the team") +
      UL(man.map((t) => LI(`${b(t.name)}: we're adding you by hand. An invite will reach ${b(inviteInbox)} shortly.`)));
  }
  body += `<p style="margin:26px 0 0;color:#6b675d;font-family:Georgia,serif;font-size:16px;line-height:1.5;">Stuck on any of these? Just reply to this email.</p>`;

  const html = emailShell(`Your ${COMPANY} tools`, body);
  await sendMail({ to, replyTo: HR_INTAKE_EMAIL, subject: `Your ${COMPANY} tools: how to get in`, html });
}

export async function sendWelcomeToolsEmail(to: string, name: string, toolNames: string[]) {
  const list = toolNames.map((t) => `<li style="margin:0 0 6px;">${esc(t)}</li>`).join("");
  const html = emailShell(
    `Welcome to ${COMPANY}`,
    `<p style="margin:0 0 20px;color:#6b675d;font-family:Georgia,serif;font-size:16px;">Hi ${esc(name.split(" ")[0] || name)},</p>` +
    `<p style="margin:0 0 18px;color:#6b675d;font-family:Georgia,serif;font-size:16px;">Welcome aboard! You've just been granted access to:</p>` +
    `<ul style="margin:0 0 22px;padding-left:20px;font-family:Georgia,serif;font-size:16px;color:#17150f;">${list}</ul>` +
    `<p style="margin:0;color:#6b675d;font-family:Georgia,serif;font-size:16px;">Any shared-login tools in that list invite you by email separately - keep an eye on this inbox for those.</p>`
  );
  await sendMail({ to, subject: `Welcome to ${COMPANY} - your tool access`, html });
}

/** Password-reset email with a one-time, expiring link. */
export async function sendPasswordResetEmail(to: string, name: string, resetUrl: string) {
  const html = emailShell(
    "Reset your password",
    `<p style="margin:0 0 20px;color:#6b675d;font-family:Georgia,serif;font-size:16px;">Hi ${esc(name.split(" ")[0])},</p>` +
    `<p style="margin:0 0 22px;color:#6b675d;font-family:Georgia,serif;font-size:16px;">We received a request to reset your ${COMPANY} portal password. Click below to choose a new one. This link expires in 1 hour and can be used once.</p>` +
    `<p style="margin:0 0 8px;"><a href="${resetUrl}" style="display:inline-block;padding:13px 28px;background:#17150f;color:#faf8f3;text-decoration:none;font-family:Helvetica,Arial,sans-serif;font-size:14px;font-weight:600;border-radius:999px;">Reset password</a></p>` +
    `<p style="margin:18px 0 0;font-family:Helvetica,Arial,sans-serif;font-size:12px;color:#b0aa9c;">If you didn’t request this, ignore this email - your password won’t change.</p>`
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
  return `<p style="margin:0 0 20px;color:#6b675d;font-family:Georgia,serif;font-size:16px;">Hi ${esc(first)},</p>`;
}

function ctaButton(href: string, label: string): string {
  return `<p style="margin:22px 0 0;"><a href="${href}" style="display:inline-block;padding:13px 28px;background:#2847E0;color:#FFFFFF;text-decoration:none;font-family:Helvetica,Arial,sans-serif;font-size:14px;font-weight:600;border-radius:999px;">${label}</a></p>`;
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
    `<p style="margin:0 0 22px;color:#6b675d;font-family:Georgia,serif;font-size:16px;">${esc(opts.name)} has asked for ${esc(opts.type)}. You can decide right here.</p>` +
    detailTable(rows) +
    twoButtons(link("approve"), link("deny")) +
    `<p style="margin:16px 0 0;font-family:Helvetica,Arial,sans-serif;font-size:12px;color:#b0aa9c;">Or review it in the portal: <a href="${BASE_URL}/attendance" style="color:#2847E0;">Attendance</a>.</p>`,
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
    `<p style="margin:0 0 22px;color:#6b675d;font-family:Georgia,serif;font-size:16px;">Your ${esc(opts.type)} request was ${verdict}.</p>` +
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
    `<p style="margin:0 0 22px;color:#6b675d;font-family:Georgia,serif;font-size:16px;">It's on your personal Kanban board.</p>` +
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
    `<p style="margin:0 0 22px;color:#6b675d;font-family:Georgia,serif;font-size:16px;">${esc(opts.addedBy)} added ${n === 1 ? "this goal" : "these goals"} to your Kanban board.</p>` +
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
    `<p style="margin:0 0 22px;color:#6b675d;font-family:Georgia,serif;font-size:16px;">You're named as its owner.</p>` +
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
    `<p style="margin:0 0 22px;color:#6b675d;font-family:Georgia,serif;font-size:16px;">The below ticket has been opened.</p>` +
    detailTable(rows) +
    ctaButton(`${BASE_URL}/tickets`, "Open tickets"),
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
    detailRow("Raised by", opts.raisedBy) +
    detailRow("Assigned to", opts.assignees || "Nobody") +
    detailRow("Resolution", opts.resolution) +
    detailRow("Closed by", opts.actorName);

  const html = emailShell(
    `${opts.actorName} closed a ticket`,
    greetingFor(opts.recipientName, opts.to) +
    `<p style="margin:0 0 22px;color:#6b675d;font-family:Georgia,serif;font-size:16px;">The below ticket has been closed.</p>` +
    detailTable(rows) +
    ctaButton(`${BASE_URL}/tickets`, "Open tickets"),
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
    `<p style="margin:0 0 22px;color:#6b675d;font-family:Georgia,serif;font-size:16px;">The below ticket has been reopened.</p>` +
    detailTable(rows) +
    ctaButton(`${BASE_URL}/tickets`, "Open tickets"),
    "Tickets"
  );
  await sendMail({ to: opts.to, subject: `${opts.actorName} reopened a ticket - ${opts.title}`, html });
}

async function notifyApprovers(r: {
  reqId: string; token: string; name: string; email: string;
  startDate: string; endDate: string; workingDays: number;
  paidDays: number; unpaidDays: number; reason: string;
}) {
  // Everyone who can approve - via role or a per-user toggle - plus the optional
  // FOUNDER_EMAIL extra recipient.
  const approvers = await usersWithPermission("timeoff.approve");
  const recipients = recipientList([FOUNDER_EMAIL, ...approvers.map((a) => a.email)]);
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
    `<p style="margin:0 0 20px;color:#6b675d;font-family:Georgia,serif;font-size:16px;">${esc(r.name)} has requested <strong>${r.workingDays} working day(s)</strong> of leave.</p>` +
    detailTable(rows) +
    twoButtons(approveUrl, denyUrl) +
    `<p style="margin:16px 0 0;font-family:Helvetica,Arial,sans-serif;font-size:12px;color:#b0aa9c;">Or review it in the portal: <a href="${BASE_URL}/timeoff" style="color:#4b3fd6;">Time Off</a>.</p>`,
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
    `<p style="margin:0 0 20px;color:#6b675d;font-family:Georgia,serif;font-size:16px;">Hi ${esc(r.name.split(" ")[0])},</p>` +
    `<p style="margin:0 0 22px;color:#6b675d;font-family:Georgia,serif;font-size:16px;">We’ve received your leave request. It’s now awaiting approval - you’ll get another email once it’s decided.</p>` +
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
    `<p style="margin:0 0 20px;color:#6b675d;font-family:Georgia,serif;font-size:16px;">Hi ${esc(r.name.split(" ")[0])},</p>` +
    `<p style="margin:0 0 22px;color:#6b675d;font-family:Georgia,serif;font-size:16px;">${approved ? "Good news - your leave request has been approved." : "Your leave request was not approved this time. Please reach out to discuss."}</p>` +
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
      `<p style="margin:0 0 20px;color:#6b675d;font-family:Georgia,serif;font-size:16px;"><strong>${esc(r.name)}</strong>’s leave has been <strong>approved</strong>.</p>` +
      detailTable(rows),
      "Time Off"
    ),
  });
}

"use server";

// Server actions for the Access module. Same conventions as src/app/actions.ts:
// sign-in and permission check first, zod for input, audit every change,
// return { ok, message? } rather than throwing.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireUser, audit, parseISODate, toSlug, type SessionUser } from "@/lib/core";
import { canManageAccess } from "@/lib/access/guard";
import { startRun, advanceRun, previewRun, resolveManualStep, retryStep, cancelRun, revealSecret } from "@/lib/access/engine";
import { getRunSnapshot, type RunSnapshot } from "@/lib/access/queries";
import { approveRun, rejectRun } from "@/lib/access/approvals";
import { syncGroupMembers } from "@/lib/access/sync";
import { CONNECTOR_KEYS, TIERS, isJsonObject, secretLookingKey, levelList, type PreviewStep, type RunKind } from "@/lib/access/types";
import { designationKey, ensureJobRole } from "@/lib/access/designation";

type Result = { ok: boolean; message?: string };
const DENIED = { ok: false, message: "You can't manage access." };

async function manager(): Promise<SessionUser | null> {
  const actor = await requireUser();
  return canManageAccess(actor) ? actor : null;
}
/** Tool access screens live under Administration now. */
const revalidateAccess = () => revalidatePath("/admin", "layout");
const done = () => {
  revalidateAccess();
  return { ok: true } as Result;
};
const jsonField = (label: string) =>
  z.string().trim().default("{}")
    .refine(isJsonObject, `${label} must be a JSON object, like {}.`)
    .refine((v) => !secretLookingKey(v), `${label} can't hold secrets. Put them in an env var and name it (e.g. "tokenEnv").`);

// ─── People ──────────────────────────────────────────────────────────

export async function setJobRoleAction(userId: string, jobRoleId: string | null): Promise<Result> {
  const actor = await manager();
  if (!actor) return DENIED;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, role: { select: { name: true } } } });
  if (!user || user.role.name === "SUPER_ADMIN") return { ok: false, message: "Person not found." };
  if (jobRoleId && !(await prisma.jobRole.findUnique({ where: { id: jobRoleId }, select: { id: true } }))) {
    return { ok: false, message: "Pick a valid job role." };
  }
  await prisma.user.update({ where: { id: userId }, data: { jobRoleId } });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "access.job_role_set", target: user.email, meta: { jobRoleId } });
  return done();
}

export async function setCheckAction(userId: string, check: "background" | "agreement", isDone: boolean): Promise<Result> {
  const actor = await manager();
  if (!actor) return DENIED;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, role: { select: { name: true } } } });
  if (!user || user.role.name === "SUPER_ADMIN") return { ok: false, message: "Person not found." };
  const at = isDone ? new Date() : null;
  await prisma.user.update({ where: { id: userId }, data: check === "background" ? { backgroundCheckAt: at } : { agreementSignedAt: at } });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "access.check_set", target: user.email, meta: { check, done: isDone } });
  return done();
}

// ─── Runs ────────────────────────────────────────────────────────────

export async function previewRunAction(userId: string, kind: RunKind): Promise<Result & { steps?: PreviewStep[]; blockers?: string[] }> {
  const actor = await manager();
  if (!actor) return DENIED;
  const { steps, blockers, appNames } = await previewRun(userId, kind);
  return {
    ok: true,
    blockers,
    steps: steps.map((s) => ({
      appId: s.appId, appName: appNames.get(s.appId) ?? "Unknown app", action: s.action, phase: s.phase,
      level: s.level, reason: s.reason, taskTitle: s.taskTitle, required: s.required,
    })),
  };
}

const startSchema = z.object({
  userId: z.string().min(1),
  kind: z.enum(["ONBOARD", "OFFBOARD"]),
  dryRun: z.boolean().default(false),
  appIds: z.array(z.string()).max(200).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  confirmName: z.string().max(200).optional(),
  levels: z.record(z.string().max(100), z.string().max(40)).optional(),
});

export async function startRunAction(input: z.input<typeof startSchema>): Promise<Result & { runId?: string; awaitingApproval?: boolean }> {
  const actor = await manager();
  if (!actor) return DENIED;
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  if (d.kind === "OFFBOARD" && !d.dryRun) {
    const person = await prisma.user.findUnique({ where: { id: d.userId }, select: { name: true, email: true } });
    const expected = (person?.name?.trim() || person?.email || "").toLowerCase();
    if (!person || (d.confirmName ?? "").trim().toLowerCase() !== expected) {
      return { ok: false, message: "Type their full name exactly to confirm the offboarding." };
    }
  }
  const res = await startRun({
    userId: d.userId, kind: d.kind, dryRun: d.dryRun, appIds: d.appIds,
    endDate: d.endDate ? parseISODate(d.endDate) : null, actor, levels: d.levels,
  });
  if (!res.ok) return { ok: false, message: res.message };
  let awaitingApproval = res.awaitingApproval;
  // No approval step (client, 2026-12-18): only admins can start a run, and an
  // admin pressing Onboard is the go-ahead, so it starts straight away.
  if (awaitingApproval) awaitingApproval = !(await approveRun(res.runId, actor, { auto: true })).ok;
  revalidateAccess();
  return { ok: true, runId: res.runId, awaitingApproval };
}

/**
 * Take one tool away from one person, at any time, without offboarding them:
 * they stay active in the portal and keep every other tool. Runs as a small
 * offboarding run for that tool (so it's logged, retried and shown like any
 * other run); a Bitwarden tool also brings the change-passwords reminder.
 */
export async function revokeToolAction(userId: string, appId: string): Promise<Result & { runId?: string }> {
  const actor = await manager();
  if (!actor) return DENIED;
  if (typeof userId !== "string" || typeof appId !== "string" || !userId || !appId) return { ok: false, message: "Pick a tool." };
  const app = await prisma.accessApp.findUnique({ where: { id: appId }, select: { name: true } });
  if (!app) return { ok: false, message: "That tool no longer exists." };
  const res = await startRun({ userId, kind: "OFFBOARD", dryRun: false, appIds: [appId], endDate: null, actor, keepActive: true });
  if (!res.ok) return { ok: false, message: res.message === "Nothing to revoke." ? `They don't have ${app.name} right now.` : res.message };
  revalidateAccess();
  return { ok: true, runId: res.runId, message: `Removing ${app.name}. Progress shows under Last run.` };
}

// ─── Approvals ───────────────────────────────────────────────────────
// Open to the new hire's managers as well as access admins; approveRun and
// rejectRun check that this person may decide this particular request.

export async function approveRunAction(runId: string): Promise<Result> {
  const actor = await requireUser();
  const res = await approveRun(runId, actor);
  revalidateAccess();
  return res;
}

export async function rejectRunAction(runId: string, note: string): Promise<Result> {
  const actor = await requireUser();
  const res = await rejectRun(runId, actor, String(note ?? "").slice(0, 500));
  revalidateAccess();
  return res;
}

export async function advanceRunAction(runId: string): Promise<Result & { run?: RunSnapshot }> {
  const actor = await manager();
  if (!actor) return DENIED;
  const res = await advanceRun(runId, actor);
  if (!res.ok) return { ok: false, message: res.message };
  const run = await getRunSnapshot(runId);
  return run ? { ok: true, run } : { ok: false, message: "Run not found." };
}

export async function resolveStepAction(stepId: string, outcome: "DONE" | "WAIVED"): Promise<Result & { run?: RunSnapshot }> {
  const actor = await manager();
  if (!actor) return DENIED;
  if (outcome !== "DONE" && outcome !== "WAIVED") return { ok: false, message: "Invalid outcome." };
  const res = await resolveManualStep(stepId, outcome, actor);
  if (!res.ok || !res.runId) return { ok: false, message: res.message };
  revalidateAccess();
  return { ok: true, run: (await getRunSnapshot(res.runId)) ?? undefined };
}

export async function retryStepAction(stepId: string): Promise<Result & { run?: RunSnapshot }> {
  const actor = await manager();
  if (!actor) return DENIED;
  const res = await retryStep(stepId, actor);
  if (!res.ok || !res.runId) return { ok: false, message: res.message };
  return { ok: true, run: (await getRunSnapshot(res.runId)) ?? undefined };
}

export async function cancelRunAction(runId: string): Promise<Result & { run?: RunSnapshot }> {
  const actor = await manager();
  if (!actor) return DENIED;
  const res = await cancelRun(runId, actor);
  if (!res.ok) return res;
  revalidateAccess();
  return { ok: true, run: (await getRunSnapshot(runId)) ?? undefined };
}

export async function revealSecretAction(stepId: string): Promise<Result & { secret?: string }> {
  const actor = await manager();
  if (!actor) return DENIED;
  return revealSecret(stepId, actor);
}

// ─── App catalog ─────────────────────────────────────────────────────

const appSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1, "Name the app.").max(80),
  key: z.string().trim().max(40).optional(),
  category: z.string().trim().min(1).max(40).default("General"),
  tier: z.enum(TIERS),
  connector: z.enum(CONNECTOR_KEYS),
  config: jsonField("Config"),
  levels: z.string().trim().default("member"),
  ownerEmail: z.string().trim().max(200).optional(),
  identity: z.boolean().default(false),
  enabled: z.boolean().default(true),
  notes: z.string().max(2000).optional(),
  sortOrder: z.coerce.number().int().min(0).max(999).default(100),
});

export async function saveAppAction(input: z.input<typeof appSchema>): Promise<Result & { id?: string }> {
  const actor = await manager();
  if (!actor) return DENIED;
  const parsed = appSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  const levels = levelList(d.levels);
  if (levels.length === 0) return { ok: false, message: "Give at least one access level, like member." };
  const ownerEmail = d.ownerEmail ? d.ownerEmail.toLowerCase() : null;
  if (ownerEmail && !z.string().email().safeParse(ownerEmail).success) return { ok: false, message: "Owner must be an email address." };
  const key = toSlug(d.key || d.name);
  if (!key) return { ok: false, message: "Give the app a key." };
  const clash = await prisma.accessApp.findUnique({ where: { key }, select: { id: true } });
  if (clash && clash.id !== d.id) return { ok: false, message: "Another app already uses that key." };
  const data = {
    key, name: d.name, category: d.category, tier: d.tier, connector: d.connector, config: d.config,
    levels: levels.join(","), ownerEmail, identity: d.identity, enabled: d.enabled, notes: d.notes?.trim() || null, sortOrder: d.sortOrder,
  };
  const saved = await prisma.$transaction(async (tx) => {
    const row = d.id ? await tx.accessApp.update({ where: { id: d.id }, data }) : await tx.accessApp.create({ data });
    if (d.identity) await tx.accessApp.updateMany({ where: { id: { not: row.id }, identity: true }, data: { identity: false } });
    return row;
  });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: d.id ? "access.app_update" : "access.app_create", target: key, meta: { connector: d.connector, tier: d.tier, enabled: d.enabled } });
  revalidateAccess();
  return { ok: true, id: saved.id };
}

export async function deleteAppAction(id: string): Promise<Result> {
  const actor = await manager();
  if (!actor) return DENIED;
  const app = await prisma.accessApp.findUnique({ where: { id }, include: { _count: { select: { grants: true, steps: true } } } });
  if (!app) return { ok: false, message: "App not found." };
  if (app._count.grants > 0 || app._count.steps > 0) {
    await prisma.accessApp.update({ where: { id }, data: { enabled: false } });
    await audit({ actorId: actor.id, actorEmail: actor.email, action: "access.app_disable", target: app.key });
    revalidateAccess();
    return { ok: true, message: "It has history, so it was switched off instead of deleted." };
  }
  // A login the portal saved into Bitwarden goes with the app (to Bitwarden's trash).
  let cfg: { itemId?: unknown; collections?: unknown } = {};
  try { cfg = JSON.parse(app.config || "{}"); } catch { /* none */ }
  const firstCol = Array.isArray(cfg.collections) ? cfg.collections[0] : undefined;
  const colId = typeof firstCol === "string" ? firstCol : String((firstCol as { id?: unknown } | undefined)?.id ?? "");
  if (app.connector === "bitwarden" && typeof cfg.itemId === "string" && cfg.itemId && colId) {
    const { deleteSharedLogin } = await import("@/lib/access/bitwarden-vault");
    const res = await deleteSharedLogin(cfg.itemId, colId);
    if (!res.ok) return { ok: false, message: `Couldn't remove its login from Bitwarden, so the app wasn't deleted. ${res.message}` };
  }
  await prisma.accessApp.delete({ where: { id } });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "access.app_delete", target: app.key, meta: { bitwarden: typeof cfg.itemId === "string" } });
  revalidateAccess();
  return { ok: true, message: `Deleted ${app.name}.` };
}

/** Record who is already in a Google-group tool (e.g. Claude), so offboarding removes them later. */
export async function syncGroupMembersAction(appId: string): Promise<Result> {
  const actor = await manager();
  if (!actor) return DENIED;
  const res = await syncGroupMembers(String(appId ?? ""));
  if (!res.ok) return res;
  const app = await prisma.accessApp.findUnique({ where: { id: appId }, select: { key: true, name: true } });
  await audit({
    actorId: actor.id, actorEmail: actor.email, action: "access.app_sync", target: app?.key ?? appId,
    meta: { recorded: res.recorded, alreadyTracked: res.alreadyTracked, notInPortal: res.notInPortal },
  });
  revalidateAccess();
  const parts = [
    res.recorded.length ? `Recorded ${res.recorded.length} ${res.recorded.length === 1 ? "person" : "people"} as already having ${app?.name ?? "it"}.` : `Nobody new to record for ${app?.name ?? "it"}.`,
    res.alreadyTracked ? `${res.alreadyTracked} already tracked.` : "",
    res.notInPortal.length ? `Not in the portal: ${res.notInPortal.join(", ")}.` : "",
  ];
  return { ok: true, message: parts.filter(Boolean).join(" ") };
}

// ─── Job roles and the matrix ────────────────────────────────────────

const roleSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1, "Name the job role.").max(60),
  description: z.string().trim().max(300).optional(),
  isDefault: z.boolean().default(false),
  sortOrder: z.coerce.number().int().min(0).max(999).default(100),
});

export async function saveJobRoleAction(input: z.input<typeof roleSchema>): Promise<Result & { id?: string }> {
  const actor = await manager();
  if (!actor) return DENIED;
  const parsed = roleSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  let key = toSlug(d.name) || "role";
  if (!d.id) {
    for (let i = 2; await prisma.jobRole.findUnique({ where: { key }, select: { id: true } }); i++) key = `${toSlug(d.name) || "role"}-${i}`;
  }
  const saved = await prisma.$transaction(async (tx) => {
    const row = d.id
      ? await tx.jobRole.update({ where: { id: d.id }, data: { name: d.name, description: d.description || null, isDefault: d.isDefault, sortOrder: d.sortOrder } })
      : await tx.jobRole.create({ data: { key, name: d.name, description: d.description || null, isDefault: d.isDefault, sortOrder: d.sortOrder } });
    if (d.isDefault) await tx.jobRole.updateMany({ where: { id: { not: row.id }, isDefault: true }, data: { isDefault: false } });
    return row;
  });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: d.id ? "access.role_update" : "access.role_create", target: saved.key });
  revalidateAccess();
  return { ok: true, id: saved.id };
}

export async function deleteJobRoleAction(id: string): Promise<Result> {
  const actor = await manager();
  if (!actor) return DENIED;
  const role = await prisma.jobRole.findUnique({ where: { id }, include: { _count: { select: { users: true } } } });
  if (!role) return { ok: false, message: "Job role not found." };
  if (role._count.users > 0) return { ok: false, message: `${role._count.users} people have this job role. Move them to another one first.` };
  await prisma.jobRole.delete({ where: { id } });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "access.role_delete", target: role.key });
  return done();
}

/** One matrix cell: level null removes the app from the role. params null keeps what's there. */
export async function setRoleAppAction(jobRoleId: string, appId: string, level: string | null, params: string | null): Promise<Result> {
  const actor = await manager();
  if (!actor) return DENIED;
  const [role, app] = await Promise.all([
    prisma.jobRole.findUnique({ where: { id: jobRoleId }, select: { key: true } }),
    prisma.accessApp.findUnique({ where: { id: appId }, select: { key: true, levels: true } }),
  ]);
  if (!role || !app) return { ok: false, message: "Job role or app not found." };
  if (level === null) {
    await prisma.jobRoleApp.deleteMany({ where: { jobRoleId, appId } });
  } else {
    if (!levelList(app.levels).includes(level)) return { ok: false, message: `${app.key} offers: ${app.levels}.` };
    if (params !== null) {
      const check = jsonField("Parameters").safeParse(params);
      if (!check.success) return { ok: false, message: check.error.issues[0]?.message ?? "Invalid parameters." };
    }
    await prisma.jobRoleApp.upsert({
      where: { jobRoleId_appId: { jobRoleId, appId } },
      create: { jobRoleId, appId, level, params: params ?? "{}" },
      update: { level, ...(params !== null ? { params } : {}) },
    });
  }
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "access.matrix_set", target: `${role.key}:${app.key}`, meta: { level, paramsChanged: params !== null } });
  return done();
}

// ─── Apps and roles (roles are Designations) ─────────────────────────

/**
 * Save the Apps and roles table: for each designation, exactly these apps at
 * these levels. A designation with no job role yet gets one, named like it.
 * Changing this never touches anyone's current access: it decides what
 * Onboard gives people with that designation from now on.
 */
export async function saveRoleAppsAction(rows: { designation: string; apps: { appId: string; level: string }[] }[]): Promise<Result> {
  const actor = await manager();
  if (!actor) return DENIED;
  if (!Array.isArray(rows) || rows.length === 0) return { ok: true };
  const apps = await prisma.accessApp.findMany({ select: { id: true, levels: true } });
  const levelsOf = new Map(apps.map((a) => [a.id, levelList(a.levels)]));
  const roles = await prisma.jobRole.findMany({ select: { id: true, name: true, key: true } });
  for (const row of rows.slice(0, 200)) {
    const name = (row.designation ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
    if (!name) continue;
    for (const a of row.apps) {
      const lv = levelsOf.get(a.appId);
      if (!lv) return { ok: false, message: "One of those apps no longer exists. Reload the page." };
      if (!lv.includes(a.level)) return { ok: false, message: `"${a.level}" isn't a level that app offers.` };
    }
    let role = roles.find((r) => designationKey(r.name) === designationKey(name));
    if (!role) {
      let key = toSlug(name) || "role";
      for (let i = 2; roles.some((r) => r.key === key) || (await prisma.jobRole.findUnique({ where: { key }, select: { id: true } })); i++) key = `${toSlug(name) || "role"}-${i}`;
      const created = await prisma.jobRole.create({ data: { key, name }, select: { id: true, name: true, key: true } });
      roles.push(created);
      role = created;
    }
    const keep = new Set(row.apps.map((a) => a.appId));
    await prisma.$transaction([
      prisma.jobRoleApp.deleteMany({ where: { jobRoleId: role.id, appId: { notIn: [...keep] } } }),
      ...row.apps.map((a) => prisma.jobRoleApp.upsert({
        where: { jobRoleId_appId: { jobRoleId: role!.id, appId: a.appId } },
        create: { jobRoleId: role!.id, appId: a.appId, level: a.level, params: "{}" },
        update: { level: a.level },
      })),
    ]);
    await audit({ actorId: actor.id, actorEmail: actor.email, action: "access.role_apps_set", target: role.key, meta: { designation: name, apps: row.apps } });
  }
  revalidateAccess();
  return { ok: true };
}

/**
 * Delete a role nobody has. People are matched to roles by name, so a role
 * still set on anyone (active or joining) stays.
 */
export async function deleteRoleAction(name: string): Promise<Result> {
  const actor = await manager();
  if (!actor) return DENIED;
  const key = designationKey(name);
  if (!key) return { ok: false, message: "Pick a role." };
  const people = await prisma.user.findMany({
    where: { deletedAt: null, status: { in: ["ACTIVE", "REQUESTED"] }, designation: { not: null } },
    select: { designation: true },
  });
  if (people.some((p) => designationKey(p.designation) === key)) return { ok: false, message: "Someone still has this role. Change their role first." };
  const roles = await prisma.jobRole.findMany({ select: { id: true, key: true, name: true, _count: { select: { users: true } } } });
  const hit = roles.filter((r) => designationKey(r.name) === key);
  if (hit.some((r) => r._count.users > 0)) return { ok: false, message: "Someone is still linked to this role. Change their role first." };
  for (const r of hit) {
    await prisma.jobRole.delete({ where: { id: r.id } });
    await audit({ actorId: actor.id, actorEmail: actor.email, action: "access.role_delete", target: r.key, meta: { name: r.name } });
  }
  revalidateAccess();
  return { ok: true };
}

/**
 * Rename a role. People are matched to roles by name, so everyone with the old
 * name (and open joining links for it) moves to the new name with it, keeping
 * the role's apps. Nobody's current access changes. A name another role
 * already has is refused rather than merging two roles.
 */
export async function renameRoleAction(from: string, to: string): Promise<Result> {
  const actor = await manager();
  if (!actor) return DENIED;
  const oldKey = designationKey(from);
  const name = (to ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  if (!oldKey) return { ok: false, message: "Pick a role." };
  if (!name) return { ok: false, message: "Name the role." };
  const newKey = designationKey(name);
  const roles = await prisma.jobRole.findMany({ select: { id: true, key: true, name: true } });
  const users = await prisma.user.findMany({ where: { designation: { not: null } }, select: { id: true, designation: true } });
  const invites = await prisma.onboardingInvite.findMany({ where: { designation: { not: null } }, select: { id: true, designation: true } });
  if (newKey !== oldKey && (
    roles.some((r) => designationKey(r.name) === newKey) ||
    users.some((u) => designationKey(u.designation) === newKey) ||
    invites.some((i) => designationKey(i.designation) === newKey)
  )) return { ok: false, message: `There's already a role called ${name}.` };
  const roleIds = roles.filter((r) => designationKey(r.name) === oldKey).map((r) => r.id);
  const userIds = users.filter((u) => designationKey(u.designation) === oldKey).map((u) => u.id);
  const inviteIds = invites.filter((i) => designationKey(i.designation) === oldKey).map((i) => i.id);
  await prisma.$transaction([
    ...(roleIds.length ? [prisma.jobRole.updateMany({ where: { id: { in: roleIds } }, data: { name } })] : []),
    ...(userIds.length ? [prisma.user.updateMany({ where: { id: { in: userIds } }, data: { designation: name } })] : []),
    ...(inviteIds.length ? [prisma.onboardingInvite.updateMany({ where: { id: { in: inviteIds } }, data: { designation: name } })] : []),
  ]);
  if (!roleIds.length) await ensureJobRole(name);
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "access.role_rename", target: name, meta: { from, to: name, people: userIds.length, links: inviteIds.length } });
  revalidateAccess();
  return { ok: true, message: `Renamed to ${name}. ${userIds.length} ${userIds.length === 1 ? "person" : "people"} moved with it.` };
}

// ─── Apps and roles: departments and one person's own apps ───────────

/** Put someone in a department (null = not set). */
export async function setPersonDepartmentAction(userId: string, departmentId: string | null): Promise<Result> {
  const actor = await manager();
  if (!actor) return DENIED;
  if (typeof userId !== "string" || !userId) return { ok: false, message: "Person not found." };
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, role: { select: { name: true } } } });
  if (!user || user.role.name === "SUPER_ADMIN") return { ok: false, message: "Person not found." };
  let deptName: string | null = null;
  if (departmentId) {
    const d = await prisma.department.findUnique({ where: { id: departmentId }, select: { name: true } });
    if (!d) return { ok: false, message: "That department no longer exists. Reload the page." };
    deptName = d.name;
  }
  await prisma.user.update({ where: { id: userId }, data: { departmentId: departmentId || null } });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "access.department_set", target: user.email, meta: { departmentId: departmentId || null, department: deptName } });
  revalidateAccess();
  return { ok: true };
}

/**
 * Add a department. Names are trimmed and compared without case, so typing
 * "talent" when Talent exists hands back Talent instead of a second one.
 */
export async function createDepartmentAction(name: string): Promise<Result & { department?: { id: string; name: string }; existed?: boolean }> {
  const actor = await manager();
  if (!actor) return DENIED;
  const clean = String(name ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
  if (!clean) return { ok: false, message: "Name the department." };
  const all = await prisma.department.findMany({ select: { id: true, name: true, sortOrder: true } });
  const hit = all.find((d) => d.name.toLowerCase() === clean.toLowerCase());
  if (hit) return { ok: true, department: { id: hit.id, name: hit.name }, existed: true };
  const sortOrder = all.reduce((m, d) => Math.max(m, d.sortOrder), 0) + 10;
  const made = await prisma.department.create({ data: { name: clean, sortOrder }, select: { id: true, name: true } }).catch(() => null);
  if (!made) {
    // Someone else added it a moment ago.
    const again = await prisma.department.findFirst({ where: { name: { equals: clean, mode: "insensitive" } }, select: { id: true, name: true } });
    return again ? { ok: true, department: again, existed: true } : { ok: false, message: "Couldn't add the department. Try again." };
  }
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "access.department_create", target: made.name, meta: { id: made.id } });
  revalidateAccess();
  return { ok: true, department: made };
}

const overridesSchema = z.array(z.object({
  userId: z.string().min(1),
  overrides: z.array(z.object({ appId: z.string().min(1), include: z.boolean(), level: z.string().max(40).optional() })).max(200),
})).max(200);

/**
 * Set each person's own app changes, replacing what they had: include = true
 * adds an app just for them, include = false takes one of their role's apps
 * away from just them. Rows not listed for a person are deleted. Nobody's
 * current access changes here; it decides what their next onboarding run gives.
 */
export async function savePersonOverridesAction(input: z.input<typeof overridesSchema>): Promise<Result> {
  const actor = await manager();
  if (!actor) return DENIED;
  const parsed = overridesSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "That didn't look right. Reload the page and try again." };
  if (parsed.data.length === 0) return { ok: true };
  const apps = await prisma.accessApp.findMany({ select: { id: true, levels: true } });
  const levelsOf = new Map(apps.map((a) => [a.id, levelList(a.levels)]));
  const users = await prisma.user.findMany({
    where: { id: { in: parsed.data.map((r) => r.userId) } },
    select: { id: true, email: true, role: { select: { name: true } } },
  });
  const userById = new Map(users.map((u) => [u.id, u]));
  for (const row of parsed.data) {
    const u = userById.get(row.userId);
    if (!u || u.role.name === "SUPER_ADMIN") return { ok: false, message: "One of those people wasn't found. Reload the page." };
    const seen = new Set<string>();
    const rows: { appId: string; include: boolean; level: string }[] = [];
    for (const o of row.overrides) {
      if (seen.has(o.appId)) continue;
      seen.add(o.appId);
      const lv = levelsOf.get(o.appId);
      if (!lv) return { ok: false, message: "One of those apps no longer exists. Reload the page." };
      const level = o.level && lv.includes(o.level) ? o.level : lv[0] ?? "member";
      rows.push({ appId: o.appId, include: o.include, level });
    }
    await prisma.$transaction([
      prisma.userAppOverride.deleteMany({ where: { userId: u.id, appId: { notIn: rows.map((r) => r.appId) } } }),
      ...rows.map((r) => prisma.userAppOverride.upsert({
        where: { userId_appId: { userId: u.id, appId: r.appId } },
        create: { userId: u.id, appId: r.appId, include: r.include, level: r.level },
        update: { include: r.include, level: r.level },
      })),
    ]);
    await audit({ actorId: actor.id, actorEmail: actor.email, action: "access.person_apps_set", target: u.email, meta: { overrides: rows } });
  }
  revalidateAccess();
  return { ok: true };
}

/** Checks a pasted Bitwarden collection id against the live organization before an app is linked to it. */
export async function checkBitwardenCollectionAction(id: string): Promise<{ ok: boolean; found: boolean | null; message?: string }> {
  const actor = await manager();
  if (!actor) return { ok: false, found: null, message: DENIED.message };
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return { ok: false, found: false, message: "That isn't a collection ID." };
  const { collectionExists } = await import("@/lib/access/connectors/bitwarden");
  return { ok: true, found: await collectionExists(id) };
}

// ─── Logins saved into Bitwarden ─────────────────────────────────────
// Add app › Shared login: the admin types the login once; it goes straight
// into Bitwarden (a collection named after the app) and is never stored here.

const vaultLoginSchema = z.object({
  url: z.string().trim().max(500).default(""),
  username: z.string().max(300).default(""),
  password: z.string().max(1000).default(""),
});

/** Whether the form can save logins into Bitwarden, and the collections already there (by name) with the app using each. */
export async function bitwardenVaultAction(): Promise<{ ok: boolean; configured: boolean; collections: { id: string; name: string; usedBy: string | null }[]; message?: string }> {
  const actor = await manager();
  if (!actor) return { ...DENIED, configured: false, collections: [] };
  const vault = await import("@/lib/access/bitwarden-vault");
  if (!(await vault.vaultConfigured())) return { ok: true, configured: false, collections: [] };
  const res = await vault.listCollections();
  if (!res.ok) return { ok: false, configured: true, collections: [], message: res.message };
  const apps = await prisma.accessApp.findMany({ where: { connector: "bitwarden" }, select: { name: true, config: true } });
  const usedBy = new Map<string, string>();
  for (const a of apps) {
    try {
      const cols = (JSON.parse(a.config || "{}") as { collections?: unknown }).collections;
      for (const c of Array.isArray(cols) ? cols : []) {
        const id = typeof c === "string" ? c : String((c as { id?: unknown })?.id ?? "");
        if (id) usedBy.set(id.toLowerCase(), a.name);
      }
    } catch { /* skip */ }
  }
  return { ok: true, configured: true, collections: res.collections.map((c) => ({ ...c, usedBy: usedBy.get(c.id.toLowerCase()) ?? null })) };
}

/** Saves a new login into Bitwarden for an app that's about to be added. */
export async function createBitwardenLoginAction(input: { appName: string; appId?: string; url?: string; username?: string; password?: string }): Promise<Result & { collectionId?: string; collectionName?: string; itemId?: string }> {
  const actor = await manager();
  if (!actor) return DENIED;
  const appName = String(input?.appName ?? "").trim().slice(0, 80);
  const p = vaultLoginSchema.safeParse(input ?? {});
  if (!appName) return { ok: false, message: "Name the app." };
  if (!p.success) return { ok: false, message: "Check the login details." };
  if (!p.data.username.trim() || !p.data.password) return { ok: false, message: "Enter the login ID and password." };
  const key = toSlug(appName);
  const clash = await prisma.accessApp.findUnique({ where: { key }, select: { id: true } });
  if (clash && clash.id !== input.appId) return { ok: false, message: "There's already an app with that name." };
  const { createSharedLogin } = await import("@/lib/access/bitwarden-vault");
  const res = await createSharedLogin({ appName, url: p.data.url, username: p.data.username.trim(), password: p.data.password });
  if (!res.ok) return res;
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "access.bitwarden_login_create", target: key, meta: { collection: res.collection.id } });
  return { ok: true, collectionId: res.collection.id, collectionName: res.collection.name, itemId: res.itemId };
}

/** The login saved in Bitwarden for an app: its ID and page, never the password. */
export async function readBitwardenLoginAction(appId: string): Promise<Result & { username?: string; url?: string }> {
  const actor = await manager();
  if (!actor) return DENIED;
  const itemId = await appItemId(appId);
  if (!itemId) return { ok: false, message: "This app's login wasn't saved from here." };
  const { readSharedLogin } = await import("@/lib/access/bitwarden-vault");
  const res = await readSharedLogin(itemId);
  return res.ok ? { ok: true, username: res.login.username, url: res.login.url } : res;
}

/** Changes an app's login in Bitwarden. A blank password keeps the current one. */
export async function updateBitwardenLoginAction(appId: string, input: { url?: string; username?: string; password?: string }): Promise<Result> {
  const actor = await manager();
  if (!actor) return DENIED;
  const p = vaultLoginSchema.safeParse(input ?? {});
  if (!p.success || !p.data.username.trim()) return { ok: false, message: "Enter the login ID." };
  const itemId = await appItemId(appId);
  if (!itemId) return { ok: false, message: "This app's login wasn't saved from here." };
  const { updateSharedLogin } = await import("@/lib/access/bitwarden-vault");
  const res = await updateSharedLogin(itemId, { url: p.data.url, username: p.data.username.trim(), password: p.data.password || undefined });
  if (!res.ok) return res;
  const app = await prisma.accessApp.findUnique({ where: { id: appId }, select: { key: true } });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "access.bitwarden_login_update", target: app?.key ?? appId, meta: { passwordChanged: !!p.data.password } });
  return { ok: true };
}

async function appItemId(appId: string): Promise<string | null> {
  const app = await prisma.accessApp.findUnique({ where: { id: String(appId ?? "") }, select: { connector: true, config: true } });
  if (!app || app.connector !== "bitwarden") return null;
  try {
    const id = (JSON.parse(app.config || "{}") as { itemId?: unknown }).itemId;
    return typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
  } catch { return null; }
}

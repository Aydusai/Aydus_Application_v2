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
import { designationKey } from "@/lib/access/designation";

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
  await prisma.accessApp.delete({ where: { id } });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "access.app_delete", target: app.key });
  return done();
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

/** Checks a pasted Bitwarden collection id against the live organization before an app is linked to it. */
export async function checkBitwardenCollectionAction(id: string): Promise<{ ok: boolean; found: boolean | null; message?: string }> {
  const actor = await manager();
  if (!actor) return { ok: false, found: null, message: DENIED.message };
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return { ok: false, found: false, message: "That isn't a collection ID." };
  const { collectionExists } = await import("@/lib/access/connectors/bitwarden");
  return { ok: true, found: await collectionExists(id) };
}

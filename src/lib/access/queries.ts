import { prisma } from "@/lib/prisma";
import { reconcileBitwardenDrift } from "./engine";
import { LIVE_GRANT_STATUSES, onboardBlockers, stageOf, type Stage } from "./plan";
import { levelList, type GrantStatus } from "./types";
import { effectiveJobRoleId } from "./designation";
import { buildRoleRows, type RoleRow } from "./role-list";
import { mergePersonApps } from "./person-apps";

export type AccessPersonRow = {
  id: string; name: string; email: string; jobRole: string | null; stage: Stage;
  activeApps: number; activeAppNames: string[]; failing: number;
  lastRun: { id: string; kind: string; status: string; at: string } | null;
};

export async function listPeople(): Promise<AccessPersonRow[]> {
  const users = await prisma.user.findMany({
    // Joining requests aren't people to give tools to until they're accepted.
    where: { role: { name: { not: "SUPER_ADMIN" } }, userType: "EMPLOYEE", status: { not: "REQUESTED" } },
    orderBy: [{ status: "asc" }, { name: "asc" }],
    select: {
      id: true, name: true, email: true, status: true, jobRoleId: true, backgroundCheckAt: true, agreementSignedAt: true,
      jobRole: { select: { name: true } },
      accessGrants: { select: { status: true, app: { select: { name: true, sortOrder: true } } } },
      accessRuns: { where: { dryRun: false }, orderBy: { startedAt: "desc" }, take: 1, select: { id: true, kind: true, status: true, startedAt: true } },
    },
  });
  return users.map((u) => ({
    id: u.id,
    name: u.name?.trim() || u.email,
    email: u.email,
    jobRole: u.jobRole?.name ?? null,
    stage: stageOf(u, u.accessGrants),
    activeApps: u.accessGrants.filter((g) => g.status === "ACTIVE").length,
    activeAppNames: u.accessGrants.filter((g) => g.status === "ACTIVE").sort((a, b) => a.app.sortOrder - b.app.sortOrder).map((g) => g.app.name),
    failing: u.accessGrants.filter((g) => g.status === "FAILED" || g.status === "REVOKE_FAILED").length,
    lastRun: u.accessRuns[0]
      ? { id: u.accessRuns[0].id, kind: u.accessRuns[0].kind, status: u.accessRuns[0].status, at: u.accessRuns[0].startedAt.toISOString() }
      : null,
  }));
}

export type PersonTool = {
  appId: string; appName: string; category: string; tier: string; connector: string; enabled: boolean;
  roleLevel: string | null;
  grant: { status: string; level: string; externalId: string | null; lastError: string | null; grantedAt: string | null; revokedAt: string | null } | null;
};
export type PersonAccessData = {
  person: {
    id: string; name: string; email: string; status: string; jobRoleId: string | null;
    backgroundCheckAt: string | null; agreementSignedAt: string | null;
    /** Who ticked each check, from the audit log (null when unknown). */
    backgroundCheckBy: string | null; agreementSignedBy: string | null;
  };
  roles: { id: string; name: string; isDefault: boolean }[];
  tools: PersonTool[];
  runs: { id: string; kind: string; status: string; dryRun: boolean; startedAt: string; startedByEmail: string | null }[];
  blockers: string[];
  hasLiveAccess: boolean;
  stage: Stage;
};

export async function getPersonAccess(userId: string): Promise<PersonAccessData | null> {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true, name: true, email: true, status: true, jobRoleId: true, designation: true, backgroundCheckAt: true, agreementSignedAt: true,
      role: { select: { name: true } },
    },
  });
  if (!u || u.role.name === "SUPER_ADMIN") return null;
  const roleId = await effectiveJobRoleId(u);
  // Catches anything removed by hand directly in Bitwarden, so a stale ACTIVE
  // status doesn't linger. Runs in the background: it calls Bitwarden's API,
  // and waiting on it made the employee page take many seconds to open.
  void reconcileBitwardenDrift(u.id).catch(() => {});
  const [roles, apps, roleApps, grants, overrides, runs, checkLogs] = await Promise.all([
    prisma.jobRole.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, isDefault: true } }),
    prisma.accessApp.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    roleId ? prisma.jobRoleApp.findMany({ where: { jobRoleId: roleId } }) : Promise.resolve([] as { appId: string; level: string }[]),
    prisma.accessGrant.findMany({ where: { userId } }),
    prisma.userAppOverride.findMany({ where: { userId }, select: { appId: true, include: true, level: true } }),
    prisma.accessRun.findMany({ where: { userId }, orderBy: { startedAt: "desc" }, take: 20 }),
    prisma.auditLog.findMany({ where: { action: "access.check_set", target: u.email }, orderBy: { createdAt: "desc" }, take: 20, select: { actorEmail: true, meta: true } }),
  ]);
  const checkBy = (check: string): string | null => {
    for (const l of checkLogs) {
      let m: { check?: string; done?: boolean } = {};
      try { m = JSON.parse(l.meta ?? "{}"); } catch { continue; }
      if (m.check === check) return m.done ? l.actorEmail : null;
    }
    return null;
  };
  // Their role's apps with this person's own changes (Apps and roles > Edit role).
  const roleBy = new Map(mergePersonApps(roleApps, overrides).map((a) => [a.appId, a.level]));
  const grantBy = new Map(grants.map((g) => [g.appId, g]));
  // Every enabled app, plus any disabled one still relevant (in their job role or
  // already granted) - so this mirrors the full checklist Onboard offers, not just
  // their job role's slice of it.
  const tools: PersonTool[] = apps
    .filter((a) => a.enabled || roleBy.has(a.id) || grantBy.has(a.id))
    .map((a) => {
      const g = grantBy.get(a.id);
      return {
        appId: a.id, appName: a.name, category: a.category, tier: a.tier, connector: a.connector, enabled: a.enabled,
        roleLevel: roleBy.get(a.id) ?? null,
        grant: g
          ? {
              status: g.status, level: g.level, externalId: g.externalId, lastError: g.lastError,
              grantedAt: g.grantedAt?.toISOString() ?? null, revokedAt: g.revokedAt?.toISOString() ?? null,
            }
          : null,
      };
    });
  return {
    person: {
      id: u.id, name: u.name?.trim() || u.email, email: u.email, status: u.status, jobRoleId: roleId,
      backgroundCheckAt: u.backgroundCheckAt?.toISOString() ?? null, agreementSignedAt: u.agreementSignedAt?.toISOString() ?? null,
      backgroundCheckBy: u.backgroundCheckAt ? checkBy("background") : null, agreementSignedBy: u.agreementSignedAt ? checkBy("agreement") : null,
    },
    roles,
    tools,
    runs: runs.map((r) => ({ id: r.id, kind: r.kind, status: r.status, dryRun: r.dryRun, startedAt: r.startedAt.toISOString(), startedByEmail: r.startedByEmail })),
    blockers: onboardBlockers(u),
    hasLiveAccess: grants.some((g) => LIVE_GRANT_STATUSES.includes(g.status as GrantStatus)),
    stage: stageOf(u, grants),
  };
}

export type RunStepView = {
  id: string; appName: string; appKey: string; connector: string; action: string; phase: number; position: number;
  status: string; attempts: number; message: string | null; error: string | null; ownerEmail: string | null;
  taskTitle: string | null; hasSecret: boolean; externalId: string | null; completedByEmail: string | null;
};
export type RunSnapshot = {
  id: string; kind: string; status: string; dryRun: boolean; startedAt: string; finishedAt: string | null;
  startedByEmail: string | null; person: { id: string; name: string; email: string }; steps: RunStepView[];
  decidedByEmail: string | null; decidedAt: string | null; decisionNote: string | null;
};

export async function getRunSnapshot(runId: string): Promise<RunSnapshot | null> {
  const r = await prisma.accessRun.findUnique({
    where: { id: runId },
    include: {
      user: { select: { id: true, name: true, email: true } },
      steps: { orderBy: [{ phase: "asc" }, { position: "asc" }, { action: "asc" }], include: { app: { select: { name: true, key: true, connector: true } } } },
    },
  });
  if (!r) return null;
  return {
    id: r.id, kind: r.kind, status: r.status, dryRun: r.dryRun,
    startedAt: r.startedAt.toISOString(), finishedAt: r.finishedAt?.toISOString() ?? null, startedByEmail: r.startedByEmail,
    decidedByEmail: r.decidedByEmail, decidedAt: r.decidedAt?.toISOString() ?? null, decisionNote: r.decisionNote,
    person: { id: r.user.id, name: r.user.name?.trim() || r.user.email, email: r.user.email },
    steps: r.steps.map((s) => ({
      id: s.id, appName: s.app.name, appKey: s.app.key, connector: s.app.connector, action: s.action, phase: s.phase,
      position: s.position, status: s.status, attempts: s.attempts, message: s.message, error: s.error,
      ownerEmail: s.ownerEmail, taskTitle: s.taskTitle, hasSecret: !!s.secretOnce, externalId: s.externalId,
      completedByEmail: s.completedByEmail,
    })),
  };
}

export type RunListRow = {
  id: string; kind: string; status: string; dryRun: boolean; startedAt: string; finishedAt: string | null;
  startedByEmail: string | null; person: { id: string; name: string }; steps: number; failed: number; manual: number;
};

export async function listRuns(limit = 100): Promise<RunListRow[]> {
  const runs = await prisma.accessRun.findMany({
    orderBy: { startedAt: "desc" },
    take: limit,
    include: { user: { select: { id: true, name: true, email: true } }, steps: { select: { status: true } } },
  });
  return runs.map((r) => ({
    id: r.id, kind: r.kind, status: r.status, dryRun: r.dryRun, startedAt: r.startedAt.toISOString(),
    finishedAt: r.finishedAt?.toISOString() ?? null, startedByEmail: r.startedByEmail,
    person: { id: r.user.id, name: r.user.name?.trim() || r.user.email },
    steps: r.steps.length,
    failed: r.steps.filter((s) => s.status === "FAILED").length,
    manual: r.steps.filter((s) => s.status === "MANUAL").length,
  }));
}

export type AppRow = {
  id: string; key: string; name: string; category: string; tier: string; connector: string; config: string;
  levels: string; ownerEmail: string | null; identity: boolean; enabled: boolean; notes: string | null; sortOrder: number;
  grantCount: number; roleCount: number;
  /** Website the logo is read from (e.g. slack.com). Null = a letter tile. */
  domain: string | null;
};

export async function listApps(): Promise<AppRow[]> {
  const apps = await prisma.accessApp.findMany({
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: { _count: { select: { grants: true, roles: true } } },
  });
  return apps.map((a) => ({
    id: a.id, key: a.key, name: a.name, category: a.category, tier: a.tier, connector: a.connector, config: a.config,
    levels: a.levels, ownerEmail: a.ownerEmail, identity: a.identity, enabled: a.enabled, notes: a.notes, sortOrder: a.sortOrder,
    grantCount: a._count.grants, roleCount: a._count.roles, domain: a.domain,
  }));
}

export type RolesMatrixData = {
  roles: { id: string; key: string; name: string; description: string | null; isDefault: boolean; sortOrder: number; userCount: number }[];
  apps: { id: string; name: string; category: string; levels: string[]; enabled: boolean }[];
  cells: Record<string, { level: string; params: string }>; // key `${roleId}:${appId}`
};

export async function getRolesMatrix(): Promise<RolesMatrixData> {
  const [roles, apps, cells] = await Promise.all([
    prisma.jobRole.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], include: { _count: { select: { users: true } } } }),
    prisma.accessApp.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    prisma.jobRoleApp.findMany(),
  ]);
  return {
    roles: roles.map((r) => ({ id: r.id, key: r.key, name: r.name, description: r.description, isDefault: r.isDefault, sortOrder: r.sortOrder, userCount: r._count.users })),
    apps: apps.map((a) => ({ id: a.id, name: a.name, category: a.category, levels: levelList(a.levels), enabled: a.enabled })),
    cells: Object.fromEntries(cells.map((c) => [`${c.jobRoleId}:${c.appId}`, { level: c.level, params: c.params }])),
  };
}

// ─── Apps and roles: a person's role (stored as User.designation) ────

export type Person = { id: string; name: string };
export type AppsAndRolesData = {
  apps: (AppRow & { levelList: string[]; holders: Person[] })[];
  categories: string[];
  roles: RoleRow<Person>[];
  /** Everyone active or joining: their role, department, the tools they have now, and their own app changes. */
  persons: {
    id: string; name: string; designation: string | null; apps: { appId: string; status: string }[];
    departmentId: string | null;
    /** include = true: an extra app for them; false: a role app taken away from them. */
    overrides: { appId: string; include: boolean; level: string }[];
  }[];
  /** Talent, Content, Finance... in their set order. */
  departments: { id: string; name: string }[];
};

/**
 * One row per role: every role set up under Apps and roles, and every role
 * someone has (people who are active or joining), with who has it and the
 * apps it gets. Each app comes with the people who have access to it now.
 */
export async function getAppsAndRoles(): Promise<AppsAndRolesData> {
  const [roleRows, apps, grants, everyone, departments] = await Promise.all([
    getRoleRows(),
    listApps(),
    prisma.accessGrant.findMany({
      where: { status: { in: ["ACTIVE", "MANUAL_PENDING", "PROVISIONING", "PENDING"] }, user: { deletedAt: null, status: { not: "EXITED" } } },
      select: { appId: true, status: true, user: { select: { id: true, name: true, email: true } } },
    }),
    prisma.user.findMany({
      where: { userType: "EMPLOYEE", status: { in: ["ACTIVE", "REQUESTED"] }, deletedAt: null, role: { name: { not: "SUPER_ADMIN" } } },
      select: {
        id: true, name: true, email: true, designation: true, departmentId: true,
        appOverrides: { select: { appId: true, include: true, level: true } },
      },
      orderBy: { name: "asc" },
    }),
    prisma.department.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
  ]);
  const personOf = (u: { id: string; name: string | null; email: string }): Person => ({ id: u.id, name: u.name?.trim() || u.email });
  const holders = new Map<string, Map<string, Person>>();
  for (const g of grants) {
    const m = holders.get(g.appId) ?? new Map<string, Person>();
    m.set(g.user.id, personOf(g.user));
    holders.set(g.appId, m);
  }
  return {
    apps: apps.map((a) => ({
      ...a, levelList: levelList(a.levels),
      holders: [...(holders.get(a.id)?.values() ?? [])].sort((x, y) => x.name.localeCompare(y.name)),
    })),
    categories: [...new Set(["General", ...apps.map((a) => a.category.trim()).filter(Boolean)])].sort((a, b) => a.localeCompare(b)),
    roles: roleRows,
    persons: everyone.map((u) => ({
      id: u.id, name: u.name?.trim() || u.email, designation: u.designation?.trim() || null,
      apps: grants.filter((g) => g.user.id === u.id).map((g) => ({ appId: g.appId, status: g.status })),
      departmentId: u.departmentId,
      overrides: u.appOverrides,
    })),
    departments,
  };
}

/**
 * Every role with who has it, its apps, its open joining links, and whether
 * it's on the list (role-list.ts isRoleShown). The one source for both Apps
 * and roles and the Role dropdown, so they always show the same roles.
 */
export async function getRoleRows(): Promise<RoleRow<Person>[]> {
  const [people, jobRoles, joining] = await Promise.all([
    prisma.user.findMany({
      where: { userType: "EMPLOYEE", status: { in: ["ACTIVE", "REQUESTED"] }, deletedAt: null, designation: { not: null }, role: { name: { not: "SUPER_ADMIN" } } },
      select: { id: true, name: true, email: true, designation: true },
      orderBy: { name: "asc" },
    }),
    prisma.jobRole.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, isDefault: true, apps: { select: { appId: true, level: true } } } }),
    prisma.onboardingInvite.findMany({
      where: { usedAt: null, revokedAt: null, expiresAt: { gt: new Date() }, designation: { not: null } },
      select: { designation: true },
    }),
  ]);
  return buildRoleRows<Person>({
    people: people.map((u) => ({ designation: u.designation, person: { id: u.id, name: u.name?.trim() || u.email } })),
    jobRoles,
    joiningDesignations: joining.map((j) => j.designation),
  });
}

/** The roles the Role dropdown offers: exactly the ones Apps and roles shows by default. */
export async function shownRoleNames(): Promise<string[]> {
  return (await getRoleRows()).filter((r) => r.shown).map((r) => r.designation);
}

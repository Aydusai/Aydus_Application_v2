// Approval for onboarding runs. Nothing is granted until someone other than the
// person who asked says yes:
//   - the new hire's manager(s) (User.managerId and UserManager), and
//   - anyone who manages access (Super Admin, any Admin, or the access.manage permission),
// never the requester and never the new hire themselves. If that leaves nobody,
// the run is approved automatically and the audit log says why, so a one-admin
// setup is never stuck.
//
// Everyone involved is told through the bell (Notification), not email.
import { prisma } from "@/lib/prisma";
import { audit, notify } from "@/lib/core";
import { canManageAccess } from "./guard";
import { advanceRun, applyStartGrants, type Actor } from "./engine";

export const APPROVALS_HREF = "/admin/approvals";

/** Active people who manage access: the Super Admin, every Admin, and anyone
 *  holding access.manage - the same rule as canManageAccess. */
export async function accessManagerIds(): Promise<string[]> {
  const rows = await prisma.user.findMany({
    where: { status: "ACTIVE" },
    select: {
      id: true,
      role: { select: { name: true, permissions: { select: { permission: { select: { key: true } } } } } },
      userPermissions: { select: { permission: { select: { key: true } } } },
    },
  });
  return rows
    .filter((u) => canManageAccess({
      role: u.role?.name ?? "EMPLOYEE",
      permissions: [...(u.role?.permissions ?? []).map((p) => p.permission.key), ...u.userPermissions.map((p) => p.permission.key)],
    }))
    .map((u) => u.id);
}

/** The person's managers, primary and additional, who are still active. */
export async function managerIdsOf(userId: string): Promise<string[]> {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      manager: { select: { id: true, status: true } },
      managers: { select: { manager: { select: { id: true, status: true } } } },
    },
  });
  if (!u) return [];
  const all = [u.manager, ...u.managers.map((m) => m.manager)].filter((m): m is { id: string; status: string } => !!m && m.status === "ACTIVE");
  return Array.from(new Set(all.map((m) => m.id)));
}

/**
 * Who may approve onboarding for this person, when requested by `requesterId`.
 * The new hire's manager(s) decide - and only they - even when the manager is
 * the one who started it (user rule, 2026-12-17). With no manager set, it falls
 * back to the access admins, never the requester.
 */
export async function approverIdsFor(userId: string, requesterId: string | null): Promise<string[]> {
  const managers = (await managerIdsOf(userId)).filter((id) => id !== userId);
  if (managers.length) return managers;
  const ids = new Set(await accessManagerIds());
  ids.delete(userId);
  if (requesterId) ids.delete(requesterId);
  return Array.from(ids);
}

export async function canDecide(actorId: string, run: { userId: string; startedById: string | null }): Promise<boolean> {
  return (await approverIdsFor(run.userId, run.startedById)).includes(actorId);
}

function personLabel(u: { name: string | null; email: string }): string {
  return u.name?.trim() || u.email;
}

/** Called right after an onboarding run is created in AWAITING_APPROVAL. */
export async function requestApproval(runId: string, actor: Actor): Promise<{ autoApproved: boolean }> {
  const run = await prisma.accessRun.findUniqueOrThrow({
    where: { id: runId },
    select: { id: true, userId: true, startedById: true, user: { select: { name: true, email: true } }, _count: { select: { steps: true } } },
  });
  const approvers = await approverIdsFor(run.userId, run.startedById);
  if (approvers.length === 0) {
    await audit({ actorId: actor.id, actorEmail: actor.email, action: "access.approval_auto", target: run.user.email, meta: { runId, reason: "No one else can approve" } });
    await approveRun(runId, actor, { auto: true });
    return { autoApproved: true };
  }
  await notify(
    approvers,
    `Approve tool access for ${personLabel(run.user)}: ${run._count.steps} ${run._count.steps === 1 ? "tool" : "tools"} waiting for your OK.`,
    { href: APPROVALS_HREF, exceptUserId: actor.id },
  );
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "access.approval_requested", target: run.user.email, meta: { runId, approvers: approvers.length } });
  return { autoApproved: false };
}

type Decision = { ok: boolean; message?: string };

export async function approveRun(runId: string, actor: Actor, opts: { auto?: boolean } = {}): Promise<Decision> {
  const run = await prisma.accessRun.findUnique({
    where: { id: runId },
    select: { id: true, userId: true, status: true, startedById: true, user: { select: { name: true, email: true } }, steps: { select: { appId: true, action: true, level: true, params: true } } },
  });
  if (!run) return { ok: false, message: "Request not found." };
  if (run.status !== "AWAITING_APPROVAL") return { ok: false, message: "This request was already decided." };
  if (!opts.auto && !(await canDecide(actor.id, run))) return { ok: false, message: "You can't approve this request." };

  // Claim the decision atomically, so two approvers clicking at once can't both run it.
  const claimed = await prisma.$transaction(async (tx) => {
    const c = await tx.accessRun.updateMany({
      where: { id: runId, status: "AWAITING_APPROVAL" },
      data: { status: "RUNNING", decidedById: actor.id, decidedByEmail: actor.email ?? null, decidedAt: new Date() },
    });
    if (c.count !== 1) return false;
    await applyStartGrants(tx, run.userId, run.steps);
    return true;
  });
  if (!claimed) return { ok: false, message: "This request was already decided." };

  await audit({ actorId: actor.id, actorEmail: actor.email, action: opts.auto ? "access.approval_auto_approved" : "access.approved", target: run.user.email, meta: { runId } });
  if (!opts.auto) {
    await notify([run.startedById], `${actor.email ?? "An approver"} approved tool access for ${personLabel(run.user)}. Setting it up now.`, { href: `/admin/employees/${run.userId}?run=${runId}#last-run`, exceptUserId: actor.id });
  }
  driveRunInBackground(runId, actor);
  return { ok: true };
}

export async function rejectRun(runId: string, actor: Actor, note: string): Promise<Decision> {
  const run = await prisma.accessRun.findUnique({
    where: { id: runId },
    select: { id: true, userId: true, status: true, startedById: true, user: { select: { name: true, email: true } } },
  });
  if (!run) return { ok: false, message: "Request not found." };
  if (run.status !== "AWAITING_APPROVAL") return { ok: false, message: "This request was already decided." };
  if (!(await canDecide(actor.id, run))) return { ok: false, message: "You can't decide this request." };
  const now = new Date();
  const claimed = await prisma.$transaction(async (tx) => {
    const c = await tx.accessRun.updateMany({
      where: { id: runId, status: "AWAITING_APPROVAL" },
      data: { status: "REJECTED", decidedById: actor.id, decidedByEmail: actor.email ?? null, decidedAt: now, decisionNote: note.trim() || null, finishedAt: now },
    });
    if (c.count !== 1) return false;
    await tx.accessRunStep.updateMany({ where: { runId, status: "PENDING" }, data: { status: "SKIPPED", finishedAt: now } });
    return true;
  });
  if (!claimed) return { ok: false, message: "This request was already decided." };
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "access.rejected", target: run.user.email, meta: { runId, note: note.trim() || null } });
  await notify(
    [run.startedById],
    `${actor.email ?? "An approver"} turned down tool access for ${personLabel(run.user)}${note.trim() ? `: “${note.trim()}”` : "."}`,
    { href: `/admin/employees/${run.userId}?run=${runId}#last-run`, exceptUserId: actor.id },
  );
  return { ok: true };
}

const running = new Set<string>();

/**
 * Works through an approved run on the server, one step at a time, so it
 * finishes even if nobody keeps its page open. The run page can drive it too:
 * steps are claimed atomically, so the two never do the same step twice.
 */
export function driveRunInBackground(runId: string, actor: Actor): void {
  if (running.has(runId)) return;
  running.add(runId);
  void (async () => {
    const deadline = Date.now() + 10 * 60_000;
    try {
      while (Date.now() < deadline) {
        const res = await advanceRun(runId, actor);
        if (!res.ok || res.status !== "RUNNING") break;
        await new Promise((r) => setTimeout(r, 300));
      }
    } catch (err) {
      console.error("access run driver stopped:", runId, err);
    } finally {
      running.delete(runId);
    }
  })();
}

export type ApprovalRow = {
  runId: string;
  person: { id: string; name: string; email: string; personalEmail: string | null; jobRole: string | null };
  requestedBy: string | null;
  requestedAt: string;
  tools: { name: string; level: string; action: string }[];
};

/** Requests this person can decide on right now. */
export async function pendingApprovalsFor(actorId: string): Promise<ApprovalRow[]> {
  const runs = await prisma.accessRun.findMany({
    where: { status: "AWAITING_APPROVAL" },
    orderBy: { startedAt: "asc" },
    select: {
      id: true, userId: true, startedById: true, startedByEmail: true, startedAt: true,
      user: { select: { id: true, name: true, email: true, personalEmail: true, jobRole: { select: { name: true } } } },
      steps: { orderBy: [{ phase: "asc" }, { position: "asc" }], select: { action: true, level: true, app: { select: { name: true } } } },
    },
  });
  const mine: ApprovalRow[] = [];
  for (const r of runs) {
    if (!(await approverIdsFor(r.userId, r.startedById)).includes(actorId)) continue;
    mine.push({
      runId: r.id,
      person: { id: r.user.id, name: personLabel(r.user), email: r.user.email, personalEmail: r.user.personalEmail, jobRole: r.user.jobRole?.name ?? null },
      requestedBy: r.startedByEmail,
      requestedAt: r.startedAt.toISOString(),
      tools: r.steps.map((s) => ({ name: s.app.name, level: s.level, action: s.action })),
    });
  }
  return mine;
}

/** Whether to show the Tool access link to someone who doesn't manage access: they manage people. */
export async function isPeopleManager(userId: string): Promise<boolean> {
  const n = await prisma.user.count({
    where: { status: "ACTIVE", OR: [{ managerId: userId }, { managers: { some: { managerId: userId } } }] },
  });
  return n > 0;
}

/** Tell the access admins a new hire has filled in their joining form. */
export async function notifyIntakeSubmitted(user: { id: string; name: string | null; email: string }): Promise<void> {
  await notify(
    await accessManagerIds(),
    `${personLabel(user)} sent their joining form. Review it under Administration › Pending invites, then press Onboard.`,
    { href: `/admin/onboard/${user.id}` },
  );
}


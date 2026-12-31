// Runs onboarding / offboarding. One step per advanceRun() call, so each
// server-action request stays short on serverless; the run page keeps calling
// until nothing is left. Steps are claimed atomically, so two open tabs can't
// run the same step twice.
import { prisma } from "@/lib/prisma";
import { audit, notify, sendOnboardingCredentialsEmail, sendToolAccessEmail, sendBitwardenInviteEmail, sendOnboardingToolsEmail, sendPasswordRotationEmail, type ToolHowTo } from "@/lib/core";
import type { Prisma } from "@prisma/client";
import { encryptField, decryptField } from "@/lib/secret-box";
import { connectorFor } from "./connectors";
import { effectiveJobRoleId } from "./designation";
import { mergePersonApps } from "./person-apps";
import { liveCollectionsFor, collectionIdsFromConfig } from "./connectors/bitwarden";
import { planOnboard, planOffboard, nextRunnable, deriveRunStatus, onboardBlockers, type PlannedStep } from "./plan";
import {
  MAX_ATTEMPTS, RetryableError, parseJsonObject, splitName, levelList,
  type ConnectorContext, type ConnectorResult, type GrantStatus, type RunKind,
} from "./types";

/**
 * Catches access someone removed by hand directly in Bitwarden, since that
 * never goes through this app and would otherwise leave a stale ACTIVE grant
 * on screen forever. Best-effort and cheap: only runs when the person has
 * active Bitwarden grants, and never touches anything if Bitwarden can't be
 * reached (null means "couldn't tell," not "they have nothing").
 */
export async function reconcileBitwardenDrift(userId: string): Promise<void> {
  const grants = await prisma.accessGrant.findMany({
    where: { userId, status: "ACTIVE", app: { connector: "bitwarden" } },
    include: { app: true },
  });
  if (grants.length === 0) return;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, personalEmail: true } });
  if (!user) return;

  // The real invite may have landed on either address depending on whether their
  // work email was active at the time - try both, keep whichever answers at all.
  const emails = [user.email, user.personalEmail].filter((e): e is string => !!e);
  let live: Set<string> | null = null;
  for (const email of emails) {
    const cols = await liveCollectionsFor(email);
    if (cols === null) continue;
    if (live === null) live = cols;
    if (cols.size > 0) { live = cols; break; }
  }
  if (live === null) return; // Bitwarden unreachable or not configured - leave grants as they are

  const now = new Date();
  for (const g of grants) {
    const needed = collectionIdsFromConfig(parseJsonObject(g.app.config));
    const stillHeld = needed.length > 0 && needed.every((id) => live!.has(id));
    if (stillHeld) continue;
    await prisma.accessGrant.update({
      where: { id: g.id },
      data: { status: "REVOKED", revokedAt: now, lastError: "Removed directly in Bitwarden (not through this portal) - detected automatically." },
    });
    await audit({
      actorEmail: null, action: "access.bitwarden_drift_detected", target: user.email,
      meta: { app: g.app.key, grantId: g.id },
    });
  }
}

export type Actor = { id: string; email?: string | null };
const STALE_MS = 120_000;
const OPEN_RUN = ["AWAITING_APPROVAL", "RUNNING", "WAITING"];

/**
 * The portal's own onboarding emails (Google sign-in details, tool links, the
 * Bitwarden heads-up, the welcome) are on hold unless ACCESS_SEND_WELCOME_EMAILS=1.
 * Bitwarden's and Google's own invite emails are not ours and still go out.
 * Held emails are written to the audit log, so nothing is silently lost.
 */
const welcomeEmailsOn = () => process.env.ACCESS_SEND_WELCOME_EMAILS === "1";

/** Marks the tools of an onboarding/offboarding run as in progress on the person's grants. */
export async function applyStartGrants(
  tx: Prisma.TransactionClient,
  userId: string,
  steps: { appId: string; action: string; level: string; params: string }[],
): Promise<void> {
  for (const s of steps) {
    const where = { userId_appId: { userId, appId: s.appId } };
    if (s.action === "GRANT") {
      await tx.accessGrant.upsert({
        where,
        create: { userId, appId: s.appId, status: "PENDING", level: s.level, params: s.params },
        update: { status: "PENDING", level: s.level, params: s.params, lastError: null },
      });
    } else if (s.action === "REVOKE") {
      await tx.accessGrant.update({ where, data: { status: "REVOKING" } });
    }
  }
}

export async function loadPlanInputs(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true, email: true, name: true, personalEmail: true, status: true, jobRoleId: true, designation: true,
      backgroundCheckAt: true, agreementSignedAt: true, role: { select: { name: true } },
    },
  });
  if (!user) return null;
  // Their role is their Designation (Administration › Apps and roles).
  const roleId = await effectiveJobRoleId(user);
  const [apps, roleApps, overrides, grants] = await Promise.all([
    prisma.accessApp.findMany({
      select: { id: true, key: true, name: true, connector: true, identity: true, enabled: true, sortOrder: true, ownerEmail: true, levels: true },
    }),
    roleId
      ? prisma.jobRoleApp.findMany({ where: { jobRoleId: roleId }, select: { appId: true, level: true, params: true } })
      : Promise.resolve([] as { appId: string; level: string; params: string }[]),
    prisma.userAppOverride.findMany({ where: { userId }, select: { appId: true, include: true, level: true } }),
    prisma.accessGrant.findMany({ where: { userId }, select: { appId: true, status: true, level: true, params: true } }),
  ]);
  // Their role's apps, with the apps added or taken away just for them
  // (Apps and roles > Edit role).
  const assignments = mergePersonApps(roleApps, overrides).map((a) => ({
    appId: a.appId, level: a.level, params: a.params, ...(a.source === "person" ? { reason: "added for this person" } : {}),
  }));
  return { user, apps, assignments, grants };
}

export async function previewRun(userId: string, kind: RunKind): Promise<{ steps: PlannedStep[]; blockers: string[]; appNames: Map<string, string> }> {
  const inputs = await loadPlanInputs(userId);
  if (!inputs) return { steps: [], blockers: ["Person not found."], appNames: new Map() };
  const steps = kind === "ONBOARD"
    ? planOnboard(inputs.apps, inputs.assignments, inputs.grants)
    : planOffboard(inputs.apps, inputs.grants);
  return {
    steps,
    blockers: kind === "ONBOARD" ? onboardBlockers(inputs.user) : [],
    appNames: new Map(inputs.apps.map((a) => [a.id, a.name])),
  };
}

export type StartResult = { ok: true; runId: string; awaitingApproval: boolean } | { ok: false; message: string };

export async function startRun(args: {
  userId: string; kind: RunKind; dryRun: boolean; appIds?: string[]; endDate?: Date | null; actor: Actor;
  /** Offboarding only: remove just these tools and leave the person active in the portal. */
  keepActive?: boolean;
  /** Onboarding only: a level picked per app, used when that app offers it. */
  levels?: Record<string, string>;
}): Promise<StartResult> {
  const inputs = await loadPlanInputs(args.userId);
  if (!inputs) return { ok: false, message: "Person not found." };
  const { user } = inputs;
  if (args.kind === "ONBOARD") {
    const blockers = onboardBlockers(user);
    if (blockers.length) return { ok: false, message: blockers[0] };
  } else {
    if (user.role.name === "SUPER_ADMIN") return { ok: false, message: "The Super Admin account can't be offboarded." };
    if (user.id === args.actor.id && !args.keepActive) return { ok: false, message: "You can't offboard yourself." };
  }
  let steps = args.kind === "ONBOARD"
    ? planOnboard(inputs.apps, inputs.assignments, inputs.grants)
    : planOffboard(inputs.apps, inputs.grants);
  if (args.appIds) {
    const pick = new Set(args.appIds);
    steps = steps.filter((s) => pick.has(s.appId));
  }
  if (args.kind === "ONBOARD" && args.levels) {
    const offered = new Map(inputs.apps.map((a) => [a.id, levelList(a.levels)]));
    steps = steps.map((s) => {
      const want = args.levels?.[s.appId];
      return s.action === "GRANT" && want && offered.get(s.appId)?.includes(want) ? { ...s, level: want } : s;
    });
  }
  if (steps.length === 0) {
    return { ok: false, message: args.kind === "ONBOARD" ? "Nothing to grant: every tool is already active." : "Nothing to revoke." };
  }
  // Real onboarding waits for approval; offboarding and dry runs go straight ahead.
  const needsApproval = args.kind === "ONBOARD" && !args.dryRun;
  try {
    const run = await prisma.$transaction(async (tx) => {
      if (!args.dryRun) {
        const busy = await tx.accessRun.findFirst({ where: { userId: user.id, dryRun: false, status: { in: OPEN_RUN } }, select: { id: true } });
        if (busy) throw new Error("BUSY");
      }
      const created = await tx.accessRun.create({
        data: {
          userId: user.id, kind: args.kind, dryRun: args.dryRun,
          status: needsApproval ? "AWAITING_APPROVAL" : "RUNNING",
          startedById: args.actor.id, startedByEmail: args.actor.email ?? null,
          steps: {
            create: steps.map((s) => ({
              appId: s.appId, action: s.action, phase: s.phase, position: s.position, level: s.level,
              params: s.params, taskTitle: s.taskTitle, ownerEmail: s.ownerEmail,
            })),
          },
        },
        select: { id: true },
      });
      if (!args.dryRun && !needsApproval) {
        await applyStartGrants(tx, user.id, steps);
        // Offboarding locks them out of the portal first, like suspending Google.
        if (args.kind === "OFFBOARD" && !args.keepActive) {
          await tx.user.update({ where: { id: user.id }, data: { status: "EXITED", exitDate: args.endDate ?? new Date() } });
        }
      }
      return created;
    });
    await audit({
      actorId: args.actor.id, actorEmail: args.actor.email,
      action: args.dryRun ? `access.${args.kind.toLowerCase()}_dry_run` : `access.${args.kind.toLowerCase()}_start`,
      target: user.email, meta: { runId: run.id, steps: steps.length },
    });
    return { ok: true, runId: run.id, awaitingApproval: needsApproval };
  } catch (e) {
    if (e instanceof Error && e.message === "BUSY") return { ok: false, message: "There's already a run in progress for this person." };
    throw e;
  }
}

type RunForStep = {
  id: string; userId: string; kind: string; dryRun: boolean; startedById: string | null;
  user: { id: string; email: string; name: string | null; personalEmail: string | null };
};

export async function advanceRun(runId: string, actor: Actor): Promise<{ ok: boolean; status: string; message?: string }> {
  const run = await prisma.accessRun.findUnique({
    where: { id: runId },
    select: {
      id: true, userId: true, kind: true, status: true, dryRun: true, startedById: true,
      user: { select: { id: true, email: true, name: true, personalEmail: true } },
      steps: { select: { id: true, phase: true, position: true, status: true, startedAt: true } },
    },
  });
  if (!run) return { ok: false, status: "MISSING", message: "Run not found." };
  // Nothing runs before it's approved, or after it's cancelled or turned down.
  if (run.status === "CANCELLED" || run.status === "AWAITING_APPROVAL" || run.status === "REJECTED") return { ok: true, status: run.status };

  // Reclaim steps stuck in RUNNING (a closed tab mid-call, a function timeout).
  const staleIds = run.steps
    .filter((s) => s.status === "RUNNING" && s.startedAt && Date.now() - s.startedAt.getTime() > STALE_MS)
    .map((s) => s.id);
  if (staleIds.length) {
    await prisma.accessRunStep.updateMany({ where: { id: { in: staleIds }, status: "RUNNING" }, data: { status: "PENDING" } });
  }
  const steps = run.steps.map((s) => (staleIds.includes(s.id) ? { ...s, status: "PENDING" } : s));

  const next = nextRunnable(run.kind as RunKind, steps);
  if (!next) return { ok: true, status: await settleRun(runId) };
  const claimed = await prisma.accessRunStep.updateMany({
    where: { id: next.id, status: "PENDING" },
    data: { status: "RUNNING", startedAt: new Date(), attempts: { increment: 1 } },
  });
  if (claimed.count === 1) await executeStep(next.id, run, actor);
  return { ok: true, status: await settleRun(runId) };
}

/** Everyone with Admin access (and the Super Admin) who is active. */
async function adminRecipients(): Promise<{ id: string; email: string }[]> {
  return prisma.user.findMany({
    where: {
      status: "ACTIVE", deletedAt: null,
      OR: [
        { role: { name: "SUPER_ADMIN" } },
        { userPermissions: { some: { permission: { key: { in: ["users.manage", "access.manage", "permissions.manage"] } } } } },
      ],
    },
    select: { id: true, email: true },
  });
}

async function tellAdminsAboutTask(run: RunForStep, task: string): Promise<void> {
  const admins = await adminRecipients();
  const who = run.user.name?.trim() || run.user.email;
  const href = `/admin/employees/${run.userId}?run=${run.id}#last-run`;
  await notify(admins.map((a) => a.id), `${who} was offboarded: ${task}`, { href });
  const base = process.env.AUTH_URL || "https://team.aydus.co";
  await sendPasswordRotationEmail(admins.map((a) => a.email).filter(Boolean), who, task, base + href);
  await audit({ actorId: null, actorEmail: null, action: "access.rotation_notice", target: run.user.email, meta: { runId: run.id, to: admins.map((a) => a.email) } });
}

async function executeStep(stepId: string, run: RunForStep, actor: Actor): Promise<void> {
  const step = await prisma.accessRunStep.findUniqueOrThrow({ where: { id: stepId }, include: { app: true } });
  if (step.action === "TASK") {
    await prisma.accessRunStep.update({ where: { id: stepId }, data: { status: "MANUAL", message: step.taskTitle } });
    // The password-rotation follow-up goes to every admin, in the bell and by email.
    if (!run.dryRun) await tellAdminsAboutTask(run, step.taskTitle ?? "Rotate the shared passwords this person could open").catch((e) => console.error("rotation notice:", e));
    return;
  }
  const grant = await prisma.accessGrant.findUnique({ where: { userId_appId: { userId: run.userId, appId: step.appId } } });
  const { givenName, familyName } = splitName(run.user.name, run.user.email);
  // Bitwarden needs to know whether their work email is a real mailbox (Google Workspace
  // actually active) or just the address on file - if nobody ever granted it, nothing
  // would ever arrive there, so the invite goes to their personal email instead.
  const workEmailActive = step.app.connector !== "bitwarden" ? true
    : !!(await prisma.accessGrant.findFirst({ where: { userId: run.userId, status: "ACTIVE", app: { identity: true } }, select: { id: true } }));
  const ctx: ConnectorContext = {
    person: {
      id: run.user.id, email: run.user.email, name: run.user.name?.trim() || run.user.email,
      givenName, familyName, personalEmail: run.user.personalEmail, workEmailActive,
    },
    app: { id: step.app.id, key: step.app.key, name: step.app.name, config: parseJsonObject(step.app.config), ownerEmail: step.app.ownerEmail },
    level: step.level,
    params: parseJsonObject(step.params),
    dryRun: run.dryRun,
    externalId: grant?.externalId ?? null,
    attempt: step.attempts,
  };
  const connector = connectorFor(step.app.connector);
  let result: ConnectorResult;
  try {
    result = step.action === "GRANT" ? await connector.grant(ctx) : await connector.revoke(ctx);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (e instanceof RetryableError && step.attempts < MAX_ATTEMPTS) {
      await prisma.accessRunStep.update({ where: { id: stepId }, data: { status: "PENDING", error: `Attempt ${step.attempts}: ${message}` } });
      return;
    }
    result = { outcome: "failed", message };
  }
  const now = new Date();
  const status = result.outcome === "done" ? "DONE" : result.outcome === "manual" ? "MANUAL" : "FAILED";
  await prisma.accessRunStep.update({
    where: { id: stepId },
    data: {
      status,
      message: result.message,
      error: result.outcome === "failed" ? result.message : null,
      externalId: result.outcome === "done" ? result.externalId ?? grant?.externalId ?? null : grant?.externalId ?? null,
      secretOnce: result.outcome === "done" && result.secretOnce ? encryptField(result.secretOnce) : null,
      finishedAt: status === "MANUAL" ? null : now,
    },
  });
  if (!run.dryRun) await applyToGrant(run.userId, step.appId, step.action, result, now);
  // A manual step (e.g. Notion invite/removal) waits on the tool's owner: ping them in the bell.
  // An app can also ask for a heads-up after an automatic step, e.g. Claude: access is cut by
  // the Google group, but the paid seat is only freed by removing them in Claude itself.
  const who = run.user.name?.trim() || run.user.email;
  const after = step.action === "GRANT" ? ctx.app.config.afterGrantNotice : ctx.app.config.afterRevokeNotice;
  const message = status === "MANUAL"
    ? `${step.action === "GRANT" ? "Add" : "Remove"} ${who} ${step.action === "GRANT" ? "to" : "from"} ${step.app.name}, then mark it done.`
    : status === "DONE" && typeof after === "string" && after.trim() ? after.replaceAll("{name}", who) : null;
  if (!run.dryRun && message) {
    const ownerUser = step.app.ownerEmail
      ? await prisma.user.findFirst({ where: { email: step.app.ownerEmail.toLowerCase(), status: "ACTIVE" }, select: { id: true } })
      : null;
    const to = ownerUser ? [ownerUser.id] : run.startedById ? [run.startedById] : [];
    if (to.length) await notify(to, message, { href: `/admin/employees/${run.userId}?run=${run.id}#last-run` }).catch(() => {});
  }
  await audit({
    actorId: actor.id, actorEmail: actor.email,
    action: `access.${step.action.toLowerCase()}_${status.toLowerCase()}`,
    target: run.user.email,
    meta: { runId: run.id, app: step.app.key, dryRun: run.dryRun, message: result.message },
  });

  // The identity app's own one-time password is the person's actual sign-in
  // credential, not just an audit detail - mail it to them the moment it's
  // issued, same as the portal mails any other invite link. Best-effort: a
  // bounced or unset personal email never undoes the account that was created.
  // Always sent, even while welcome emails are held: it's how they sign in and reset it.
  if (!run.dryRun && step.action === "GRANT" && step.app.identity && result.outcome === "done" && result.secretOnce && run.user.personalEmail) {
    await sendOnboardingCredentialsEmail(run.user.personalEmail, run.user.name || run.user.email, run.user.email, result.secretOnce);
    await audit({
      actorId: actor.id, actorEmail: actor.email, action: "access.credentials_emailed",
      target: run.user.email, meta: { runId: run.id, to: run.user.personalEmail },
    });
  }

  // No-API tools (Apollo, Tally Forms, ...): the account only comes into
  // existence when the person signs in themselves, so there's no secret to
  // mail - just the link, same best-effort rule as the credentials email above.
  if (!run.dryRun && step.action === "GRANT" && step.app.connector === "google_login" && result.outcome === "done" && run.user.personalEmail && welcomeEmailsOn()) {
    const signInUrl = typeof ctx.app.config.signInUrl === "string" ? ctx.app.config.signInUrl : null;
    if (signInUrl) {
      await sendToolAccessEmail(run.user.personalEmail, run.user.name || run.user.email, step.app.name, signInUrl);
      await audit({
        actorId: actor.id, actorEmail: actor.email, action: "access.tool_link_emailed",
        target: run.user.email, meta: { runId: run.id, app: step.app.key, to: run.user.personalEmail },
      });
    }
  }

  // Bitwarden only sends its own invite email on a brand-new org member ("Invited: ...").
  // Adding a tool for someone already in the org ("Updated: ...") needs no new invite,
  // so nothing to point them at - the collection just shows up in their existing vault.
  // When their work email isn't a real mailbox (no active Google Workspace), the
  // connector already sent that invite straight to their personal inbox - nothing more
  // to point them at, so this heads-up only fires for a real work-email invite.
  if (!run.dryRun && step.action === "GRANT" && step.app.connector === "bitwarden" && result.outcome === "done"
    && result.message?.startsWith("Invited") && workEmailActive && run.user.personalEmail && welcomeEmailsOn()) {
    await sendBitwardenInviteEmail(run.user.personalEmail, run.user.name || run.user.email, step.app.name, run.user.email);
    await audit({
      actorId: actor.id, actorEmail: actor.email, action: "access.bitwarden_invite_emailed",
      target: run.user.email, meta: { runId: run.id, app: step.app.key, to: run.user.personalEmail },
    });
  }
}

async function applyToGrant(userId: string, appId: string, action: string, result: ConnectorResult, now: Date): Promise<void> {
  const where = { userId_appId: { userId, appId } };
  const failed = result.outcome === "failed" ? result.message : null;
  if (action === "GRANT") {
    const status: GrantStatus = result.outcome === "done" ? "ACTIVE" : result.outcome === "manual" ? "MANUAL_PENDING" : "FAILED";
    await prisma.accessGrant.updateMany({
      where: { userId, appId },
      data: {
        status, lastError: failed,
        ...(result.outcome === "done" ? { grantedAt: now, revokedAt: null, ...(result.externalId ? { externalId: result.externalId } : {}) } : {}),
      },
    });
  } else if (action === "REVOKE") {
    const status: GrantStatus = result.outcome === "done" ? "REVOKED" : result.outcome === "manual" ? "MANUAL_REVOKE_PENDING" : "REVOKE_FAILED";
    await prisma.accessGrant.updateMany({ where: { userId, appId }, data: { status, lastError: failed, ...(result.outcome === "done" ? { revokedAt: now } : {}) } });
  }
}

export async function settleRun(runId: string): Promise<string> {
  const run = await prisma.accessRun.findUniqueOrThrow({
    where: { id: runId },
    select: {
      kind: true, status: true, dryRun: true, userId: true, startedById: true,
      user: { select: { email: true, name: true, personalEmail: true } },
      steps: { select: { id: true, phase: true, position: true, status: true, action: true, app: { select: { name: true, key: true, connector: true, identity: true, config: true } } } },
    },
  });
  if (run.status === "CANCELLED" || run.status === "AWAITING_APPROVAL" || run.status === "REJECTED") return run.status;
  const status = deriveRunStatus(run.kind as RunKind, run.steps);
  const open = run.steps.some((s) => ["PENDING", "RUNNING", "MANUAL"].includes(s.status));
  const justFinished = status !== run.status && !open && (status === "COMPLETE" || status === "PARTIAL");
  if (status !== run.status) {
    await prisma.accessRun.update({ where: { id: runId }, data: { status, finishedAt: open ? null : new Date() } });
  }

  // No Google Workspace account means no "your account is ready" email - but real
  // tool access still just landed, so send a plain welcome instead. Skipped once
  // Workspace is active, since that email already covers the welcome.
  // Tell whoever asked for it that it's finished (bell, not email).
  if (justFinished && !run.dryRun && run.kind === "ONBOARD" && run.startedById) {
    const name = run.user.name?.trim() || run.user.email;
    const how = status === "COMPLETE" ? "is all set up" : "is partly done - some tools need a look";
    await notify([run.startedById], `Tool access for ${name} ${how}.`, { href: `/admin/employees/${run.userId}?run=${runId}#last-run` });
  }

  // Their "your tools" email: every tool from this run and how to get into it,
  // Bitwarden steps included (client, 2026-12-18 - always sent, not held).
  if (justFinished && !run.dryRun && run.kind === "ONBOARD" && run.user.personalEmail) {
    const granted = run.steps.filter((s) => s.action === "GRANT" && s.status === "DONE");
    if (granted.length > 0) {
      const workspaceActive = await prisma.accessGrant.findFirst({
        where: { userId: run.userId, status: "ACTIVE", app: { identity: true } }, select: { id: true },
      });
      const tools: ToolHowTo[] = granted.map((s) => {
        const cfg = parseJsonObject(s.app.config);
        const url = typeof cfg.signInUrl === "string" ? cfg.signInUrl : s.app.key === "claude" ? "https://claude.ai" : null;
        const kind: ToolHowTo["kind"] = s.app.identity || s.app.connector === "google_workspace" ? "workspace"
          : s.app.connector === "bitwarden" ? "vault"
          : s.app.connector === "google_group" ? "group"
          : s.app.connector === "google_login" ? "google"
          : s.app.connector === "manual" ? "manual"
          : "invite";
        return { name: s.app.name, kind, url };
      });
      try {
        await sendOnboardingToolsEmail(
          run.user.personalEmail, run.user.name || run.user.email,
          workspaceActive ? run.user.email : null,
          // Invites (Bitwarden and the tools' own) go to the work inbox once it exists.
          workspaceActive ? run.user.email : run.user.personalEmail,
          tools,
        );
        await audit({ actorEmail: null, action: "access.tools_email_sent", target: run.user.email, meta: { runId, tools: tools.map((t) => t.name), to: run.user.personalEmail } });
      } catch (e) {
        console.error("[access] tools email failed:", e);
      }
    }
  }
  return status;
}

export async function resolveManualStep(stepId: string, outcome: "DONE" | "WAIVED", actor: Actor): Promise<{ ok: boolean; message?: string; runId?: string }> {
  const step = await prisma.accessRunStep.findUnique({
    where: { id: stepId },
    include: { run: { select: { id: true, userId: true, dryRun: true, user: { select: { email: true } } } }, app: { select: { key: true } } },
  });
  if (!step) return { ok: false, message: "Step not found." };
  const allowed = step.status === "MANUAL" || (outcome === "WAIVED" && step.status === "FAILED");
  if (!allowed) return { ok: false, message: "Only open tasks can be marked done, and only open or failed steps can be waived." };
  const now = new Date();
  await prisma.accessRunStep.update({ where: { id: stepId }, data: { status: outcome, finishedAt: now, completedByEmail: actor.email ?? null } });
  if (!step.run.dryRun && outcome === "DONE") {
    await applyToGrant(step.run.userId, step.appId, step.action, { outcome: "done", message: "Marked done by hand" }, now);
  }
  // A waived step mustn't leave the tool looking "in progress" forever (which
  // made the next offboarding ask to remove access that was never given).
  if (!step.run.dryRun && outcome === "WAIVED" && step.action === "GRANT") {
    // Never given: back to "Not granted", so it can be offered again later.
    await prisma.accessGrant.deleteMany({ where: { userId: step.run.userId, appId: step.appId, status: { in: ["PENDING", "PROVISIONING", "MANUAL_PENDING", "FAILED"] } } });
  }
  if (!step.run.dryRun && outcome === "WAIVED" && step.action === "REVOKE") {
    await prisma.accessGrant.updateMany({
      where: { userId: step.run.userId, appId: step.appId },
      data: { status: "REVOKED", revokedAt: now, lastError: `Removal waived by ${actor.email ?? "an admin"}.` },
    });
  }
  await audit({
    actorId: actor.id, actorEmail: actor.email, action: `access.step_${outcome.toLowerCase()}`, target: step.run.user.email,
    meta: { runId: step.run.id, app: step.app.key, action: step.action },
  });
  await settleRun(step.run.id);
  return { ok: true, runId: step.run.id };
}

export async function retryStep(stepId: string, actor: Actor): Promise<{ ok: boolean; message?: string; runId?: string }> {
  const step = await prisma.accessRunStep.findUnique({
    where: { id: stepId },
    include: { run: { select: { id: true, userId: true, dryRun: true, status: true, user: { select: { email: true } } } }, app: { select: { key: true } } },
  });
  if (!step || step.status !== "FAILED") return { ok: false, message: "Only failed steps can be retried." };
  if (step.run.status === "CANCELLED") return { ok: false, message: "That run was cancelled. Start a new one." };
  await prisma.accessRunStep.update({ where: { id: stepId }, data: { status: "PENDING", attempts: 0, error: null } });
  if (!step.run.dryRun && step.action !== "TASK") {
    await prisma.accessGrant.updateMany({
      where: { userId: step.run.userId, appId: step.appId },
      data: { status: step.action === "GRANT" ? "PENDING" : "REVOKING" },
    });
  }
  await prisma.accessRun.update({ where: { id: step.run.id }, data: { status: "RUNNING", finishedAt: null } });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "access.step_retry", target: step.run.user.email, meta: { runId: step.run.id, app: step.app.key } });
  return { ok: true, runId: step.run.id };
}

export async function cancelRun(runId: string, actor: Actor): Promise<{ ok: boolean; message?: string }> {
  const run = await prisma.accessRun.findUnique({
    where: { id: runId },
    select: { id: true, userId: true, dryRun: true, status: true, user: { select: { email: true } }, steps: { select: { id: true, appId: true, action: true, status: true } } },
  });
  if (!run) return { ok: false, message: "Run not found." };
  if (!OPEN_RUN.includes(run.status)) return { ok: false, message: "Only a run in progress can be cancelled." };
  const skipped = run.steps.filter((s) => s.status === "PENDING" || s.status === "MANUAL");
  await prisma.$transaction(async (tx) => {
    await tx.accessRunStep.updateMany({ where: { id: { in: skipped.map((s) => s.id) } }, data: { status: "SKIPPED", finishedAt: new Date() } });
    if (!run.dryRun && run.status !== "AWAITING_APPROVAL") {
      for (const s of skipped) {
        if (s.action === "GRANT") await tx.accessGrant.updateMany({ where: { userId: run.userId, appId: s.appId, status: { in: ["PENDING", "MANUAL_PENDING"] } }, data: { status: "FAILED", lastError: "Cancelled before it ran." } });
        if (s.action === "REVOKE") await tx.accessGrant.updateMany({ where: { userId: run.userId, appId: s.appId, status: { in: ["REVOKING", "MANUAL_REVOKE_PENDING"] } }, data: { status: "REVOKE_FAILED", lastError: "Cancelled before it ran." } });
      }
    }
    await tx.accessRun.update({ where: { id: run.id }, data: { status: "CANCELLED", finishedAt: new Date() } });
  });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "access.run_cancel", target: run.user.email, meta: { runId: run.id, skipped: skipped.length } });
  return { ok: true };
}

/** Shows a one-time secret exactly once: it is cleared in the same statement that checks it is still there. */
export async function revealSecret(stepId: string, actor: Actor): Promise<{ ok: boolean; secret?: string; message?: string }> {
  const step = await prisma.accessRunStep.findUnique({
    where: { id: stepId },
    select: { secretOnce: true, runId: true, app: { select: { key: true } }, run: { select: { user: { select: { email: true } } } } },
  });
  if (!step?.secretOnce) return { ok: false, message: "Already revealed, or there wasn't one." };
  const cleared = await prisma.accessRunStep.updateMany({ where: { id: stepId, secretOnce: step.secretOnce }, data: { secretOnce: null } });
  if (cleared.count === 0) return { ok: false, message: "Already revealed." };
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "access.secret_revealed", target: step.run.user.email, meta: { runId: step.runId, app: step.app.key } });
  return { ok: true, secret: decryptField(step.secretOnce) };
}

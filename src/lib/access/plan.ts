// What a run would do, and how far a run has got. Pure functions over plain
// rows, so the rules are tested without a database.
import type { GrantStatus, RunKind, RunStatus, StepAction } from "./types";
import { levelList } from "./types";

export type PlanApp = {
  id: string; key: string; name: string; connector: string; identity: boolean;
  enabled: boolean; sortOrder: number; ownerEmail: string | null; levels: string;
};
/** reason: why it is required, when not simply "in job role" (e.g. added for this person). */
export type PlanAssignment = { appId: string; level: string; params: string; reason?: string };
export type PlanGrant = { appId: string; status: string; level: string; params: string };
export type PlannedStep = {
  appId: string; action: StepAction; phase: number; position: number; level: string;
  params: string; taskTitle: string | null; ownerEmail: string | null; reason: string; required: boolean;
};
export type StepLite = { id: string; phase: number; position: number; status: string };

/** Grants that are, or may still be, live in the tool. */
export const LIVE_GRANT_STATUSES: GrantStatus[] = [
  "PENDING", "PROVISIONING", "ACTIVE", "MANUAL_PENDING", "REVOKING", "REVOKE_FAILED", "MANUAL_REVOKE_PENDING",
];

const human = (s: string) => s.toLowerCase().replace(/_/g, " ");
const ordered = (apps: PlanApp[]) => [...apps].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));

/**
 * Onboarding offers every enabled catalog app as a candidate step, not only
 * the ones in the person's job role: the job role's apps are pre-checked
 * (required) and everything else is listed too, unchecked, so HR can tick on
 * a tool by hand ahead of the job-role matrix being filled in per team. An
 * app already active at the level the role calls for is left out entirely.
 * The identity app goes first, alone.
 */
export function planOnboard(apps: PlanApp[], assignments: PlanAssignment[], grants: PlanGrant[]): PlannedStep[] {
  const byApp = new Map(assignments.map((a) => [a.appId, a]));
  const grantBy = new Map(grants.map((g) => [g.appId, g]));
  const steps: PlannedStep[] = [];
  ordered(apps).forEach((app, i) => {
    if (!app.enabled) return;
    const a = byApp.get(app.id);
    const g = grantBy.get(app.id);
    if (a) {
      if (g && g.status === "ACTIVE" && g.level === a.level) return;
      steps.push({
        appId: app.id, action: "GRANT", phase: app.identity ? 1 : 2, position: i, level: a.level, params: a.params,
        taskTitle: null, ownerEmail: app.ownerEmail, reason: g ? `currently ${human(g.status)}` : a.reason ?? "in job role", required: true,
      });
    } else {
      if (g && g.status === "ACTIVE") return;
      const level = levelList(app.levels)[0] ?? "member";
      steps.push({
        appId: app.id, action: "GRANT", phase: app.identity ? 1 : 2, position: i, level, params: "{}",
        taskTitle: null, ownerEmail: app.ownerEmail, reason: "tick to give access", required: false,
      });
    }
  });
  return steps;
}

/**
 * Offboarding revokes every grant that is or may be live: identity first
 * (suspending Google ends SSO sessions everywhere), then the rest, then a
 * password-rotation task for the password manager, because a shared password
 * someone already knows survives losing the collection. Disabled apps are
 * still revoked: access shouldn't outlive a catalog change.
 */
export function planOffboard(apps: PlanApp[], grants: PlanGrant[]): PlannedStep[] {
  const grantBy = new Map(grants.map((g) => [g.appId, g]));
  const steps: PlannedStep[] = [];
  const shared: { app: PlanApp; i: number; g: PlanGrant }[] = [];
  ordered(apps).forEach((app, i) => {
    const g = grantBy.get(app.id);
    if (!g || !LIVE_GRANT_STATUSES.includes(g.status as GrantStatus)) return;
    steps.push({
      appId: app.id, action: "REVOKE", phase: app.identity ? 1 : 2, position: i, level: g.level, params: g.params,
      taskTitle: null, ownerEmail: app.ownerEmail, reason: `currently ${human(g.status)}`, required: true,
    });
    if (app.connector === "bitwarden") shared.push({ app, i, g });
  });
  // One follow-up for all of them, not one per tool: a single "rotate these" checklist.
  if (shared.length) {
    const first = shared[0];
    const names = shared.map((s) => s.app.name);
    steps.push({
      appId: first.app.id, action: "TASK", phase: 3, position: first.i, level: first.g.level, params: first.g.params,
      taskTitle: shared.length === 1
        ? `Rotate the shared passwords in the ${names[0]} collection this person could open`
        : `Rotate the shared passwords this person could open in Bitwarden: ${names.join(", ")}`,
      ownerEmail: first.app.ownerEmail, reason: "shared credentials outlive collection access", required: true,
    });
  }
  return steps;
}

/**
 * The next step to run, or null. Phases run in order. A phase with a step
 * still RUNNING holds the next one back; on onboarding, so does a failure
 * (tools behind Google SSO can't work without the Google account).
 * Offboarding presses on regardless. Manual tasks never hold anything back.
 */
export function nextRunnable(kind: RunKind, steps: StepLite[]): StepLite | null {
  const phases = Array.from(new Set(steps.map((s) => s.phase))).sort((a, b) => a - b);
  for (const p of phases) {
    const inPhase = steps.filter((s) => s.phase === p).sort((a, b) => a.position - b.position);
    const pending = inPhase.find((s) => s.status === "PENDING");
    if (pending) return pending;
    if (inPhase.some((s) => s.status === "RUNNING")) return null;
    if (kind === "ONBOARD" && inPhase.some((s) => s.status === "FAILED")) return null;
  }
  return null;
}

export function deriveRunStatus(kind: RunKind, steps: StepLite[]): RunStatus {
  if (steps.some((s) => s.status === "RUNNING")) return "RUNNING";
  const pending = steps.some((s) => s.status === "PENDING");
  if (pending && nextRunnable(kind, steps)) return "RUNNING";
  if (pending) return "FAILED"; // blocked behind a failed identity phase
  const failed = steps.filter((s) => s.status === "FAILED").length;
  if (steps.some((s) => s.status === "MANUAL")) return failed ? "PARTIAL" : "WAITING";
  if (failed === 0) return "COMPLETE";
  return failed === steps.length ? "FAILED" : "PARTIAL";
}

export type StageInput = { status: string; jobRoleId: string | null; backgroundCheckAt: Date | null; agreementSignedAt: Date | null };
export type Stage = "PRE_JOINING" | "READY" | "ONBOARDED" | "ACCESS_LEFT" | "EXITED";

export function stageOf(u: StageInput, grants: { status: string }[]): Stage {
  const live = grants.some((g) => LIVE_GRANT_STATUSES.includes(g.status as GrantStatus));
  if (u.status === "EXITED") return live ? "ACCESS_LEFT" : "EXITED";
  if (grants.some((g) => g.status === "ACTIVE")) return "ONBOARDED";
  if (u.backgroundCheckAt && u.agreementSignedAt) return "READY";
  return "PRE_JOINING";
}

/** Why Onboard is locked, in the order HR should fix things. Empty = ready. */
export function onboardBlockers(u: StageInput & { role: { name: string } }): string[] {
  const out: string[] = [];
  if (u.role.name === "SUPER_ADMIN") out.push("The Super Admin account isn't provisioned.");
  if (u.status !== "ACTIVE") out.push("They're marked as exited.");
  if (!u.backgroundCheckAt) out.push("Mark the background check complete.");
  if (!u.agreementSignedAt) out.push("Mark the employment agreement signed.");
  return out;
}

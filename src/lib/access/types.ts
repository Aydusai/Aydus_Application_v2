// Shared shapes for the access-provisioning module. Pure: safe to import from
// client components and tests (no prisma, no next/*).

export const CONNECTOR_KEYS = ["mock", "manual", "google_workspace", "google_group", "scim", "bitwarden", "sideshift", "instantly", "google_login"] as const;
export type ConnectorKey = (typeof CONNECTOR_KEYS)[number];

export const CONNECTOR_LABELS: Record<ConnectorKey, string> = {
  mock: "Sandbox (simulated)",
  manual: "Manual task",
  google_workspace: "Google Workspace account",
  google_group: "Google Groups",
  scim: "SCIM 2.0",
  bitwarden: "Bitwarden collections",
  sideshift: "SideShift team (OAuth)",
  instantly: "Instantly workspace",
  google_login: "Sign in with Google (no API)",
};

export const CONNECTOR_HELP: Record<ConnectorKey, string> = {
  mock: 'Simulates a tool. Config: {"mockIssuesPassword": true} issues a one-time password; {"mockFail": "grant"|"revoke"|"always"} fails; {"mockFlaky": true} fails once, then succeeds on retry.',
  manual: "No API: the run creates a task for the owner email. Config: {}.",
  google_workspace: 'Creates / suspends the Google account (Directory API). Config: {"orgUnitPath": "/Sandbox"}. Credentials come from GOOGLE_* env vars.',
  google_group: 'Adds / removes group membership. Set {"groups": ["all-staff@yourdomain"]} on the app or per job role. Optional "afterGrantNotice" / "afterRevokeNotice" (use {name}) bell the owner afterwards.',
  scim: 'Any SCIM 2.0 tool (Slack, Notion...). Config: {"baseUrlEnv": "SLACK_SCIM_URL", "tokenEnv": "SLACK_SCIM_TOKEN", "revokeMode": "deactivate"|"delete"}.',
  bitwarden: 'Invites to / removes from the organization with collections. Set {"collections": ["<collection id>"]} per job role. Offboarding adds a password-rotation task.',
  sideshift: 'sideshift.app Platform API (creator/campaign marketing, not the crypto exchange). ctx.level maps to Owner/Admin/Employee; params.permissions passes through to their permissions object. Credentials come from a scoped SIDESHIFT_API_KEY (x-api-key), not OAuth.',
  instantly: "Instantly.ai API v2 workspace members. ctx.level maps to admin/editor/view. Needs the Hypergrowth plan or higher (402 otherwise). Credentials come from INSTANTLY_API_KEY (bearer).",
  google_login: 'For tools with no provisioning API but "Continue with Google" (Apollo, spyglass.so, Tally Forms, railway.com, CLAY, Apify, Framer, Papermark, app.inboxkit.com, Wispr Flow). No real grant/revoke call: the account self-provisions on first Google sign-in, and dies when Google Workspace is suspended. Config: {"signInUrl": "https://..."}. The admin must separately restrict that tool\'s Google sign-in to your Workspace domain, in the tool\'s own settings.',
};

export const TIERS = ["A", "B", "C"] as const;
export type Tier = (typeof TIERS)[number];
export const TIER_LABELS: Record<Tier, string> = { A: "A · Automatic (Google)", B: "B · Admin API", C: "C · Manual" };

export type RunKind = "ONBOARD" | "OFFBOARD";
export type RunStatus = "AWAITING_APPROVAL" | "RUNNING" | "WAITING" | "COMPLETE" | "PARTIAL" | "FAILED" | "CANCELLED" | "REJECTED";
export type StepAction = "GRANT" | "REVOKE" | "TASK";
export type StepStatus = "PENDING" | "RUNNING" | "DONE" | "MANUAL" | "FAILED" | "SKIPPED" | "WAIVED";
export type GrantStatus =
  | "PENDING" | "PROVISIONING" | "ACTIVE" | "MANUAL_PENDING" | "FAILED"
  | "REVOKING" | "REVOKED" | "MANUAL_REVOKE_PENDING" | "REVOKE_FAILED";

export const MAX_ATTEMPTS = 3;
export const PHASE_LABEL: Record<number, string> = { 1: "Identity", 2: "Tools", 3: "Follow-ups" };

export type ConnectorPerson = {
  id: string;
  email: string;
  name: string;
  givenName: string;
  familyName: string;
  personalEmail: string | null;
  /** False once the identity app (Google Workspace) was never granted, or is no longer
   * active - `email` is then just a record on file, not a real, checkable mailbox.
   * Defaults true when omitted, so existing callers/tests don't have to set it. */
  workEmailActive?: boolean;
};
export type ConnectorApp = { id: string; key: string; name: string; config: Record<string, unknown>; ownerEmail: string | null };
export type ConnectorContext = {
  person: ConnectorPerson;
  app: ConnectorApp;
  level: string;
  params: Record<string, unknown>;
  dryRun: boolean;
  /** What a previous grant stored (account id, group list...), if any. */
  externalId: string | null;
  /** 1 on the first try. */
  attempt: number;
};
export type ConnectorResult =
  | { outcome: "done"; externalId?: string | null; message: string; secretOnce?: string }
  | { outcome: "manual"; message: string }
  | { outcome: "failed"; message: string };

export interface Connector {
  key: ConnectorKey;
  /** True when it reaches a real third-party API. */
  live: boolean;
  grant(ctx: ConnectorContext): Promise<ConnectorResult>;
  revoke(ctx: ConnectorContext): Promise<ConnectorResult>;
}

/** Thrown for timeouts, 429s and 5xx: the engine puts the step back in the queue. */
export class RetryableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RetryableError";
  }
}

export type PreviewStep = {
  appId: string;
  appName: string;
  action: StepAction;
  phase: number;
  level: string;
  reason: string;
  taskTitle: string | null;
  required: boolean;
};

export function parseJsonObject(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const v: unknown = JSON.parse(raw);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function isJsonObject(raw: string): boolean {
  try {
    const v: unknown = JSON.parse(raw);
    return !!v && typeof v === "object" && !Array.isArray(v);
  } catch {
    return false;
  }
}

/** Config and params must never hold secrets: a key that looks like one is refused unless it names an env var (…Env). */
export function secretLookingKey(raw: string): string | null {
  const obj = parseJsonObject(raw);
  for (const k of Object.keys(obj)) {
    if (/(token|secret|password|apikey|api_key|privatekey)/i.test(k) && !/Env$/.test(k) && k !== "mockIssuesPassword") return k;
  }
  return null;
}

export function splitName(name: string | null | undefined, email: string): { givenName: string; familyName: string } {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { givenName: email.split("@")[0], familyName: "-" };
  if (parts.length === 1) return { givenName: parts[0], familyName: "-" };
  return { givenName: parts.slice(0, -1).join(" "), familyName: parts[parts.length - 1] };
}

export function levelList(levels: string): string[] {
  return Array.from(new Set(levels.split(",").map((l) => l.trim().toLowerCase().replace(/[^a-z0-9_]/g, "")).filter(Boolean)));
}

/** "24 Oct 2026, 3:05 pm" in India time. Usable from server and client components. */
export function fmtWhen(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
}

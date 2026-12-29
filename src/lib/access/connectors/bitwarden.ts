// Bitwarden Public API (organization API key). VERIFY request shapes against
// https://bitwarden.com/help/api/ before setting ACCESS_LIVE_CONNECTORS=1.
import type { Connector, ConnectorContext } from "../types";
import { callApi, apiError } from "../http";
import { liveConnectorsEnabled, LIVE_OFF_MESSAGE } from "../env";

let cache: { token: string; exp: number } | null = null;
const api = () => (process.env.BITWARDEN_API_URL ?? "https://api.bitwarden.com").replace(/\/+$/, "");
const identity = () => (process.env.BITWARDEN_IDENTITY_URL ?? "https://identity.bitwarden.com").replace(/\/+$/, "");
const USER_TYPE = 2; // Bitwarden member type "User"

async function token(): Promise<string> {
  if (cache && cache.exp > Date.now() + 60_000) return cache.token;
  const res = await callApi(`${identity()}/connect/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      scope: "api.organization",
      client_id: process.env.BITWARDEN_CLIENT_ID ?? "",
      client_secret: process.env.BITWARDEN_CLIENT_SECRET ?? "",
    }).toString(),
  });
  const j = res.json as { access_token?: string; expires_in?: number } | null;
  if (res.status !== 200 || !j?.access_token) throw new Error(`Bitwarden token: ${apiError(res.json, res.status)}`);
  cache = { token: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 };
  return j.access_token;
}

function collectionsFrom(raw: unknown): { id: string; readOnly: boolean }[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((c) =>
    typeof c === "string"
      ? { id: c, readOnly: true }
      : { id: String((c as { id?: unknown }).id ?? ""), readOnly: (c as { readOnly?: unknown }).readOnly !== false },
  ).filter((c) => c.id);
}

function collectionsOf(ctx: ConnectorContext): { id: string; readOnly: boolean }[] {
  return collectionsFrom(ctx.params.collections ?? ctx.app.config.collections);
}

/** Which collection id(s) a job role's config means for this app - same shape the
 * grant step reads, exposed so the reconciler can check them without a run. */
export function collectionIdsFromConfig(config: Record<string, unknown>): string[] {
  return collectionsFrom(config.collections).map((c) => c.id);
}

async function findMember(h: Record<string, string>, email: string): Promise<{ id: string } | null> {
  const res = await callApi(`${api()}/public/members`, { headers: h });
  if (res.status !== 200) throw new Error(`List members: ${apiError(res.json, res.status)}`);
  const data = (res.json as { data?: { id: string; email?: string }[] } | null)?.data ?? [];
  return data.find((m) => m.email?.toLowerCase() === email.toLowerCase()) ?? null;
}

/** Full member record, including the collections they already have. */
async function getMember(h: Record<string, string>, id: string): Promise<{ id: string; collections: { id: string; readOnly: boolean }[] } | null> {
  const res = await callApi(`${api()}/public/members/${id}`, { headers: h });
  if (res.status === 404) return null;
  if (res.status !== 200) throw new Error(`Get member: ${apiError(res.json, res.status)}`);
  const j = res.json as { id: string; collections?: { id: string; readOnly?: boolean }[] } | null;
  if (!j) return null;
  return { id: j.id, collections: (j.collections ?? []).map((c) => ({ id: c.id, readOnly: c.readOnly !== false })) };
}

/** Union by collection id: each tool's grant only adds its own collection, never drops ones already held for other tools. */
function mergeCollections(
  existing: { id: string; readOnly: boolean }[],
  add: { id: string; readOnly: boolean }[],
): { id: string; readOnly: boolean }[] {
  const map = new Map(existing.map((c) => [c.id, c]));
  for (const c of add) map.set(c.id, c);
  return [...map.values()];
}

/** Their work email if it's a real, checkable mailbox; their personal one otherwise
 * (no Google Workspace account was ever granted, so nothing would ever arrive). */
function inviteEmail(ctx: ConnectorContext): string {
  if (ctx.person.workEmailActive === false) return ctx.person.personalEmail ?? ctx.person.email;
  return ctx.person.email;
}

/**
 * Best-effort drift check for the reconciler: the collections this email
 * actually holds in the live org right now, straight from Bitwarden - not
 * what our own database last recorded. Null means "couldn't tell" (API down,
 * not configured): the caller should leave existing grants alone rather than
 * guess. An empty set is a real answer: they're not a member at all anymore.
 */
export async function liveCollectionsFor(email: string): Promise<Set<string> | null> {
  if (!liveConnectorsEnabled() || !process.env.BITWARDEN_CLIENT_ID || !process.env.BITWARDEN_CLIENT_SECRET) return null;
  try {
    const h = { Authorization: `Bearer ${await token()}`, "Content-Type": "application/json" };
    const member = await findMember(h, email);
    if (!member) return new Set();
    const full = await getMember(h, member.id);
    return new Set((full?.collections ?? []).map((c) => c.id));
  } catch {
    return null;
  }
}

function blocked(ctx: ConnectorContext) {
  if (!liveConnectorsEnabled()) return { outcome: "failed" as const, message: LIVE_OFF_MESSAGE };
  if (!process.env.BITWARDEN_CLIENT_ID || !process.env.BITWARDEN_CLIENT_SECRET) {
    return { outcome: "failed" as const, message: `${ctx.app.name} isn't configured (BITWARDEN_CLIENT_ID / BITWARDEN_CLIENT_SECRET).` };
  }
  return null;
}

// Bitwarden has no "add one collection" call: a grant reads the member's
// collections, merges its own in and writes the whole list back. Two tools
// granted at the same moment would each write their own version and the
// second would drop the first's collection (seen 2026-12-17: 6 of 17 lost).
// So changes for one person run one at a time, and each write is checked
// and retried until every collection it added is really there.
const queues = new Map<string, Promise<unknown>>();
function oneAtATime<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = queues.get(key) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  queues.set(key, next);
  next.finally(() => { if (queues.get(key) === next) queues.delete(key); }).catch(() => {});
  return next;
}

/** Tools without SSO/SCIM: access is a password-manager collection, granted by role. */
export const bitwardenConnector: Connector = {
  key: "bitwarden",
  live: true,
  async grant(ctx) {
    const cols = collectionsOf(ctx);
    const email = inviteEmail(ctx);
    if (ctx.dryRun) return { outcome: "done", message: `Would invite ${email} to ${cols.length} collection(s).` };
    const stop = blocked(ctx);
    if (stop) return stop;
    if (cols.length === 0) return { outcome: "failed", message: 'No collections set: add {"collections": [...]} on the job role.' };
    return oneAtATime(email.toLowerCase(), () => grantNow(ctx, email, cols));
  },
  async revoke(ctx) {
    const email = inviteEmail(ctx);
    if (ctx.dryRun) return { outcome: "done", message: `Would remove ${email} from the organization.` };
    const stop = blocked(ctx);
    if (stop) return stop;
    return oneAtATime(email.toLowerCase(), () => revokeNow(ctx, email));
  },
};

async function grantNow(ctx: ConnectorContext, email: string, cols: { id: string; readOnly: boolean }[]) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await grantOnce(ctx, email, cols);
    if (r.outcome !== "done" || !r.externalId) return r;
    // Read back: another process (or a person in the admin console) may have written in between.
    const h = { Authorization: `Bearer ${await token()}`, "Content-Type": "application/json" };
    const now = new Set(((await getMember(h, r.externalId))?.collections ?? []).map((c) => c.id));
    if (cols.every((c) => now.has(c.id))) return r;
  }
  return { outcome: "failed" as const, message: "Bitwarden kept dropping this collection after saving it. Retry this step." };
}

async function grantOnce(ctx: ConnectorContext, email: string, cols: { id: string; readOnly: boolean }[]) {
  {
    const h = { Authorization: `Bearer ${await token()}`, "Content-Type": "application/json" };
    const existing = await findMember(h, email);
    // Each tool only grants its own collection(s): merge into whatever they already hold from other
    // tools, so onboarding Sephora after GoDaddy doesn't strip the GoDaddy collection back off.
    const merged = existing ? mergeCollections((await getMember(h, existing.id))?.collections ?? [], cols) : cols;
    const res = existing
      ? await callApi(`${api()}/public/members/${existing.id}`, { method: "PUT", headers: h, body: JSON.stringify({ type: USER_TYPE, collections: merged }) })
      : await callApi(`${api()}/public/members`, {
          method: "POST",
          headers: h,
          body: JSON.stringify({ type: USER_TYPE, email, externalId: ctx.person.id, collections: merged }),
        });
    if (res.status >= 300) return { outcome: "failed" as const, message: `${existing ? "Update" : "Invite"}: ${apiError(res.json, res.status)}` };
    const id = existing?.id ?? (res.json as { id?: string } | null)?.id ?? null;
    return { outcome: "done" as const, externalId: id, message: `${existing ? "Updated" : "Invited"}: now in ${merged.length} collection(s) (added ${cols.length} for ${ctx.app.name}). They accept the invite from their email.` };
  }
}

async function revokeNow(ctx: ConnectorContext, email: string) {
  {
    const h = { Authorization: `Bearer ${await token()}`, "Content-Type": "application/json" };
    const id = ctx.externalId ?? (await findMember(h, email))?.id;
    if (!id) return { outcome: "done" as const, message: "Not a member - nothing to remove." };
    const res = await callApi(`${api()}/public/members/${id}`, { method: "DELETE", headers: h });
    if (res.status === 404) return { outcome: "done" as const, externalId: id, message: "Already removed." };
    if (res.status >= 300) return { outcome: "failed" as const, message: `Remove: ${apiError(res.json, res.status)}` };
    return { outcome: "done" as const, externalId: id, message: "Removed from the organization." };
  }
}

/** Whether a collection id exists in the organization. Null: couldn't tell (not configured, API down). */
export async function collectionExists(id: string): Promise<boolean | null> {
  if (!process.env.BITWARDEN_CLIENT_ID || !process.env.BITWARDEN_CLIENT_SECRET) return null;
  try {
    const h = { Authorization: `Bearer ${await token()}`, "Content-Type": "application/json" };
    const res = await callApi(`${api()}/public/collections/${encodeURIComponent(id)}`, { headers: h });
    if (res.status === 200) return true;
    if (res.status === 404 || res.status === 400) return false;
    return null;
  } catch {
    return null;
  }
}

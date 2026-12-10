// Instantly.ai API v2 — workspace members. Needs their Hypergrowth plan or
// higher (lower tiers return 402 on these endpoints). VERIFY request shapes
// against https://developer.instantly.ai/api-reference/workspacemember
// before setting ACCESS_LIVE_CONNECTORS=1.
import type { Connector, ConnectorContext } from "../types";
import { callApi, apiError } from "../http";
import { liveConnectorsEnabled, LIVE_OFF_MESSAGE } from "../env";

const ROLES = ["admin", "editor", "view"] as const;
type Role = (typeof ROLES)[number];

const api = () => (process.env.INSTANTLY_API_URL ?? "https://api.instantly.ai/api/v2").replace(/\/+$/, "");
const headers = () => ({ Authorization: `Bearer ${process.env.INSTANTLY_API_KEY ?? ""}`, "Content-Type": "application/json" });

/** "owner" can't be granted through the API; anything unrecognized falls back to the least access. */
function roleOf(level: string): Role {
  const low = level.toLowerCase();
  return (ROLES as readonly string[]).includes(low) ? (low as Role) : "view";
}

type Member = { id: string; email: string };

async function findMember(h: Record<string, string>, email: string): Promise<Member | null> {
  const res = await callApi(`${api()}/workspace-members?search=${encodeURIComponent(email)}&limit=50`, { headers: h });
  if (res.status !== 200) throw new Error(`List members: ${apiError(res.json, res.status)}`);
  const items = (res.json as { items?: { id: string; email?: string }[] } | null)?.items ?? [];
  const m = items.find((i) => i.email?.toLowerCase() === email.toLowerCase());
  return m ? { id: m.id, email: m.email! } : null;
}

function blocked(ctx: ConnectorContext) {
  if (!liveConnectorsEnabled()) return { outcome: "failed" as const, message: LIVE_OFF_MESSAGE };
  if (!process.env.INSTANTLY_API_KEY) {
    return { outcome: "failed" as const, message: `${ctx.app.name} isn't configured (INSTANTLY_API_KEY).` };
  }
  return null;
}

/** Workspace-member invite/remove. Requires the Hypergrowth plan or higher (402 otherwise). */
export const instantlyConnector: Connector = {
  key: "instantly",
  live: true,
  async grant(ctx) {
    const role = roleOf(ctx.level);
    if (ctx.dryRun) return { outcome: "done", message: `Would invite ${ctx.person.email} to Instantly as ${role}.` };
    const stop = blocked(ctx);
    if (stop) return stop;
    const h = headers();
    const existing = await findMember(h, ctx.person.email);
    if (existing) {
      const res = await callApi(`${api()}/workspace-members/${existing.id}`, { method: "PATCH", headers: h, body: JSON.stringify({ role }) });
      if (res.status >= 300) return { outcome: "failed", message: `Update: ${apiError(res.json, res.status)}` };
      return { outcome: "done", externalId: existing.id, message: `Updated: role ${role}.` };
    }
    const res = await callApi(`${api()}/workspace-members`, { method: "POST", headers: h, body: JSON.stringify({ email: ctx.person.email, role }) });
    if (res.status >= 300) return { outcome: "failed", message: `Invite: ${apiError(res.json, res.status)}` };
    const j = res.json as { id?: string } | null;
    return { outcome: "done", externalId: j?.id ?? null, message: `Invited as ${role}. They accept the invite from their email.` };
  },
  async revoke(ctx) {
    if (ctx.dryRun) return { outcome: "done", message: `Would remove ${ctx.person.email} from Instantly.` };
    const stop = blocked(ctx);
    if (stop) return stop;
    const h = headers();
    const id = ctx.externalId ?? (await findMember(h, ctx.person.email))?.id;
    if (!id) return { outcome: "done", message: "Not a member - nothing to remove." };
    const res = await callApi(`${api()}/workspace-members/${id}`, { method: "DELETE", headers: h });
    if (res.status === 404) return { outcome: "done", externalId: id, message: "Already removed." };
    if (res.status >= 300) return { outcome: "failed", message: `Remove: ${apiError(res.json, res.status)}` };
    return { outcome: "done", externalId: id, message: "Removed from the workspace." };
  },
};

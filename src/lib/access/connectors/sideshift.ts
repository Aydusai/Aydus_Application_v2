// SideShift (sideshift.app) Platform API — the creator/campaign marketing platform,
// not the sideshift.ai crypto exchange. Self-use: a scoped Platform API key
// (Settings -> Platform API & MCP -> API keys, scopes team:read + team:write),
// sent as x-api-key. No OAuth here: that's only for a product that connects
// OTHER SideShift companies, which this isn't. VERIFY against
// https://docs.sideshift.app/platform/oauth/team before setting ACCESS_LIVE_CONNECTORS=1.
import type { Connector, ConnectorContext } from "../types";
import { callApi, apiError } from "../http";
import { liveConnectorsEnabled, LIVE_OFF_MESSAGE } from "../env";

const ROLES = ["Owner", "Admin", "Employee"] as const;
type Role = (typeof ROLES)[number];

const api = () => (process.env.SIDESHIFT_API_URL ?? "https://app.sideshift.app/api/oauth/v1").replace(/\/+$/, "");
const headers = () => ({ "x-api-key": process.env.SIDESHIFT_API_KEY ?? "", "Content-Type": "application/json" });

/** ctx.level maps to a SideShift role; anything unrecognized falls back to the least access. */
function roleOf(level: string): Role {
  const cap = level.charAt(0).toUpperCase() + level.slice(1).toLowerCase();
  return (ROLES as readonly string[]).includes(cap) ? (cap as Role) : "Employee";
}

type Member = { userId: string; email: string };

async function findMember(h: Record<string, string>, email: string): Promise<Member | null> {
  const res = await callApi(`${api()}/team`, { headers: h });
  if (res.status !== 200) throw new Error(`List team: ${apiError(res.json, res.status)}`);
  const data = (res.json as { data?: { userId: string; email?: string }[] } | null)?.data ?? [];
  const m = data.find((d) => d.email?.toLowerCase() === email.toLowerCase());
  return m ? { userId: m.userId, email: m.email! } : null;
}

function blocked(ctx: ConnectorContext) {
  if (!liveConnectorsEnabled()) return { outcome: "failed" as const, message: LIVE_OFF_MESSAGE };
  if (!process.env.SIDESHIFT_API_KEY) {
    return { outcome: "failed" as const, message: `${ctx.app.name} isn't configured (SIDESHIFT_API_KEY).` };
  }
  return null;
}

/**
 * Not a member: they may still hold an unaccepted invite. SideShift's API has no
 * way to cancel one, so it becomes a task for a person instead of a silent "done".
 */
async function pendingInviteCheck(h: Record<string, string>, email: string) {
  const res = await callApi(`${api()}/team/invites`, { headers: h });
  const invites = res.status === 200 ? ((res.json as { data?: { email?: string; status?: string }[] } | null)?.data ?? []) : [];
  const pending = invites.some((i) => i.email?.toLowerCase() === email.toLowerCase() && (i.status ?? "pending") === "pending");
  if (pending) return { outcome: "manual" as const, message: `${email} never accepted their SideShift invite. Cancel it in SideShift (Settings, Team, pending invites) - SideShift's API can't.` };
  return { outcome: "done" as const, message: "Not a member - nothing to remove." };
}

/** The creator/campaign marketing platform (not the sideshift.ai crypto exchange). Real API, no shared password. */
export const sideshiftConnector: Connector = {
  key: "sideshift",
  live: true,
  async grant(ctx) {
    const role = roleOf(ctx.level);
    if (ctx.dryRun) return { outcome: "done", message: `Would invite ${ctx.person.email} to SideShift as ${role}.` };
    const stop = blocked(ctx);
    if (stop) return stop;
    const h = headers();
    const existing = await findMember(h, ctx.person.email);
    if (existing) {
      const res = await callApi(`${api()}/team/members/permissions`, {
        method: "POST",
        headers: h,
        body: JSON.stringify({ memberUserId: existing.userId, role, permissions: ctx.params.permissions }),
      });
      if (res.status >= 300) return { outcome: "failed", message: `Update: ${apiError(res.json, res.status)}` };
      return { outcome: "done", externalId: existing.userId, message: `Updated: role ${role}.` };
    }
    const res = await callApi(`${api()}/team/invites`, {
      method: "POST",
      headers: h,
      // No `code`: SideShift generates the invite code itself (it rejects one we make).
      body: JSON.stringify({ email: ctx.person.email, role, permissions: ctx.params.permissions }),
    });
    if (res.status >= 300) return { outcome: "failed", message: `Invite: ${apiError(res.json, res.status)}` };
    const j = res.json as { data?: { inviteId?: string; invite?: { id?: string; code?: string } }; invite?: { id?: string; code?: string } } | null;
    const inviteId = j?.data?.inviteId ?? j?.data?.invite?.id ?? j?.invite?.id ?? null;
    return { outcome: "done", externalId: inviteId, message: `Invited as ${role}. They accept the invite from their email.` };
  },
  async revoke(ctx) {
    if (ctx.dryRun) return { outcome: "done", message: `Would remove ${ctx.person.email} from SideShift.` };
    const stop = blocked(ctx);
    if (stop) return stop;
    const h = headers();
    const res = await callApi(`${api()}/team/members`, { method: "DELETE", headers: h, body: JSON.stringify({ memberEmail: ctx.person.email }) });
    if (res.status === 404) return pendingInviteCheck(h, ctx.person.email);
    if (res.status >= 300) return { outcome: "failed", message: `Remove: ${apiError(res.json, res.status)}` };
    return { outcome: "done", message: "Removed from the team." };
  },
};

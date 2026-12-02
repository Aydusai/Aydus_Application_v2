import type { Connector, ConnectorContext } from "../types";
import { callApi, apiError } from "../http";
import { liveConnectorsEnabled, LIVE_OFF_MESSAGE } from "../env";

const CORE = "urn:ietf:params:scim:schemas:core:2.0:User";
const PATCH_OP = "urn:ietf:params:scim:api:messages:2.0:PatchOp";

function settings(ctx: ConnectorContext) {
  const c = ctx.app.config as { baseUrlEnv?: string; tokenEnv?: string; revokeMode?: string };
  return {
    base: (c.baseUrlEnv ? process.env[c.baseUrlEnv] : undefined)?.replace(/\/+$/, ""),
    token: c.tokenEnv ? process.env[c.tokenEnv] : undefined,
    revokeMode: c.revokeMode === "delete" ? "delete" : "deactivate",
    names: `${c.baseUrlEnv ?? "baseUrlEnv"} / ${c.tokenEnv ?? "tokenEnv"}`,
  };
}

async function findUser(base: string, h: Record<string, string>, email: string): Promise<{ id: string; active: boolean } | null> {
  const res = await callApi(`${base}/Users?filter=${encodeURIComponent(`userName eq "${email}"`)}`, { headers: h });
  if (res.status !== 200) throw new Error(`Search: ${apiError(res.json, res.status)}`);
  const found = (res.json as { Resources?: { id: string; active?: boolean }[] } | null)?.Resources ?? [];
  return found[0] ? { id: found[0].id, active: found[0].active !== false } : null;
}

/** Generic SCIM 2.0 (RFC 7644): Slack, Notion and others on plans that include SCIM. */
export const scimConnector: Connector = {
  key: "scim",
  live: true,
  async grant(ctx) {
    if (ctx.dryRun) return { outcome: "done", message: `Would provision ${ctx.person.email} in ${ctx.app.name} over SCIM.` };
    if (!liveConnectorsEnabled()) return { outcome: "failed", message: LIVE_OFF_MESSAGE };
    const s = settings(ctx);
    if (!s.base || !s.token) return { outcome: "failed", message: `${ctx.app.name} SCIM isn't configured (${s.names}).` };
    const h = { Authorization: `Bearer ${s.token}`, "Content-Type": "application/scim+json", Accept: "application/scim+json" };
    const existing = await findUser(s.base, h, ctx.person.email);
    if (existing) {
      if (!existing.active) {
        const res = await callApi(`${s.base}/Users/${existing.id}`, {
          method: "PATCH",
          headers: h,
          body: JSON.stringify({ schemas: [PATCH_OP], Operations: [{ op: "replace", path: "active", value: true }] }),
        });
        if (res.status >= 300) return { outcome: "failed", message: `Reactivate: ${apiError(res.json, res.status)}` };
      }
      return { outcome: "done", externalId: existing.id, message: existing.active ? `Already in ${ctx.app.name}.` : `Reactivated in ${ctx.app.name}.` };
    }
    const res = await callApi(`${s.base}/Users`, {
      method: "POST",
      headers: h,
      body: JSON.stringify({
        schemas: [CORE],
        userName: ctx.person.email,
        name: { givenName: ctx.person.givenName, familyName: ctx.person.familyName },
        displayName: ctx.person.name,
        emails: [{ value: ctx.person.email, type: "work", primary: true }],
        active: true,
      }),
    });
    if (res.status === 409) {
      const again = await findUser(s.base, h, ctx.person.email);
      return { outcome: "done", externalId: again?.id ?? null, message: `Already in ${ctx.app.name}.` };
    }
    if (res.status !== 201 && res.status !== 200) return { outcome: "failed", message: `Create: ${apiError(res.json, res.status)}` };
    return { outcome: "done", externalId: (res.json as { id?: string } | null)?.id ?? null, message: `Provisioned in ${ctx.app.name}.` };
  },
  async revoke(ctx) {
    if (ctx.dryRun) return { outcome: "done", message: `Would deactivate ${ctx.person.email} in ${ctx.app.name} over SCIM.` };
    if (!liveConnectorsEnabled()) return { outcome: "failed", message: LIVE_OFF_MESSAGE };
    const s = settings(ctx);
    if (!s.base || !s.token) return { outcome: "failed", message: `${ctx.app.name} SCIM isn't configured (${s.names}).` };
    const h = { Authorization: `Bearer ${s.token}`, "Content-Type": "application/scim+json", Accept: "application/scim+json" };
    const id = ctx.externalId ?? (await findUser(s.base, h, ctx.person.email))?.id;
    if (!id) return { outcome: "done", message: `Not in ${ctx.app.name} - nothing to remove.` };
    const res =
      s.revokeMode === "delete"
        ? await callApi(`${s.base}/Users/${id}`, { method: "DELETE", headers: h })
        : await callApi(`${s.base}/Users/${id}`, {
            method: "PATCH",
            headers: h,
            body: JSON.stringify({ schemas: [PATCH_OP], Operations: [{ op: "replace", path: "active", value: false }] }),
          });
    if (res.status === 404) return { outcome: "done", externalId: id, message: `Already gone from ${ctx.app.name}.` };
    if (res.status >= 300) return { outcome: "failed", message: `Revoke: ${apiError(res.json, res.status)}` };
    return { outcome: "done", externalId: id, message: s.revokeMode === "delete" ? `Removed from ${ctx.app.name}.` : `Deactivated in ${ctx.app.name}.` };
  },
};

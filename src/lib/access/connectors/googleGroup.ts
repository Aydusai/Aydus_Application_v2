import type { Connector, ConnectorContext } from "../types";
import { callApi, apiError } from "../http";
import { DIRECTORY, SCOPES, googleHeaders, googlePrecheck } from "./googleAuth";

function groupsOf(ctx: ConnectorContext): string[] {
  const raw = ctx.params.groups ?? ctx.app.config.groups;
  if (Array.isArray(raw)) return raw.map(String).filter(Boolean);
  return ctx.externalId ? ctx.externalId.split(",").filter(Boolean) : [];
}

/** Role-based Google Groups: the access-bundle layer that SCIM apps assign by. */
export const googleGroupConnector: Connector = {
  key: "google_group",
  live: true,
  async grant(ctx) {
    const groups = groupsOf(ctx);
    if (groups.length === 0) return { outcome: "failed", message: 'No groups set: add {"groups": [...]} on the job role or the app.' };
    if (ctx.dryRun) return { outcome: "done", message: `Would add ${ctx.person.email} to ${groups.join(", ")}.` };
    const stop = googlePrecheck(ctx);
    if (stop) return stop;
    const h = await googleHeaders([SCOPES.member]);
    for (const g of groups) {
      const res = await callApi(`${DIRECTORY}/groups/${encodeURIComponent(g)}/members`, {
        method: "POST",
        headers: h,
        body: JSON.stringify({ email: ctx.person.email, role: "MEMBER" }),
      });
      if (res.status !== 200 && res.status !== 409) return { outcome: "failed", message: `${g}: ${apiError(res.json, res.status)}` };
    }
    return { outcome: "done", externalId: groups.join(","), message: `Member of ${groups.join(", ")}.` };
  },
  async revoke(ctx) {
    const groups = groupsOf(ctx);
    if (ctx.dryRun) return { outcome: "done", message: `Would remove ${ctx.person.email} from ${groups.join(", ") || "their groups"}.` };
    if (groups.length === 0) return { outcome: "done", message: "No groups recorded - nothing to remove." };
    const stop = googlePrecheck(ctx);
    if (stop) return stop;
    const h = await googleHeaders([SCOPES.member]);
    for (const g of groups) {
      const res = await callApi(`${DIRECTORY}/groups/${encodeURIComponent(g)}/members/${encodeURIComponent(ctx.person.email)}`, {
        method: "DELETE",
        headers: h,
      });
      // 400 "memberKey": the Google account was already deleted earlier in this
      // offboarding, and Google drops a deleted account from every group itself.
      const gone = res.status === 404 || (res.status === 400 && /memberKey/i.test(apiError(res.json, res.status)));
      if (res.status !== 204 && res.status !== 200 && !gone) return { outcome: "failed", message: `${g}: ${apiError(res.json, res.status)}` };
    }
    return { outcome: "done", message: `Removed from ${groups.join(", ")}.` };
  },
};

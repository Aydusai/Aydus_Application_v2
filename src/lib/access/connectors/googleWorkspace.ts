import { randomBytes } from "crypto";
import type { Connector, ConnectorContext } from "../types";
import { callApi, apiError } from "../http";
import { DIRECTORY, SCOPES, googleHeaders, googlePrecheck } from "./googleAuth";

const orgUnit = (ctx: ConnectorContext) =>
  String(ctx.params.orgUnitPath ?? ctx.app.config.orgUnitPath ?? process.env.GOOGLE_ORG_UNIT ?? "/");

/**
 * The identity app: creates (or reactivates) the Google account. Offboarding
 * keeps the account and its data (Drive, mail) for the company: it suspends
 * it, signs it out everywhere, revokes app tokens, sets a random password the
 * person never sees and clears their recovery email/phone, so they can't get
 * back in. An admin can reset the password in Google Admin to reach the data.
 */
export const googleWorkspaceConnector: Connector = {
  key: "google_workspace",
  live: true,
  async grant(ctx) {
    if (ctx.dryRun) return { outcome: "done", message: `Would create or reactivate ${ctx.person.email} in ${orgUnit(ctx)}.` };
    const stop = googlePrecheck(ctx);
    if (stop) return stop;
    const h = await googleHeaders([SCOPES.user]);
    const key = encodeURIComponent(ctx.person.email);
    const found = await callApi(`${DIRECTORY}/users/${key}`, { headers: h });
    if (found.status === 200) {
      const u = found.json as { id: string; suspended?: boolean };
      if (u.suspended) {
        const res = await callApi(`${DIRECTORY}/users/${key}`, { method: "PATCH", headers: h, body: JSON.stringify({ suspended: false }) });
        if (res.status !== 200) return { outcome: "failed", message: `Reactivate: ${apiError(res.json, res.status)}` };
        return { outcome: "done", externalId: u.id, message: `Reactivated ${ctx.person.email}.` };
      }
      return { outcome: "done", externalId: u.id, message: `${ctx.person.email} already exists and is active.` };
    }
    if (found.status !== 404) return { outcome: "failed", message: `Lookup: ${apiError(found.json, found.status)}` };
    const password = randomBytes(12).toString("base64url");
    const res = await callApi(`${DIRECTORY}/users`, {
      method: "POST",
      headers: h,
      body: JSON.stringify({
        primaryEmail: ctx.person.email,
        name: { givenName: ctx.person.givenName, familyName: ctx.person.familyName },
        password,
        changePasswordAtNextLogin: true,
        orgUnitPath: orgUnit(ctx),
        ...(ctx.person.personalEmail ? { recoveryEmail: ctx.person.personalEmail } : {}),
      }),
    });
    if (res.status === 409) return { outcome: "done", message: `${ctx.person.email} was created by an earlier attempt.` };
    if (res.status !== 200) return { outcome: "failed", message: `Create: ${apiError(res.json, res.status)}` };
    return {
      outcome: "done",
      externalId: (res.json as { id?: string } | null)?.id ?? null,
      message: `Created ${ctx.person.email} in ${orgUnit(ctx)}; they set a new password at first sign-in.`,
      secretOnce: password,
    };
  },
  async revoke(ctx) {
    if (ctx.dryRun) return { outcome: "done", message: `Would suspend ${ctx.person.email}, sign it out, revoke app tokens and lock its password (the account and its data are kept).` };
    const stop = googlePrecheck(ctx);
    if (stop) return stop;
    const h = await googleHeaders([SCOPES.user, SCOPES.security]);
    const key = encodeURIComponent(ctx.person.email);
    const suspend = await callApi(`${DIRECTORY}/users/${key}`, { method: "PATCH", headers: h, body: JSON.stringify({ suspended: true, password: randomBytes(24).toString("base64url"), changePasswordAtNextLogin: false, recoveryEmail: "", recoveryPhone: "" }) });
    if (suspend.status === 404) return { outcome: "done", message: `${ctx.person.email} isn't in Google - nothing to remove.` };
    if (suspend.status !== 200) return { outcome: "failed", message: `Suspend: ${apiError(suspend.json, suspend.status)}` };
    const out = await callApi(`${DIRECTORY}/users/${key}/signOut`, { method: "POST", headers: h });
    const tokens = await callApi(`${DIRECTORY}/users/${key}/tokens`, { headers: h });
    const items = (tokens.json as { items?: { clientId: string }[] } | null)?.items ?? [];
    for (const t of items) {
      await callApi(`${DIRECTORY}/users/${key}/tokens/${encodeURIComponent(t.clientId)}`, { method: "DELETE", headers: h });
    }
    const signedOut = out.status === 200 || out.status === 204 ? "signed out" : `sign-out returned ${out.status}`;
    return { outcome: "done", externalId: ctx.externalId, message: `Suspended ${ctx.person.email} (${signedOut}, ${items.length} app token(s) revoked, password locked). The account and its data are kept; an admin can reset its password in Google Admin to reach them.` };
  },
};

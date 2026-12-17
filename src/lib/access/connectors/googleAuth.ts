import { createSign } from "crypto";
import { callApi, apiError } from "../http";
import { liveConnectorsEnabled, LIVE_OFF_MESSAGE } from "../env";
import type { ConnectorContext, ConnectorResult } from "../types";

export const DIRECTORY = "https://admin.googleapis.com/admin/directory/v1";
export const SCOPES = {
  user: "https://www.googleapis.com/auth/admin.directory.user",
  security: "https://www.googleapis.com/auth/admin.directory.user.security",
  member: "https://www.googleapis.com/auth/admin.directory.group.member",
};

let cache: { scope: string; token: string; exp: number } | null = null;

export function googleConfigured(): boolean {
  return Boolean(process.env.GOOGLE_SA_JSON_B64 && process.env.GOOGLE_ADMIN_SUBJECT && process.env.GOOGLE_DOMAIN);
}

/** Every Google call goes through this: live switch, credentials, and the person must be on the company domain. */
export function googlePrecheck(ctx: ConnectorContext): ConnectorResult | null {
  if (!liveConnectorsEnabled()) return { outcome: "failed", message: LIVE_OFF_MESSAGE };
  if (!googleConfigured()) {
    return { outcome: "failed", message: "Google isn't configured (GOOGLE_SA_JSON_B64, GOOGLE_ADMIN_SUBJECT, GOOGLE_DOMAIN)." };
  }
  const domain = (process.env.GOOGLE_DOMAIN ?? "").toLowerCase();
  if (!ctx.person.email.toLowerCase().endsWith(`@${domain}`)) {
    return { outcome: "failed", message: `${ctx.person.email} isn't on ${domain}; refusing to touch Google.` };
  }
  return null;
}

/** Service-account token via domain-wide delegation, signed with node:crypto (no SDK). */
export async function googleAccessToken(scopes: string[]): Promise<string> {
  const scope = scopes.join(" ");
  if (cache && cache.scope === scope && cache.exp > Date.now() + 60_000) return cache.token;
  const sa = JSON.parse(Buffer.from(process.env.GOOGLE_SA_JSON_B64 ?? "", "base64").toString("utf8")) as {
    client_email: string;
    private_key: string;
  };
  const now = Math.floor(Date.now() / 1000);
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = `${enc({ alg: "RS256", typ: "JWT" })}.${enc({
    iss: sa.client_email,
    sub: process.env.GOOGLE_ADMIN_SUBJECT,
    scope,
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  })}`;
  const signature = createSign("RSA-SHA256").update(unsigned).sign(sa.private_key).toString("base64url");
  const res = await callApi("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${signature}`,
    }).toString(),
  });
  const j = res.json as { access_token?: string; expires_in?: number } | null;
  if (res.status !== 200 || !j?.access_token) throw new Error(`Google token: ${apiError(res.json, res.status)}`);
  cache = { scope, token: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 };
  return j.access_token;
}

export async function googleHeaders(scopes: string[]): Promise<Record<string, string>> {
  return { Authorization: `Bearer ${await googleAccessToken(scopes)}`, "Content-Type": "application/json" };
}

/**
 * Is this address already taken in Google Workspace - by a person (including
 * suspended ones and aliases) or by a group like talent@? Used before giving a
 * new hire a work email, so they never land on someone else's mailbox.
 * Null means "couldn't check" (Google not configured or not reachable).
 */
export async function googleAddressInUse(email: string): Promise<boolean | null> {
  if (!liveConnectorsEnabled() || !googleConfigured()) return null;
  try {
    const h = await googleHeaders([SCOPES.user, SCOPES.member]);
    const u = await fetch(`${DIRECTORY}/users/${encodeURIComponent(email)}?fields=primaryEmail`, { headers: h });
    if (u.status === 200) return true;
    if (u.status !== 404) return null;
    const g = await fetch(`${DIRECTORY}/groups/${encodeURIComponent(email)}/members?maxResults=1`, { headers: h });
    if (g.status === 200) return true;
    return g.status === 404 ? false : null;
  } catch {
    return null;
  }
}

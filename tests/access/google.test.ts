import { describe, it, expect, afterEach, vi } from "vitest";
import { generateKeyPairSync } from "crypto";
import type { ConnectorContext } from "@/lib/access/types";

// googleHeaders() signs a real JWT with the configured service-account key,
// which these tests don't have one of - fake it so revoke()/grant() reach the
// Directory API calls under test instead of failing in the signing step.
vi.mock("@/lib/access/connectors/googleAuth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/access/connectors/googleAuth")>();
  return { ...actual, googleHeaders: vi.fn(async () => ({ Authorization: "Bearer fake", "Content-Type": "application/json" })) };
});
const { googleWorkspaceConnector } = await import("@/lib/access/connectors/googleWorkspace");
const { googleGroupConnector } = await import("@/lib/access/connectors/googleGroup");

const ctx = (email: string): ConnectorContext => ({
  person: { id: "u1", email, name: "A B", givenName: "A", familyName: "B", personalEmail: null },
  app: { id: "g", key: "google", name: "Google Workspace", config: {}, ownerEmail: null },
  level: "member", params: {}, dryRun: false, externalId: null, attempt: 1,
});
afterEach(() => { delete process.env.ACCESS_LIVE_CONNECTORS; delete process.env.GOOGLE_SA_JSON_B64; delete process.env.GOOGLE_ADMIN_SUBJECT; delete process.env.GOOGLE_DOMAIN; vi.unstubAllGlobals(); });

describe("google workspace connector guards", () => {
  it("does nothing when live connectors are off", async () => {
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    expect((await googleWorkspaceConnector.grant(ctx("a@aydus.co"))).outcome).toBe("failed");
    expect(f).not.toHaveBeenCalled();
  });
  it("refuses people outside GOOGLE_DOMAIN", async () => {
    Object.assign(process.env, { ACCESS_LIVE_CONNECTORS: "1", GOOGLE_SA_JSON_B64: "e30=", GOOGLE_ADMIN_SUBJECT: "admin@aydus.co", GOOGLE_DOMAIN: "aydus.co" });
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    const r = await googleWorkspaceConnector.grant(ctx("someone@aydus.test"));
    expect(r.outcome).toBe("failed");
    expect(f).not.toHaveBeenCalled();
  });
  it("dry-run never calls out", async () => {
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    expect((await googleWorkspaceConnector.revoke({ ...ctx("a@aydus.co"), dryRun: true })).outcome).toBe("done");
    expect(f).not.toHaveBeenCalled();
  });
  it("dry-run revoke suspends and keeps the account (never deletes it)", async () => {
    const r = await googleWorkspaceConnector.revoke({ ...ctx("a@aydus.co"), dryRun: true });
    expect(r.outcome).toBe("done");
    expect("message" in r ? r.message : "").toContain("suspend");
    expect("message" in r ? r.message : "").not.toContain("DELETE");
  });
  it("revoke stops after a 404 on suspend, without signing out, listing tokens or deleting", async () => {
    Object.assign(process.env, { ACCESS_LIVE_CONNECTORS: "1", GOOGLE_SA_JSON_B64: "e30=", GOOGLE_ADMIN_SUBJECT: "admin@aydus.co", GOOGLE_DOMAIN: "aydus.co" });
    const f = vi.fn().mockResolvedValueOnce(new Response(null, { status: 404 }));
    vi.stubGlobal("fetch", f);
    const r = await googleWorkspaceConnector.revoke(ctx("a@aydus.co"));
    expect(r.outcome).toBe("done");
    expect(f).toHaveBeenCalledTimes(1); // just the suspend PATCH; nothing after a 404
  });
});

describe("google group connector", () => {
  it("counts a deleted account (400 memberKey) as already out of the group", async () => {
    Object.assign(process.env, { ACCESS_LIVE_CONNECTORS: "1", GOOGLE_SA_JSON_B64: "e30=", GOOGLE_ADMIN_SUBJECT: "admin@aydus.co", GOOGLE_DOMAIN: "aydus.co" });
    const f = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: 400, message: "Missing required field: memberKey" } }), { status: 400 }));
    vi.stubGlobal("fetch", f);
    const r = await googleGroupConnector.revoke({ ...ctx("gone@aydus.co"), app: { id: "c", key: "claude", name: "Claude", config: { groups: ["claude-users@aydus.co"] }, ownerEmail: null } });
    expect(r.outcome).toBe("done");
  });
  it("still fails on a real error", async () => {
    Object.assign(process.env, { ACCESS_LIVE_CONNECTORS: "1", GOOGLE_SA_JSON_B64: "e30=", GOOGLE_ADMIN_SUBJECT: "admin@aydus.co", GOOGLE_DOMAIN: "aydus.co" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: 403, message: "Not Authorized" } }), { status: 403 })));
    const r = await googleGroupConnector.revoke({ ...ctx("x@aydus.co"), app: { id: "c", key: "claude", name: "Claude", config: { groups: ["claude-users@aydus.co"] }, ownerEmail: null } });
    expect(r.outcome).toBe("failed");
  });
});

describe("googleAddressInUse", () => {
  // It signs its own token inside the module, so give it a real throwaway key
  // and answer the token request first.
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const sa = Buffer.from(JSON.stringify({ client_email: "sa@test.iam", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) })).toString("base64");
  const on = () => Object.assign(process.env, { ACCESS_LIVE_CONNECTORS: "1", GOOGLE_SA_JSON_B64: sa, GOOGLE_ADMIN_SUBJECT: "admin@aydus.co", GOOGLE_DOMAIN: "aydus.co" });
  // Answers by URL (the token is cached across tests, so call order varies).
  const google = (userStatus: number, groupStatus: number) => vi.fn(async (url: string) =>
    url.includes("oauth2") ? new Response(JSON.stringify({ access_token: "t", expires_in: 3600 }), { status: 200 })
      : url.includes("/groups/") ? new Response("{}", { status: groupStatus })
      : new Response("{}", { status: userStatus }));
  it("is taken when a person (or alias) has it", async () => {
    on();
    const { googleAddressInUse } = await import("@/lib/access/connectors/googleAuth");
    vi.stubGlobal("fetch", google(200, 404));
    expect(await googleAddressInUse("sam@aydus.co")).toBe(true);
  });
  it("is taken when a group like talent@ has it", async () => {
    on();
    const { googleAddressInUse } = await import("@/lib/access/connectors/googleAuth");
    vi.stubGlobal("fetch", google(404, 200));
    expect(await googleAddressInUse("talent@aydus.co")).toBe(true);
  });
  it("is free when Google has neither", async () => {
    on();
    const { googleAddressInUse } = await import("@/lib/access/connectors/googleAuth");
    vi.stubGlobal("fetch", google(404, 404));
    expect(await googleAddressInUse("new.person@aydus.co")).toBe(false);
  });
  it("can't tell when Google isn't set up", async () => {
    const { googleAddressInUse } = await import("@/lib/access/connectors/googleAuth");
    expect(await googleAddressInUse("x@aydus.co")).toBeNull();
  });
});

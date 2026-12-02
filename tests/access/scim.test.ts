import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { scimConnector } from "@/lib/access/connectors/scim";
import { RetryableError, type ConnectorContext } from "@/lib/access/types";

const ctx = (o: Partial<ConnectorContext> = {}): ConnectorContext => ({
  person: { id: "u1", email: "a@aydus.co", name: "A B", givenName: "A", familyName: "B", personalEmail: null },
  app: { id: "app1", key: "slack", name: "Slack", config: { baseUrlEnv: "T_SCIM_URL", tokenEnv: "T_SCIM_TOKEN" }, ownerEmail: null },
  level: "member", params: {}, dryRun: false, externalId: null, attempt: 1, ...o,
});
const reply = (status: number, body: unknown) => new Response(body === null ? null : JSON.stringify(body), { status });

beforeEach(() => {
  process.env.ACCESS_LIVE_CONNECTORS = "1";
  process.env.T_SCIM_URL = "https://scim.example.test/v2";
  process.env.T_SCIM_TOKEN = "t";
});
afterEach(() => { vi.unstubAllGlobals(); delete process.env.ACCESS_LIVE_CONNECTORS; });

describe("scim connector", () => {
  it("creates a user when none exists", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(reply(200, { Resources: [] }))
      .mockResolvedValueOnce(reply(201, { id: "S1" }));
    vi.stubGlobal("fetch", fetchMock);
    const r = await scimConnector.grant(ctx());
    expect(r).toMatchObject({ outcome: "done", externalId: "S1" });
    expect((fetchMock.mock.calls[1][1] as RequestInit).method).toBe("POST");
  });
  it("is idempotent when the user is already active", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(reply(200, { Resources: [{ id: "S1", active: true }] })));
    expect(await scimConnector.grant(ctx())).toMatchObject({ outcome: "done", externalId: "S1" });
  });
  it("deactivates on revoke", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(reply(200, { id: "S1", active: false }));
    vi.stubGlobal("fetch", fetchMock);
    const r = await scimConnector.revoke(ctx({ externalId: "S1" }));
    expect(r.outcome).toBe("done");
    const body = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body));
    expect(body.Operations[0]).toEqual({ op: "replace", path: "active", value: false });
  });
  it("turns 429 into a retry", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(reply(429, null)));
    await expect(scimConnector.grant(ctx())).rejects.toBeInstanceOf(RetryableError);
  });
  it("refuses when live connectors are off or config is missing", async () => {
    delete process.env.ACCESS_LIVE_CONNECTORS;
    expect((await scimConnector.grant(ctx())).outcome).toBe("failed");
    process.env.ACCESS_LIVE_CONNECTORS = "1";
    delete process.env.T_SCIM_TOKEN;
    expect((await scimConnector.grant(ctx())).outcome).toBe("failed");
  });
});

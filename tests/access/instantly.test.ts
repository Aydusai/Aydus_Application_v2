import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { instantlyConnector } from "@/lib/access/connectors/instantly";
import { RetryableError, type ConnectorContext } from "@/lib/access/types";

const ctx = (o: Partial<ConnectorContext> = {}): ConnectorContext => ({
  person: { id: "u1", email: "a@aydus.co", name: "A B", givenName: "A", familyName: "B", personalEmail: null },
  app: { id: "app1", key: "instantly", name: "Instantly", config: {}, ownerEmail: null },
  level: "editor", params: {}, dryRun: false, externalId: null, attempt: 1, ...o,
});
const reply = (status: number, body: unknown) => new Response(body === null ? null : JSON.stringify(body), { status });

beforeEach(() => {
  process.env.ACCESS_LIVE_CONNECTORS = "1";
  process.env.INSTANTLY_API_KEY = "test_key";
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.ACCESS_LIVE_CONNECTORS;
  delete process.env.INSTANTLY_API_KEY;
});

describe("instantly connector", () => {
  it("invites a new member with the mapped role", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(reply(200, { items: [] }))
      .mockResolvedValueOnce(reply(200, { id: "m1", email: "a@aydus.co", role: "editor" }));
    vi.stubGlobal("fetch", fetchMock);
    const r = await instantlyConnector.grant(ctx());
    expect(r).toMatchObject({ outcome: "done", externalId: "m1" });
    expect((fetchMock.mock.calls[0][1] as RequestInit & { headers: Record<string, string> }).headers.Authorization).toBe("Bearer test_key");
    const body = JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body));
    expect(body).toEqual({ email: "a@aydus.co", role: "editor" });
  });

  it("maps an unrecognized or owner-only level to view, the least access", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(reply(200, { items: [] })).mockResolvedValueOnce(reply(200, { id: "m2" }));
    vi.stubGlobal("fetch", fetchMock);
    await instantlyConnector.grant(ctx({ level: "owner" }));
    const body = JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body));
    expect(body.role).toBe("view");
  });

  it("updates role when the person is already a member", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(reply(200, { items: [{ id: "m1", email: "a@aydus.co" }] }))
      .mockResolvedValueOnce(reply(200, { id: "m1", role: "admin" }));
    vi.stubGlobal("fetch", fetchMock);
    const r = await instantlyConnector.grant(ctx({ level: "admin" }));
    expect(r).toMatchObject({ outcome: "done", externalId: "m1" });
    const call = fetchMock.mock.calls[1];
    expect(String(call[0])).toContain("/workspace-members/m1");
    expect((call[1] as RequestInit).method).toBe("PATCH");
    expect(JSON.parse(String((call[1] as RequestInit).body))).toEqual({ role: "admin" });
  });

  it("removes a member on revoke", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(reply(200, { id: "m1" }));
    vi.stubGlobal("fetch", fetchMock);
    const r = await instantlyConnector.revoke(ctx({ externalId: "m1" }));
    expect(r).toMatchObject({ outcome: "done", externalId: "m1" });
    expect((fetchMock.mock.calls[0][1] as RequestInit).method).toBe("DELETE");
  });

  it("treats a 404 on revoke as already removed", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(reply(404, null)));
    const r = await instantlyConnector.revoke(ctx({ externalId: "m1" }));
    expect(r.outcome).toBe("done");
  });

  it("dry-run never calls the API", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const r = await instantlyConnector.grant(ctx({ dryRun: true }));
    expect(r.outcome).toBe("done");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses when live connectors are off or the key is missing", async () => {
    delete process.env.ACCESS_LIVE_CONNECTORS;
    expect((await instantlyConnector.grant(ctx())).outcome).toBe("failed");
    process.env.ACCESS_LIVE_CONNECTORS = "1";
    delete process.env.INSTANTLY_API_KEY;
    expect((await instantlyConnector.grant(ctx())).outcome).toBe("failed");
  });

  it("turns 429 into a retry", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(reply(429, null)));
    await expect(instantlyConnector.grant(ctx())).rejects.toBeInstanceOf(RetryableError);
  });
});

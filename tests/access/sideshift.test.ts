import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { sideshiftConnector } from "@/lib/access/connectors/sideshift";
import { RetryableError, type ConnectorContext } from "@/lib/access/types";

const ctx = (o: Partial<ConnectorContext> = {}): ConnectorContext => ({
  person: { id: "u1", email: "a@aydus.co", name: "A B", givenName: "A", familyName: "B", personalEmail: null },
  app: { id: "app1", key: "sideshift", name: "SideShift", config: {}, ownerEmail: null },
  level: "employee", params: {}, dryRun: false, externalId: null, attempt: 1, ...o,
});
const reply = (status: number, body: unknown) => new Response(body === null ? null : JSON.stringify(body), { status });

beforeEach(() => {
  process.env.ACCESS_LIVE_CONNECTORS = "1";
  process.env.SIDESHIFT_API_KEY = "sspk_live_test";
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.ACCESS_LIVE_CONNECTORS;
  delete process.env.SIDESHIFT_API_KEY;
});

describe("sideshift connector", () => {
  it("invites a new member with the mapped role, authenticating via x-api-key", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(reply(200, { data: [] })) // findMember: no existing member
      .mockResolvedValueOnce(reply(200, { data: { success: true, inviteId: "inv_1" } })); // invite
    vi.stubGlobal("fetch", fetchMock);
    const r = await sideshiftConnector.grant(ctx());
    expect(r).toMatchObject({ outcome: "done", externalId: "inv_1" });
    expect((fetchMock.mock.calls[0][1] as RequestInit & { headers: Record<string, string> }).headers["x-api-key"]).toBe("sspk_live_test");
    const body = JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body));
    expect(body).toMatchObject({ email: "a@aydus.co", role: "Employee" });
    // SideShift makes the invite code itself; sending one gets a 400.
    expect(body.code).toBeUndefined();
  });

  it("maps an unrecognized level to Employee, the least access", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(reply(200, { data: [] })).mockResolvedValueOnce(reply(200, { data: { success: true, inviteId: "inv_2" } }));
    vi.stubGlobal("fetch", fetchMock);
    await sideshiftConnector.grant(ctx({ level: "superuser" }));
    const body = JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body));
    expect(body.role).toBe("Employee");
  });

  it("updates permissions when the person is already a member", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(reply(200, { data: [{ userId: "usr_1", email: "a@aydus.co" }] }))
      .mockResolvedValueOnce(reply(200, { data: { success: true } }));
    vi.stubGlobal("fetch", fetchMock);
    const r = await sideshiftConnector.grant(ctx({ level: "admin" }));
    expect(r).toMatchObject({ outcome: "done", externalId: "usr_1" });
    const call = fetchMock.mock.calls[1];
    expect(String(call[0])).toContain("/team/members/permissions");
    expect(JSON.parse(String((call[1] as RequestInit).body))).toMatchObject({ memberUserId: "usr_1", role: "Admin" });
  });

  it("removes a member on revoke", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(reply(200, { data: { success: true } }));
    vi.stubGlobal("fetch", fetchMock);
    const r = await sideshiftConnector.revoke(ctx());
    expect(r.outcome).toBe("done");
    const call = fetchMock.mock.calls[0];
    expect((call[1] as RequestInit).method).toBe("DELETE");
    expect(JSON.parse(String((call[1] as RequestInit).body))).toEqual({ memberEmail: "a@aydus.co" });
  });

  it("treats a 404 on revoke as already removed when there's no pending invite", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(reply(404, null)).mockResolvedValueOnce(reply(200, { data: [] })));
    const r = await sideshiftConnector.revoke(ctx());
    expect(r.outcome).toBe("done");
  });

  it("turns an unaccepted invite into a task on revoke (SideShift can't cancel invites by API)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(reply(404, null)).mockResolvedValueOnce(reply(200, { data: [{ email: "A@aydus.co", status: "pending" }] })));
    const r = await sideshiftConnector.revoke(ctx());
    expect(r.outcome).toBe("manual");
    expect("message" in r ? r.message : "").toMatch(/never accepted/);
  });

  it("dry-run never calls the API", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const r = await sideshiftConnector.grant(ctx({ dryRun: true }));
    expect(r.outcome).toBe("done");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses when live connectors are off or the key is missing", async () => {
    delete process.env.ACCESS_LIVE_CONNECTORS;
    expect((await sideshiftConnector.grant(ctx())).outcome).toBe("failed");
    process.env.ACCESS_LIVE_CONNECTORS = "1";
    delete process.env.SIDESHIFT_API_KEY;
    expect((await sideshiftConnector.grant(ctx())).outcome).toBe("failed");
  });

  it("turns 429 into a retry", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(reply(429, null)));
    await expect(sideshiftConnector.grant(ctx())).rejects.toBeInstanceOf(RetryableError);
  });
});

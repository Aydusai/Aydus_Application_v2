import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { Connector, ConnectorContext } from "@/lib/access/types";

// The connector caches its OAuth token at module scope; reset modules per test so
// each test starts without a cached token from a previous one.
async function freshConnector(): Promise<Connector> {
  vi.resetModules();
  return (await import("@/lib/access/connectors/bitwarden")).bitwardenConnector;
}

const ctx = (o: Partial<ConnectorContext> = {}): ConnectorContext => ({
  person: { id: "u1", email: "a@aydus.co", name: "A B", givenName: "A", familyName: "B", personalEmail: null },
  app: { id: "app1", key: "godaddy", name: "GoDaddy", config: { collections: ["godaddy-shared"] }, ownerEmail: null },
  level: "member", params: {}, dryRun: false, externalId: null, attempt: 1, ...o,
});
const reply = (status: number, body: unknown) => new Response(body === null ? null : JSON.stringify(body), { status });
const token = () => reply(200, { access_token: "t", expires_in: 3600 });

beforeEach(() => {
  process.env.ACCESS_LIVE_CONNECTORS = "1";
  process.env.BITWARDEN_CLIENT_ID = "organization.org1";
  process.env.BITWARDEN_CLIENT_SECRET = "s";
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.ACCESS_LIVE_CONNECTORS;
  delete process.env.BITWARDEN_CLIENT_ID;
  delete process.env.BITWARDEN_CLIENT_SECRET;
});

describe("bitwarden connector", () => {
  it("invites a new member with just this tool's collection", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(reply(200, { data: [] })) // findMember: no existing member
      .mockResolvedValueOnce(reply(201, { id: "M1" })) // create
      .mockResolvedValueOnce(reply(200, { id: "M1", collections: [{ id: "godaddy-shared", readOnly: true }] })); // read back
    vi.stubGlobal("fetch", fetchMock);
    const r = await (await freshConnector()).grant(ctx());
    expect(r).toMatchObject({ outcome: "done", externalId: "M1" });
    const body = JSON.parse(String((fetchMock.mock.calls[2][1] as RequestInit).body));
    expect(body.collections).toEqual([{ id: "godaddy-shared", readOnly: true }]);
  });

  it("merges into an existing member's collections instead of replacing them", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(reply(200, { data: [{ id: "M1", email: "a@aydus.co" }] })) // findMember
      .mockResolvedValueOnce(reply(200, { id: "M1", collections: [{ id: "sephora-shared", readOnly: true }] })) // getMember
      .mockResolvedValueOnce(reply(200, { id: "M1" })) // update
      .mockResolvedValueOnce(reply(200, { id: "M1", collections: [{ id: "sephora-shared", readOnly: true }, { id: "godaddy-shared", readOnly: true }] })); // read back
    vi.stubGlobal("fetch", fetchMock);
    const r = await (await freshConnector()).grant(ctx());
    expect(r.outcome).toBe("done");
    expect((fetchMock.mock.calls[3][1] as RequestInit).method).toBe("PUT");
    const body = JSON.parse(String((fetchMock.mock.calls[3][1] as RequestInit).body));
    expect(body.collections).toEqual(
      expect.arrayContaining([{ id: "sephora-shared", readOnly: true }, { id: "godaddy-shared", readOnly: true }]),
    );
    expect(body.collections).toHaveLength(2);
  });

  it("removes the member entirely on revoke, regardless of other collections", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(token()).mockResolvedValueOnce(reply(200, {}));
    vi.stubGlobal("fetch", fetchMock);
    const r = await (await freshConnector()).revoke(ctx({ externalId: "M1" }));
    expect(r).toMatchObject({ outcome: "done", externalId: "M1" });
    expect((fetchMock.mock.calls[1][1] as RequestInit).method).toBe("DELETE");
  });

  it("dry-run never calls the API", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const r = await (await freshConnector()).grant(ctx({ dryRun: true }));
    expect(r.outcome).toBe("done");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses when live connectors are off or credentials are missing", async () => {
    delete process.env.ACCESS_LIVE_CONNECTORS;
    expect((await (await freshConnector()).grant(ctx())).outcome).toBe("failed");
    process.env.ACCESS_LIVE_CONNECTORS = "1";
    delete process.env.BITWARDEN_CLIENT_SECRET;
    expect((await (await freshConnector()).grant(ctx())).outcome).toBe("failed");
  });

  it("invites at the personal email when the work email isn't a real mailbox yet", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(reply(200, { data: [] }))
      .mockResolvedValueOnce(reply(201, { id: "M1" }))
      .mockResolvedValueOnce(reply(200, { id: "M1", collections: [{ id: "godaddy-shared", readOnly: true }] }));
    vi.stubGlobal("fetch", fetchMock);
    const r = await (await freshConnector()).grant(ctx({ person: { id: "u1", email: "a@aydus.co", name: "A B", givenName: "A", familyName: "B", personalEmail: "a@gmail.com", workEmailActive: false } }));
    expect(r.outcome).toBe("done");
    const body = JSON.parse(String((fetchMock.mock.calls[2][1] as RequestInit).body));
    expect(body.email).toBe("a@gmail.com");
  });

  it("two tools granted at once both keep their collection (no overwrite)", async () => {
    // A fake Bitwarden that stores the member's collections, with a little delay on each call.
    let cols: { id: string; readOnly: boolean }[] = [];
    let created = false;
    const later = <T>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 5));
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/connect/token")) return later(token());
      if (url.endsWith("/public/members") && (!init?.method || init.method === "GET")) return later(reply(200, { data: created ? [{ id: "M1", email: "a@aydus.co" }] : [] }));
      if (url.endsWith("/public/members") && init?.method === "POST") { created = true; cols = JSON.parse(String(init.body)).collections; return later(reply(201, { id: "M1" })); }
      if (url.endsWith("/public/members/M1") && init?.method === "PUT") { cols = JSON.parse(String(init.body)).collections; return later(reply(200, { id: "M1" })); }
      if (url.endsWith("/public/members/M1")) return later(reply(200, { id: "M1", collections: cols }));
      return reply(404, null);
    });
    vi.stubGlobal("fetch", fetchMock);
    const c = await freshConnector();
    const a = ctx({ app: { id: "a1", key: "one", name: "One", config: { collections: ["c-one"] }, ownerEmail: null } });
    const b = ctx({ app: { id: "a2", key: "two", name: "Two", config: { collections: ["c-two"] }, ownerEmail: null } });
    const [ra, rb] = await Promise.all([c.grant(a), c.grant(b)]);
    expect(ra.outcome).toBe("done");
    expect(rb.outcome).toBe("done");
    expect(cols.map((x) => x.id).sort()).toEqual(["c-one", "c-two"]);
  });

  it("turns 429 into a retry", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(reply(429, null)));
    vi.resetModules();
    const [{ bitwardenConnector: fresh }, { RetryableError: FreshRetryableError }] = await Promise.all([
      import("@/lib/access/connectors/bitwarden"),
      import("@/lib/access/types"),
    ]);
    await expect(fresh.grant(ctx())).rejects.toBeInstanceOf(FreshRetryableError);
  });
});

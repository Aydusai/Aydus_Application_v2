import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { googleLoginConnector } from "@/lib/access/connectors/googleLogin";
import type { ConnectorContext } from "@/lib/access/types";

const ctx = (o: Partial<ConnectorContext> = {}): ConnectorContext => ({
  person: { id: "u1", email: "a@aydus.co", name: "A B", givenName: "A", familyName: "B", personalEmail: "a.personal@example.test" },
  app: { id: "app1", key: "apollo", name: "Apollo", config: { signInUrl: "https://app.apollo.io/#/login" }, ownerEmail: null },
  level: "member", params: {}, dryRun: false, externalId: null, attempt: 1, ...o,
});

beforeEach(() => { process.env.ACCESS_LIVE_CONNECTORS = "1"; });
afterEach(() => { delete process.env.ACCESS_LIVE_CONNECTORS; });

describe("google_login connector", () => {
  it("never calls out - grant succeeds with no network dependency", async () => {
    const r = await googleLoginConnector.grant(ctx());
    expect(r.outcome).toBe("done");
  });
  it("dry-run describes without doing anything live-connector-gated", async () => {
    delete process.env.ACCESS_LIVE_CONNECTORS;
    const r = await googleLoginConnector.grant(ctx({ dryRun: true }));
    expect(r.outcome).toBe("done");
  });
  it("refuses a real grant when live connectors are off", async () => {
    delete process.env.ACCESS_LIVE_CONNECTORS;
    const r = await googleLoginConnector.grant(ctx());
    expect(r.outcome).toBe("failed");
  });
  it("revoke is always a no-op that succeeds, live connectors or not", async () => {
    delete process.env.ACCESS_LIVE_CONNECTORS;
    expect((await googleLoginConnector.revoke(ctx())).outcome).toBe("done");
    process.env.ACCESS_LIVE_CONNECTORS = "1";
    expect((await googleLoginConnector.revoke(ctx())).outcome).toBe("done");
  });
});

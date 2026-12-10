import { describe, it, expect, beforeAll } from "vitest";
import { mockConnector } from "@/lib/access/connectors/mock";
import { RetryableError, type ConnectorContext } from "@/lib/access/types";

beforeAll(() => { process.env.ACCESS_MOCK_DELAY_MS = "0"; });
const ctx = (o: Partial<ConnectorContext> = {}): ConnectorContext => ({
  person: { id: "user_abcdef123456", email: "a@aydus.test", name: "A B", givenName: "A", familyName: "B", personalEmail: null },
  app: { id: "app1", key: "slack", name: "Slack", config: {}, ownerEmail: null },
  level: "member", params: {}, dryRun: false, externalId: null, attempt: 1, ...o,
});

describe("mock connector", () => {
  it("dry-run describes without granting", async () => {
    const r = await mockConnector.grant(ctx({ dryRun: true }));
    expect(r.outcome).toBe("done");
    expect("externalId" in r ? r.externalId : undefined).toBeUndefined();
  });
  it("grants with a stable external id", async () => {
    const r = await mockConnector.grant(ctx());
    expect(r).toMatchObject({ outcome: "done", externalId: "mock-slack-123456" });
  });
  it("fails on request and is flaky once", async () => {
    expect((await mockConnector.grant(ctx({ params: { mockFail: "grant" } }))).outcome).toBe("failed");
    await expect(mockConnector.grant(ctx({ params: { mockFlaky: true } }))).rejects.toBeInstanceOf(RetryableError);
    expect((await mockConnector.grant(ctx({ params: { mockFlaky: true }, attempt: 2 }))).outcome).toBe("done");
  });
  it("issues a one-time password when configured", async () => {
    const r = await mockConnector.grant(ctx({ app: { id: "g", key: "google", name: "Google", config: { mockIssuesPassword: true }, ownerEmail: null } }));
    expect(r.outcome === "done" && r.secretOnce).toBeTruthy();
  });
});

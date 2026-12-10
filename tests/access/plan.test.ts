import { describe, it, expect } from "vitest";
import { planOnboard, planOffboard, nextRunnable, deriveRunStatus, stageOf, onboardBlockers, type PlanApp } from "@/lib/access/plan";

const app = (id: string, o: Partial<PlanApp> = {}): PlanApp => ({
  id, key: id, name: id, connector: "mock", identity: false, enabled: true, sortOrder: 10, ownerEmail: null, levels: "member", ...o,
});
const apps = [app("google", { identity: true, sortOrder: 0 }), app("slack", { sortOrder: 1 }), app("bw", { connector: "bitwarden", sortOrder: 2 }), app("off", { enabled: false })];

describe("planOnboard", () => {
  it("puts the identity app alone in phase 1, required apps from the role, and offers the rest as optional", () => {
    const steps = planOnboard(apps, [{ appId: "google", level: "member", params: "{}" }, { appId: "slack", level: "member", params: "{}" }], []);
    expect(steps.map((s) => [s.appId, s.phase, s.required])).toEqual([["google", 1, true], ["slack", 2, true], ["bw", 2, false]]);
  });
  it("skips grants already active at the same level, redoes failed or changed ones", () => {
    const steps = planOnboard(
      apps,
      [{ appId: "google", level: "member", params: "{}" }, { appId: "slack", level: "admin", params: "{}" }, { appId: "bw", level: "member", params: "{}" }],
      [{ appId: "google", status: "ACTIVE", level: "member", params: "{}" }, { appId: "slack", status: "ACTIVE", level: "member", params: "{}" }, { appId: "bw", status: "FAILED", level: "member", params: "{}" }],
    );
    expect(steps.map((s) => s.appId)).toEqual(["slack", "bw"]);
  });
  it("offers an unassigned app as optional, not required, with its lowest level", () => {
    const steps = planOnboard(apps, [{ appId: "google", level: "member", params: "{}" }], []);
    const bw = steps.find((s) => s.appId === "bw")!;
    expect(bw).toMatchObject({ required: false, level: "member", reason: "tick to give access" });
  });
  it("never offers a disabled app, assigned or not", () => {
    expect(planOnboard([app("off", { enabled: false })], [{ appId: "off", level: "member", params: "{}" }], [])).toEqual([]);
  });
  it("never re-offers an app already active, even if unassigned", () => {
    const steps = planOnboard(apps, [{ appId: "google", level: "member", params: "{}" }], [{ appId: "bw", status: "ACTIVE", level: "member", params: "{}" }]);
    expect(steps.some((s) => s.appId === "bw")).toBe(false);
  });
});

describe("planOffboard", () => {
  it("revokes live grants, identity first, and adds a rotation task for bitwarden", () => {
    const steps = planOffboard(apps, [
      { appId: "google", status: "ACTIVE", level: "member", params: "{}" },
      { appId: "bw", status: "ACTIVE", level: "member", params: '{"collections":["x"]}' },
      { appId: "slack", status: "REVOKED", level: "member", params: "{}" },
      { appId: "off", status: "ACTIVE", level: "member", params: "{}" },
    ]);
    expect(steps.map((s) => [s.appId, s.action, s.phase])).toEqual([["google", "REVOKE", 1], ["bw", "REVOKE", 2], ["bw", "TASK", 3], ["off", "REVOKE", 2]]);
    expect(steps[1].params).toBe('{"collections":["x"]}');
  });
});

describe("nextRunnable / deriveRunStatus", () => {
  const s = (id: string, phase: number, status: string) => ({ id, phase, position: 0, status });
  it("blocks onboarding phase 2 after a phase-1 failure", () => {
    const steps = [s("a", 1, "FAILED"), s("b", 2, "PENDING")];
    expect(nextRunnable("ONBOARD", steps)).toBeNull();
    expect(deriveRunStatus("ONBOARD", steps)).toBe("FAILED");
  });
  it("lets offboarding continue after a failure", () => {
    const steps = [s("a", 1, "FAILED"), s("b", 2, "PENDING")];
    expect(nextRunnable("OFFBOARD", steps)?.id).toBe("b");
    expect(deriveRunStatus("OFFBOARD", steps)).toBe("RUNNING");
  });
  it("waits on manual tasks, completes when everything is done", () => {
    expect(deriveRunStatus("ONBOARD", [s("a", 1, "DONE"), s("b", 2, "MANUAL")])).toBe("WAITING");
    expect(deriveRunStatus("ONBOARD", [s("a", 1, "DONE"), s("b", 2, "WAIVED")])).toBe("COMPLETE");
    expect(deriveRunStatus("ONBOARD", [s("a", 1, "DONE"), s("b", 2, "FAILED")])).toBe("PARTIAL");
  });
  it("holds the next phase while a step is running", () => {
    expect(nextRunnable("ONBOARD", [s("a", 1, "RUNNING"), s("b", 2, "PENDING")])).toBeNull();
  });
});

describe("stageOf / onboardBlockers", () => {
  const base = { status: "ACTIVE", jobRoleId: "r", backgroundCheckAt: new Date(), agreementSignedAt: new Date() };
  it("derives stages", () => {
    expect(stageOf({ ...base, agreementSignedAt: null }, [])).toBe("PRE_JOINING");
    expect(stageOf(base, [])).toBe("READY");
    expect(stageOf(base, [{ status: "ACTIVE" }])).toBe("ONBOARDED");
    expect(stageOf({ ...base, status: "EXITED" }, [{ status: "REVOKE_FAILED" }])).toBe("ACCESS_LEFT");
    expect(stageOf({ ...base, status: "EXITED" }, [{ status: "REVOKED" }])).toBe("EXITED");
  });
  it("lists blockers", () => {
    expect(onboardBlockers({ ...base, role: { name: "EMPLOYEE" } })).toEqual([]);
    expect(onboardBlockers({ ...base, jobRoleId: null, backgroundCheckAt: null, role: { name: "EMPLOYEE" } })).toHaveLength(1); // job role is optional
  });
});

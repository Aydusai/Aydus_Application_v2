import { describe, it, expect } from "vitest";
import { mergePersonApps, tidyOverrides } from "@/lib/access/person-apps";

const role = [{ appId: "google", level: "member", params: "{}" }, { appId: "slack", level: "member", params: "{}" }];

describe("mergePersonApps", () => {
  it("gives the role's apps when the person has no changes", () => {
    expect(mergePersonApps(role, []).map((a) => [a.appId, a.source])).toEqual([["google", "role"], ["slack", "role"]]);
  });
  it("takes away role apps removed for the person and adds their extras", () => {
    const out = mergePersonApps(role, [
      { appId: "slack", include: false, level: "member" },
      { appId: "canva", include: true, level: "editor" },
    ]);
    expect(out).toEqual([
      { appId: "google", level: "member", params: "{}", source: "role" },
      { appId: "canva", level: "editor", params: "{}", source: "person" },
    ]);
  });
  it("uses the person's level for a role app they also have as an extra", () => {
    const out = mergePersonApps(role, [{ appId: "google", include: true, level: "admin" }]);
    expect(out.find((a) => a.appId === "google")).toMatchObject({ level: "admin", source: "role" });
    expect(out).toHaveLength(2);
  });
  it("ignores a removal of an app the role doesn't give", () => {
    expect(mergePersonApps(role, [{ appId: "zoom", include: false, level: "member" }]).map((a) => a.appId)).toEqual(["google", "slack"]);
  });
  it("works with no role", () => {
    expect(mergePersonApps([], [{ appId: "vidiq", include: true, level: "member" }]).map((a) => a.appId)).toEqual(["vidiq"]);
  });
});

describe("tidyOverrides", () => {
  it("keeps extras outside the role and removals inside it, and drops the rest", () => {
    const out = tidyOverrides(["google", "slack"], [
      { appId: "slack", include: false, level: "member" },
      { appId: "google", include: true, level: "member" },
      { appId: "canva", include: true, level: "member" },
      { appId: "zoom", include: false, level: "member" },
    ]);
    expect(out.map((o) => [o.appId, o.include])).toEqual([["slack", false], ["canva", true]]);
  });
});

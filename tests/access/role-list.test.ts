import { describe, it, expect } from "vitest";
import { buildRoleRows, isRoleShown, roleKey } from "@/lib/access/role-list";

const role = (id: string, name: string, o: { isDefault?: boolean; apps?: number } = {}) => ({
  id, name, isDefault: !!o.isDefault, apps: Array.from({ length: o.apps ?? 0 }, (_, i) => ({ appId: `a${i}`, level: "member" })),
});

describe("role list (Apps and roles and the Role dropdown)", () => {
  const rows = buildRoleRows({
    people: [
      { designation: "Video Editor", person: "ann" },
      { designation: "  video   editor ", person: "ben" },
      { designation: "Intern", person: "cat" },
      { designation: null, person: "dan" },
    ],
    jobRoles: [
      role("r1", "Video Editor"),
      role("r2", "Account Manager", { apps: 2 }),
      role("r3", "Vice President"), // nobody, no apps: unused
      role("r4", "Employee", { isDefault: true, apps: 1 }),
      role("r5", "Talent Lead"),
    ],
    joiningDesignations: ["Talent Lead", "Designer", null],
  });
  const by = (n: string) => rows.find((r) => roleKey(r.designation) === roleKey(n))!;

  it("merges people and job roles by name, ignoring case and spaces", () => {
    expect(by("Video Editor")).toMatchObject({ jobRoleId: "r1", people: 2, members: ["ann", "ben"], shown: true });
    expect(rows.filter((r) => roleKey(r.designation) === "video editor")).toHaveLength(1);
  });

  it("shows roles someone has, that give apps, or that an open joining link is for", () => {
    expect(by("Intern").shown).toBe(true);
    expect(by("Account Manager").shown).toBe(true);
    expect(by("Talent Lead")).toMatchObject({ joining: 1, shown: true });
    expect(by("Designer")).toMatchObject({ jobRoleId: null, joining: 1, shown: true });
  });

  it("hides unused roles and the default role, without dropping them", () => {
    expect(by("Vice President")).toMatchObject({ shown: false });
    expect(by("Employee")).toMatchObject({ isDefault: true, shown: false });
    expect(rows.map((r) => r.designation)).toEqual([...rows.map((r) => r.designation)].sort((a, b) => a.localeCompare(b)));
  });

  it("isRoleShown matches the rule", () => {
    expect(isRoleShown({ isDefault: false, people: 0, apps: [], joining: 0 })).toBe(false);
    expect(isRoleShown({ isDefault: true, people: 3, apps: [1], joining: 0 })).toBe(false);
    expect(isRoleShown({ isDefault: false, people: 1, apps: [], joining: 0 })).toBe(true);
  });
});

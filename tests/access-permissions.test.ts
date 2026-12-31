import { describe, it, expect, vi } from "vitest";

// core.ts pulls in NextAuth and the database client; neither is needed here.
vi.mock("@/auth", () => ({ auth: async () => null, signIn: async () => undefined, signOut: async () => undefined }));
vi.mock("next/navigation", () => ({ redirect: () => { throw new Error("redirect"); } }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
import { isClaimsAdmin } from "@/lib/claims";
import {
  VISIBLE_PERMISSIONS, PERMISSIONS, effectivePermissions, isAdminAccess, can, canViewTeamAttendance,
  canEditTeamAttendance, canEditHolidays, DEFAULT_GRANTS, EMPLOYEE_DEFAULT_PERMISSIONS, type SessionUser,
} from "@/lib/core";

describe("no Admin preset: switches decide", () => {
  it("claims are approved by the Super Admin or the Approve reimbursements switch only", () => {
    expect(isClaimsAdmin({ role: "SUPER_ADMIN", permissions: [] })).toBe(true);
    expect(isClaimsAdmin({ role: "EMPLOYEE", permissions: ["claims.approve"] })).toBe(true);
    const everyOtherSwitch = VISIBLE_PERMISSIONS.map((p) => p.key as string).filter((k) => k !== "claims.approve");
    expect(isClaimsAdmin({ role: "EMPLOYEE", permissions: [...everyOtherSwitch, "tickets.view_all"] })).toBe(false);
    expect(isClaimsAdmin(null)).toBe(false);
  });

  // Changed 31 Dec 2026: hidden from the screen, but the key (and its grants) still decide claims.
  it("Approve reimbursements is off the permissions screen but kept in the catalog", () => {
    expect(VISIBLE_PERMISSIONS.find((p) => p.key === "claims.approve")).toBeUndefined();
    expect(PERMISSIONS.find((p) => p.key === "claims.approve")?.label).toBe("Approve reimbursements");
  });
});

const session = (permissions: string[], role = "EMPLOYEE"): SessionUser =>
  ({ id: "u1", role, roleLabel: role, status: "ACTIVE", userType: "EMPLOYEE", permissions });

describe("permissions overhaul (31 Dec 2026)", () => {
  it("the screen shows the new switches and hides the merged and retired ones", () => {
    const keys = VISIBLE_PERMISSIONS.map((p) => p.key as string);
    for (const k of ["timeoff.request", "timeoff.view_records", "holidays.edit", "kanban.view_team", "escalation.manage", "admin.access"]) expect(keys).toContain(k);
    for (const k of ["timeoff.approve", "claims.approve", "users.manage", "users.view", "access.manage", "permissions.manage"]) expect(keys).not.toContain(k);
    // Their rows are kept: the seed only retires keys missing from the catalog.
    for (const k of ["timeoff.approve", "users.manage", "users.view", "access.manage", "permissions.manage"]) expect(PERMISSIONS.some((p) => p.key === k)).toBe(true);
    expect(VISIBLE_PERMISSIONS.find((p) => p.key === "timeoff.view_records")).toMatchObject({ label: "View team attendance", description: "See team records in Attendance." });
    expect(VISIBLE_PERMISSIONS.find((p) => p.key === "holidays.edit")).toMatchObject({ label: "Edit Holidays", description: "Add, edit and remove holidays in Attendance." });
    expect(VISIBLE_PERMISSIONS.find((p) => p.key === "admin.access")).toMatchObject({ label: "Administration", description: "See and edit the whole Administration page." });
    // No em dashes in the copy.
    for (const p of VISIBLE_PERMISSIONS) expect(`${p.label} ${p.description}`).not.toMatch(/\u2014/);
  });

  it("nobody but the Super Admin gets the new switches by default", () => {
    expect(DEFAULT_GRANTS.EMPLOYEE).toEqual([]);
    for (const k of ["admin.access", "holidays.edit", "timeoff.request"]) expect(EMPLOYEE_DEFAULT_PERMISSIONS as string[]).not.toContain(k);
  });

  it("the older Administration switches resolve through admin.access", () => {
    const old = effectivePermissions({ role: "EMPLOYEE", roleKeys: [], userKeys: ["users.manage", "permissions.manage", "access.manage", "users.view"] });
    expect(old).not.toContain("users.manage");
    expect(old).not.toContain("access.manage");
    expect(isAdminAccess({ role: "EMPLOYEE", permissions: old })).toBe(false);
    const admin = effectivePermissions({ role: "EMPLOYEE", roleKeys: [], userKeys: ["admin.access"] });
    for (const k of ["users.manage", "users.view", "access.manage", "permissions.manage"]) expect(admin).toContain(k);
    expect(isAdminAccess({ role: "EMPLOYEE", permissions: admin })).toBe(true);
    // can() checks admin.access even on a session carrying a leftover old key.
    expect(can(session(["users.manage"]), "users.manage")).toBe(false);
    expect(can(session(["admin.access"]), "permissions.manage")).toBe(true);
    expect(can(session([], "SUPER_ADMIN"), "access.manage")).toBe(true);
  });

  it("full-time people can always request leave; interns and freelancers need their own grant", () => {
    expect(effectivePermissions({ role: "EMPLOYEE", employmentType: null, roleKeys: [], userKeys: [] })).toContain("timeoff.request");
    expect(effectivePermissions({ role: "EMPLOYEE", employmentType: "FULL_TIME", roleKeys: [], userKeys: [] })).toContain("timeoff.request");
    for (const t of ["INTERNSHIP", "FREELANCE"]) {
      expect(effectivePermissions({ role: "EMPLOYEE", employmentType: t, roleKeys: [], userKeys: [] })).not.toContain("timeoff.request");
      expect(effectivePermissions({ role: "EMPLOYEE", employmentType: t, roleKeys: ["timeoff.request"], userKeys: [] })).not.toContain("timeoff.request");
      expect(effectivePermissions({ role: "EMPLOYEE", employmentType: t, roleKeys: [], userKeys: ["timeoff.request"] })).toContain("timeoff.request");
    }
  });

  it("team attendance, its edits and holidays follow their own switches", () => {
    expect(canViewTeamAttendance(session([]))).toBe(false);
    expect(canViewTeamAttendance(session(["timeoff.view_records"]))).toBe(true);
    expect(canViewTeamAttendance(session([], "SUPER_ADMIN"))).toBe(true);
    expect(canEditTeamAttendance(session(["timeoff.view_records"]))).toBe(false);
    expect(canEditTeamAttendance(session(["timeoff.view_records", "admin.access"]))).toBe(true);
    expect(canEditTeamAttendance(session([], "SUPER_ADMIN"))).toBe(true);
    expect(canEditHolidays(session(["admin.access", "users.manage", "permissions.manage"]))).toBe(false);
    expect(canEditHolidays(session(["holidays.edit"]))).toBe(true);
    expect(canEditHolidays(session([], "SUPER_ADMIN"))).toBe(true);
  });
});

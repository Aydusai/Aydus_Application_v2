import { describe, it, expect, vi } from "vitest";

// core.ts pulls in NextAuth and the database client; neither is needed here.
vi.mock("@/auth", () => ({ auth: async () => null, signIn: async () => undefined, signOut: async () => undefined }));
vi.mock("next/navigation", () => ({ redirect: () => { throw new Error("redirect"); } }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
import { isClaimsAdmin } from "@/lib/claims";
import { VISIBLE_PERMISSIONS } from "@/lib/core";

describe("no Admin preset: switches decide", () => {
  it("claims are approved by the Super Admin or the Approve reimbursements switch only", () => {
    expect(isClaimsAdmin({ role: "SUPER_ADMIN", permissions: [] })).toBe(true);
    expect(isClaimsAdmin({ role: "EMPLOYEE", permissions: ["claims.approve"] })).toBe(true);
    const everyOtherSwitch = VISIBLE_PERMISSIONS.map((p) => p.key as string).filter((k) => k !== "claims.approve");
    expect(isClaimsAdmin({ role: "EMPLOYEE", permissions: [...everyOtherSwitch, "tickets.view_all"] })).toBe(false);
    expect(isClaimsAdmin(null)).toBe(false);
  });

  it("Approve reimbursements is on the permissions screen", () => {
    expect(VISIBLE_PERMISSIONS.find((p) => p.key === "claims.approve")?.label).toBe("Approve reimbursements");
  });
});

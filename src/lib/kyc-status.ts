import { prisma } from "@/lib/prisma";
import type { SessionUser } from "@/lib/core";

/**
 * Whether this login is asked to fill in KYC: staff (not external logins, not
 * the shared Super Admin account) with nothing submitted yet, on the intake
 * link or in the portal.
 */
export function asksForKyc(user: Pick<SessionUser, "role" | "userType">): boolean {
  return user.userType === "EMPLOYEE" && user.role !== "SUPER_ADMIN";
}

export async function kycPending(user: Pick<SessionUser, "id" | "role" | "userType">): Promise<boolean> {
  if (!asksForKyc(user)) return false;
  const row = await prisma.employeeKyc.findUnique({ where: { userId: user.id }, select: { id: true } });
  return !row;
}

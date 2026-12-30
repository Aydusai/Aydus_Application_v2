import { redirect } from "next/navigation";
import { requireUser, type SessionUser } from "@/lib/core";

/** Apps and roles, tool access and onboarding runs: the Super Admin, or anyone
 *  with the "Access provisioning" (access.manage) switch on. */
export function canManageAccess(user: Pick<SessionUser, "role" | "permissions"> | null): boolean {
  return !!user && (user.role === "SUPER_ADMIN" || user.permissions.includes("access.manage"));
}

export async function requireAccessManager(): Promise<SessionUser> {
  const user = await requireUser();
  if (!canManageAccess(user)) redirect("/?denied=1");
  return user;
}

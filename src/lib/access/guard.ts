import { redirect } from "next/navigation";
import { requireUser, accessOf, type SessionUser } from "@/lib/core";

/** The Super Admin and every Admin always may (Admin = holds the full Admin
 *  permission set, so whoever is made an Admin gets this too); anyone else
 *  needs the access.manage grant. */
export function canManageAccess(user: Pick<SessionUser, "role" | "permissions"> | null): boolean {
  return !!user && (user.role === "SUPER_ADMIN" || user.permissions.includes("access.manage") || accessOf(user.permissions) === "ADMIN");
}

export async function requireAccessManager(): Promise<SessionUser> {
  const user = await requireUser();
  if (!canManageAccess(user)) redirect("/?denied=1");
  return user;
}

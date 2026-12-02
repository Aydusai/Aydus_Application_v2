import { redirect } from "next/navigation";
import { requireUser, type SessionUser } from "@/lib/core";

/** The Super Admin always may; anyone else needs the access.manage grant. */
export function canManageAccess(user: Pick<SessionUser, "role" | "permissions"> | null): boolean {
  return !!user && (user.role === "SUPER_ADMIN" || user.permissions.includes("access.manage"));
}

export async function requireAccessManager(): Promise<SessionUser> {
  const user = await requireUser();
  if (!canManageAccess(user)) redirect("/?denied=1");
  return user;
}

import { redirect } from "next/navigation";
import { requireUser, isAdminAccess } from "@/lib/core";
import { AdminHead } from "../admin-client";
import { LeaveBalancesClient } from "./leave-balances-client";

/**
 * Admin-only: every full-time employee's Earned / Sick / Menstrual Leave
 * position, with the ability to add or remove days (with a reason). New,
 * standalone — see src/lib/leave-engine.ts.
 */
export default async function LeaveBalancesPage() {
  const user = await requireUser();
  if (!isAdminAccess(user)) redirect("/?denied=1");

  return (
    <div className="studio-page fl-page" style={{ maxWidth: 980 }}>
      <AdminHead userPermissions={user.permissions} sub="Everyone's leave at a glance. Add days when someone is owed more, or take them off to fix a mistake." />
      <LeaveBalancesClient />
    </div>
  );
}

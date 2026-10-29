import { redirect } from "next/navigation";
import { requireUser, isAdminAccess } from "@/lib/core";
import { StudioHead } from "../../studio";
import { AdminNav } from "../admin-client";
import { ManagersClient } from "./managers-client";

/**
 * New admin screen: who approves whose Leave/WFH requests. Entirely separate
 * from the existing /admin/employees and /admin/permissions screens — it
 * only reads/writes the new User.managerId field.
 */
export default async function ManagersPage() {
  const user = await requireUser();
  if (!isAdminAccess(user)) redirect("/?denied=1");

  return (
    <div className="studio-page" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <StudioHead title="Managers" tint="blue" subtitle="Who each person's Leave / WFH requests go to for approval.">
        <AdminNav userPermissions={user.permissions} />
      </StudioHead>
      <ManagersClient />
    </div>
  );
}

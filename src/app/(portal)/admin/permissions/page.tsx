import { redirect } from "next/navigation";
import { requireUser, can, PERMISSIONS } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { AdminNav, PermissionMatrix } from "../admin-client";
import { StudioHead } from "../../studio";

export default async function PermissionsPage() {
  const user = await requireUser();
  if (!can(user, "permissions.manage")) redirect("/?denied=1");

  // Fetch non-superadmin users with their individual + role permissions.
  // External logins are only visible to the Super Admin.
  const isSuper = user.role === "SUPER_ADMIN";

  const employees = await prisma.user.findMany({
    where: { role: { isNot: { name: "SUPER_ADMIN" } }, ...(isSuper ? {} : { userType: { not: "EXTERNAL" } }) },
    orderBy: { name: "asc" },
    include: {
      userPermissions: { include: { permission: true } },
      role: { include: { permissions: { include: { permission: true } } } },
    },
  });

  const grants: Record<string, string[]> = {};
  for (const emp of employees) {
    const roleKeys = emp.role.permissions.map((rp) => rp.permission.key);
    const userKeys = emp.userPermissions.map((up) => up.permission.key);
    grants[emp.id] = Array.from(new Set([...roleKeys, ...userKeys]));
  }

  return (
    <div className="studio-page" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <StudioHead title="Permissions" tint="blue" subtitle="Choose a person, then switch on what they can do. Changes apply within a minute.">
        <AdminNav userPermissions={user.permissions} />
      </StudioHead>

      <PermissionMatrix
        employees={employees.map((e) => ({ id: e.id, name: e.name, email: e.email }))}
        permissions={PERMISSIONS.map((p) => ({ key: p.key, label: p.label, description: p.description, category: p.category }))}
        grants={grants}
      />
    </div>
  );
}

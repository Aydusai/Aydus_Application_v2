import { redirect } from "next/navigation";
import { requireUser, can, PERMISSIONS, EMPLOYEE_DEFAULT_PERMISSIONS } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { AdminNav, PermissionMatrix } from "../admin-client";

export default async function PermissionsPage() {
  const user = await requireUser();
  if (!can(user, "permissions.manage")) redirect("/?denied=1");

  // Fetch non-superadmin users with their individual + role permissions.
  // External logins are only visible to the Super Admin.
  const isSuper = user.role === "SUPER_ADMIN";

  // Backfill: grant all existing employees the current default permissions they
  // may be missing (idempotent — skipDuplicates makes it safe to run every time).
  if (isSuper) {
    const defaultPerms = await prisma.permission.findMany({
      where: { key: { in: EMPLOYEE_DEFAULT_PERMISSIONS as unknown as string[] } },
      select: { id: true },
    });
    if (defaultPerms.length > 0) {
      const allEmployees = await prisma.user.findMany({
        where: { userType: "EMPLOYEE", status: "ACTIVE" },
        select: { id: true },
      });
      await prisma.userPermission.createMany({
        data: allEmployees.flatMap((u) => defaultPerms.map((p) => ({ userId: u.id, permissionId: p.id }))),
        skipDuplicates: true,
      });
    }
  }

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
    <div>
      <AdminNav userPermissions={user.permissions} />
      <h1 style={{ fontSize: "clamp(30px,5vw,42px)", marginBottom: 10 }}>Permissions.</h1>
      <p className="serif muted" style={{ fontSize: 18, margin: "0 0 28px", maxWidth: "56ch" }}>
        Control individual permissions for each employee.
      </p>

      <PermissionMatrix
        employees={employees.map((e) => ({ id: e.id, name: e.name, email: e.email }))}
        permissions={PERMISSIONS.map((p) => ({ key: p.key, label: p.label, description: p.description, category: p.category }))}
        grants={grants}
      />
    </div>
  );
}

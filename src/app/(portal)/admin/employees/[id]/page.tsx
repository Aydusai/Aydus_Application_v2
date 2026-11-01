import { notFound, redirect } from "next/navigation";
import { requireUser, can, isAdminAccess, toISODate, VISIBLE_PERMISSIONS } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { EmployeeForm, DeleteEmployeeButton, ResetPasswordButton, PermissionMatrix } from "../../admin-client";
import { StudioHead } from "../../../studio";

export default async function EditEmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const canManage = can(user, "users.manage");
  const canPermissions = can(user, "permissions.manage");
  if ((!canManage && !canPermissions) || !isAdminAccess(user)) redirect("/?denied=1");

  const { id } = await params;
  const [employee, roles] = await Promise.all([
    prisma.user.findUnique({
      where: { id },
      include: {
        role: { include: { permissions: { include: { permission: true } } } },
        userPermissions: { include: { permission: true } },
      },
    }),
    prisma.role.findMany({ orderBy: { name: "asc" } }),
  ]);
  if (!employee) notFound();
  // External logins' permissions are the Super Admin's to set, as on the old Permissions page.
  const showPermissions = canPermissions && employee.role.name !== "SUPER_ADMIN" && (user.role === "SUPER_ADMIN" || employee.userType !== "EXTERNAL");
  const grants = {
    [employee.id]: Array.from(new Set([
      ...employee.role.permissions.map((rp) => rp.permission.key),
      ...employee.userPermissions.map((up) => up.permission.key),
    ])),
  };

  // Deletable only if it's not the current user and not the Super Admin account.
  const canDelete = employee.id !== user.id && employee.role.name !== "SUPER_ADMIN";

  return (
    <div className="studio-page" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <StudioHead title={employee.name || "Edit employee"} tint="blue" subtitle={employee.email} back={{ href: "/admin/employees", label: "Back to Administration" }}>
        {canManage && employee.role.name !== "SUPER_ADMIN" && <ResetPasswordButton userId={employee.id} userEmail={employee.email} />}
      </StudioHead>
      {canManage && (
      <section className="studio-card">
      <h2 className="studio-card-title" style={{ marginBottom: 16 }}>Details</h2>

      <EmployeeForm
        roles={roles.map((r) => ({ id: r.id, label: r.label }))}
        mode="edit"
        userId={employee.id}
        canAssignRole={can(user, "users.manage")}
        initial={{
          name: employee.name ?? "",
          email: employee.email,
          joinDate: employee.joinDate ? toISODate(employee.joinDate) : "",
          annualEntitlement: employee.annualEntitlement,
          roleId: employee.roleId,
          status: employee.status as "ACTIVE" | "EXITED",
          exitDate: employee.exitDate ? toISODate(employee.exitDate) : "",
          userType: employee.userType as "EMPLOYEE" | "EXTERNAL",
          // The form submits every field, so these have to be loaded - omitting
          // them would silently wipe the record on any save.
          employmentType: (employee.employmentType ?? "") as "" | "FULL_TIME" | "INTERNSHIP" | "FREELANCE",
          personalEmail: employee.personalEmail ?? "",
          dateOfBirth: employee.dateOfBirth ? toISODate(employee.dateOfBirth) : "",
          workMode: employee.workMode as "OFFICE" | "REMOTE",
          gender: (employee.gender ?? "") as "" | "FEMALE" | "MALE",
          // Bank details and PAN are no longer part of this form, and the save
          // action never writes them, so the stored values stay as they are.
        }}
      />

      {canDelete && (
        <DeleteEmployeeButton userId={employee.id} userLabel={employee.name || employee.email} />
      )}
      </section>
      )}

      {showPermissions && (
        <>
          <div style={{ padding: "10px 4px 0" }}>
            <h2 className="studio-card-title">Permissions</h2>
            <p style={{ margin: "4px 0 0", fontSize: 14.5, color: "var(--soft)" }}>Switch on what {employee.name?.split(" ")[0] || "they"} can do. Changes apply within a minute.</p>
          </div>
          <PermissionMatrix
            single
            employees={[{ id: employee.id, name: employee.name, email: employee.email }]}
            permissions={VISIBLE_PERMISSIONS.map((p) => ({ key: p.key, label: p.label, description: p.description, category: p.category }))}
            grants={grants}
          />
        </>
      )}
    </div>
  );
}

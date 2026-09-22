import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireUser, can, toISODate } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { AdminNav, EmployeeForm, DeleteEmployeeButton } from "../../admin-client";

export default async function EditEmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, "users.manage")) redirect("/?denied=1");

  const { id } = await params;
  const [employee, roles] = await Promise.all([
    prisma.user.findUnique({ where: { id }, include: { role: true } }),
    prisma.role.findMany({ orderBy: { name: "asc" } }),
  ]);
  if (!employee) notFound();

  // Deletable only if it's not the current user and not the Super Admin account.
  const canDelete = employee.id !== user.id && employee.role.name !== "SUPER_ADMIN";

  return (
    <div>
      <AdminNav userPermissions={user.permissions} />
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
        <h1 style={{ fontSize: "clamp(28px,5vw,40px)" }}>Edit employee.</h1>
        <Link href="/admin/employees" className="link" style={{ fontSize: 13 }}>Back to list</Link>
      </div>
      <p className="faint" style={{ fontSize: 13, margin: "0 0 26px" }}>{employee.email}</p>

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
          // The form submits every field, so these have to be loaded — omitting
          // them would silently wipe the record on any save.
          employmentType: (employee.employmentType ?? "") as "" | "FULL_TIME" | "INTERNSHIP" | "FREELANCE",
          personalEmail: employee.personalEmail ?? "",
          dateOfBirth: employee.dateOfBirth ? toISODate(employee.dateOfBirth) : "",
          // Bank details and PAN are no longer part of this form, and the save
          // action never writes them, so the stored values stay as they are.
        }}
      />

      {canDelete && (
        <DeleteEmployeeButton userId={employee.id} userLabel={employee.name || employee.email} />
      )}
    </div>
  );
}

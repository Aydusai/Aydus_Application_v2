import { notFound, redirect } from "next/navigation";
import { requireUser, can, isAdminAccess, toISODate, VISIBLE_PERMISSIONS, accessOf } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { EmployeeForm, DeleteEmployeeButton, ResetPasswordButton, PermissionMatrix, AdminHead } from "../../admin-client";
import { OnboardRequestButton } from "../../requests/requests-client";
import { canManageAccess } from "@/lib/access/guard";
import { getPersonAccess } from "@/lib/access/queries";
import { PersonAccess } from "@/app/(portal)/access/people/[id]/person-client";
import { AccessPermissionToggle } from "./access-permission-toggle";
import { KycCard } from "./kyc-card";

export default async function EditEmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const canManage = can(user, "users.manage");
  const canPermissions = can(user, "permissions.manage");
  if ((!canManage && !canPermissions) || !isAdminAccess(user)) redirect("/?denied=1");

  const { id } = await params;
  const [employee, roles, accessData] = await Promise.all([
    prisma.user.findUnique({
      where: { id },
      include: {
        role: { include: { permissions: { include: { permission: true } } } },
        userPermissions: { include: { permission: true } },
      },
    }),
    prisma.role.findMany({ orderBy: { name: "asc" } }),
    getPersonAccess(id),
  ]);
  if (!employee) notFound();
  // A joining request isn't on the team yet: its tools wait until someone presses Onboard.
  const isRequest = employee.status === "REQUESTED";
  const showAccess = canManageAccess(user) && employee.role.name !== "SUPER_ADMIN" && !!accessData && !isRequest;
  // Whoever can toggle permissions can also hand out Tool access, even before they have it themselves
  // (otherwise only the Super Admin could ever switch it on for the first person).
  const showAccessToggle = canPermissions && employee.role.name !== "SUPER_ADMIN" && !isRequest;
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
    <div className="studio-page fl-page" style={{ maxWidth: 820, gap: 32 }}>
      <AdminHead
        userPermissions={user.permissions}
        title={employee.name || "Edit employee"}
        sub={employee.email}
        back={{ href: "/admin/employees", label: "Administration" }}
      >
        {canManage && employee.userType === "EMPLOYEE" && <a href="#kyc" className="btn btn-ghost">KYC documents</a>}
        {canManage && employee.role.name !== "SUPER_ADMIN" && <ResetPasswordButton userId={employee.id} userEmail={employee.email} />}
      </AdminHead>
      {isRequest && (
        <div role="status" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "14px 16px", border: "1px solid var(--line, #E4E1DA)", borderRadius: 12, background: "var(--card, #fff)" }}>
          <div>
            <div style={{ fontWeight: 600 }}>Joining request</div>
            <div className="soft" style={{ fontSize: 13.5, marginTop: 2 }}>They sent their joining form. Check the details and KYC below, then press Onboard to add them to the team and pick their tools.</div>
          </div>
          {canManage && <OnboardRequestButton userId={employee.id} />}
        </div>
      )}
      {canManage && (
      <section aria-labelledby="details-h">
      <h2 id="details-h" className="fl-h" style={{ marginBottom: 12 }}>Details</h2>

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

      {canManage && employee.userType === "EMPLOYEE" && <KycCard userId={employee.id} viewer={user} personEmail={employee.email} />}

      {showPermissions && (
        <>
          <div style={{ marginBottom: -16 }}>
            <h2 className="fl-h" style={{ margin: 0 }}>Permissions</h2>
            <p className="fl-sub" style={{ fontSize: 12.5 }}>Switch on what {employee.name?.split(" ")[0] || "they"} can do. Changes apply within a minute.</p>
          </div>
          <PermissionMatrix
            single
            employees={[{ id: employee.id, name: employee.name, email: employee.email }]}
            permissions={VISIBLE_PERMISSIONS.filter((p) => p.key !== "access.manage").map((p) => ({ key: p.key, label: p.label, description: p.description, category: p.category }))}
            grants={grants}
          />
        </>
      )}

      {(showAccess || showAccessToggle) && (
        <>
          <div id="access" style={{ padding: "10px 4px 0", scrollMarginTop: 16 }}>
            <h2 className="studio-card-title">Access</h2>
            <p style={{ margin: "4px 0 0", fontSize: 14.5, color: "var(--soft)" }}>Job role, checks, tool access, and onboarding or offboarding runs.</p>
          </div>
          {canPermissions && (
            <section className="studio-card">
              <AccessPermissionToggle userId={employee.id} initialOn={grants[employee.id].includes("access.manage")} viaAdmin={accessOf(grants[employee.id]) === "ADMIN"} />
            </section>
          )}
          {showAccess && accessData && <PersonAccess data={accessData} />}
        </>
      )}
    </div>
  );
}

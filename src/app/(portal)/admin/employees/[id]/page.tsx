import { notFound, redirect } from "next/navigation";
import { requireUser, can, isAdminAccess, toISODate, fmtDate, VISIBLE_PERMISSIONS, needsLeaveGrant } from "@/lib/core";
import { managerIdsOf } from "@/lib/attendance-leave";
import { prisma } from "@/lib/prisma";
import { EmployeeForm, DeleteEmployeeButton, ResetPasswordButton, PermissionMatrix, AdminHead } from "../../admin-client";
import Link from "next/link";
import { canManageAccess } from "@/lib/access/guard";
import { getPersonAccess, getRunSnapshot } from "@/lib/access/queries";
import { canDecide } from "@/lib/access/approvals";
import { PersonAccess, type ShownRun } from "@/app/(portal)/access/people/[id]/person-client";
import { SectionFlash } from "./section-flash";
import { KycCard } from "./kyc-card";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function EditEmployeePage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ run?: string | string[] }>;
}) {
  const user = await requireUser();
  const canManage = can(user, "users.manage");
  const canPermissions = can(user, "permissions.manage");
  // Tool access moved here from its own page, so whoever may manage access can
  // open a person too, and sees only the Access part below.
  const canAccess = canManageAccess(user);
  if (!(((canManage || canPermissions) && isAdminAccess(user)) || canAccess)) redirect("/?denied=1");

  const { id } = await params;
  const pickedRun = (await searchParams).run;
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
  const agreements = canManage && isAdminAccess(user)
    ? await prisma.signedAgreement.findMany({
        where: { userId: id }, orderBy: { signedAt: "desc" },
        select: { id: true, title: true, templateVersion: true, method: true, signedAt: true },
      })
    : [];
  if (!employee || employee.deletedAt) notFound();
  // A joining request isn't on the team yet: its tools wait until someone presses Onboard.
  const isRequest = employee.status === "REQUESTED";
  const showAccess = canAccess && employee.role.name !== "SUPER_ADMIN" && !!accessData && !isRequest;
  // Their latest run (or one picked from the earlier list), shown live on this page now the Runs tab is gone.
  let shownRun: ShownRun | null = null;
  if (showAccess && accessData) {
    const latest = accessData.runs.find((r) => !r.dryRun) ?? accessData.runs[0];
    const wanted = typeof pickedRun === "string" && accessData.runs.some((r) => r.id === pickedRun) ? pickedRun : latest?.id;
    const snapshot = wanted ? await getRunSnapshot(wanted) : null;
    if (snapshot) {
      const raw = await prisma.accessRun.findUnique({ where: { id: snapshot.id }, select: { userId: true, startedById: true } });
      const mayDecide = snapshot.status === "AWAITING_APPROVAL" && !!raw && (await canDecide(user.id, raw));
      shownRun = { snapshot, mayDecide, latest: snapshot.id === latest?.id };
    }
  }
  // Administration (admin.access) holders set everyone's switches, Administration included; a
  // joining request doesn't get it until they're onboarded.
  // External logins' permissions are the Super Admin's to set, as on the old Permissions page.
  const showPermissions = canPermissions && employee.role.name !== "SUPER_ADMIN" && (user.role === "SUPER_ADMIN" || employee.userType !== "EXTERNAL");
  // Request leave is only a switch for interns and freelancers (full-time
  // people always have it), and only their own grant counts, never a role's.
  const leaveSwitch = needsLeaveGrant(employee.employmentType);
  const hasManager = leaveSwitch ? (await managerIdsOf(employee.id)).length > 0 : true;
  const grants = {
    [employee.id]: Array.from(new Set([
      ...employee.role.permissions.map((rp) => rp.permission.key).filter((k) => k !== "timeoff.request"),
      ...employee.userPermissions.map((up) => up.permission.key),
    ])),
  };
  const shownPermissions = VISIBLE_PERMISSIONS
    .filter((p) => !(p.key === "timeoff.request" && !leaveSwitch))
    // A joining request isn't on the team yet: Administration waits until they're onboarded.
    .filter((p) => !(isRequest && p.key === "admin.access"));

  // Deletable only if it's not the current user and not the Super Admin account.
  const canDelete = employee.id !== user.id && employee.role.name !== "SUPER_ADMIN";

  const DETAILS_ICON = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4.5-6 8-6s7 2 8 6" /></svg>;
  const PERMS_ICON = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6z" /></svg>;
  const first = employee.name?.trim().split(/\s+/)[0] || "they";

  return (
    <div className="pg">
      <SectionFlash />
      <AdminHead
        userPermissions={user.permissions}
        title={employee.name || "Edit employee"}
        sub={employee.email}
        back={{ href: "/admin/employees", label: "Administration" }}
      >
        {canManage && employee.role.name !== "SUPER_ADMIN" && <ResetPasswordButton userId={employee.id} userEmail={employee.email} />}
      </AdminHead>
      <div className="pg-body">
      {isRequest && (
        <section className="pg-card" role="status">
          <div className="pg-card-head">
            <div className="pg-card-titles">
              <h2 className="pg-card-title">Joining form</h2>
              <div className="pg-card-sub">They sent their joining form. Review it, then press Onboard to add them to the team and give their tools.</div>
            </div>
            {canManage && <Link href={`/admin/onboard/${employee.id}`} className="pg-btn primary">Onboard</Link>}
          </div>
        </section>
      )}
      {canManage && (
      <section className="pg-card adm2-sec" id="details" aria-labelledby="details-h">
        <div className="pg-card-head">
          <span className="pg-ico">{DETAILS_ICON}</span>
          <div className="pg-card-titles"><h2 id="details-h" className="pg-card-title">Details</h2></div>
        </div>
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
            designation: employee.designation ?? "",
            // Bank details and PAN are no longer part of this form, and the save
            // action never writes them, so the stored values stay as they are.
          }}
        />
      </section>
      )}

      {canManage && employee.userType === "EMPLOYEE" && (
        <div id="kyc" className="adm2-sec">
          <KycCard userId={employee.id} viewer={user} personEmail={employee.email} />
        </div>
      )}

      {canManage && isAdminAccess(user) && agreements.length > 0 && (
        <section className="pg-card adm2-sec" id="agreement" aria-labelledby="agr-card-h">
          <div className="pg-card-head">
            <div className="pg-card-titles">
              <h2 id="agr-card-h" className="pg-card-title">Agreement</h2>
              <div className="pg-card-sub">Signed on the joining link.</div>
            </div>
          </div>
          <div className="sb-scroll">
            <table className="sb-t">
              <tbody>
                {agreements.map((a) => (
                  <tr key={a.id}>
                    <td className="clm-strong">{a.title} <span className="clm-sub">v{a.templateVersion}</span></td>
                    <td className="clm-nowrap">{fmtDate(a.signedAt)}</td>
                    <td className="clm-nowrap">{a.method === "UPLOADED" ? "Signed on paper, uploaded" : a.method === "DRAWN" ? "Signed on screen" : "Typed signature"}</td>
                    <td className="clm-acts"><a className="fl-btn ghost sm" href={`/api/agreements/${a.id}`} target="_blank" rel="noopener noreferrer">View</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {showPermissions && (
        <section className="pg-card adm2-sec" id="permissions" aria-labelledby="perms-h">
          <div className="pg-card-head">
            <span className="pg-ico">{PERMS_ICON}</span>
            <div className="pg-card-titles">
              <h2 id="perms-h" className="pg-card-title">Permissions</h2>
              <div className="pg-card-sub">Switch on what {first} can do. Changes apply within a minute.</div>
            </div>
          </div>
          <PermissionMatrix
            single
            employees={[{ id: employee.id, name: employee.name, email: employee.email }]}
            permissions={shownPermissions.map((p) => ({ key: p.key, label: p.label, description: p.description, category: p.category }))}
            grants={grants}
            blockedOn={hasManager ? undefined : { "timeoff.request": `${first === "they" ? "This person has" : `${first} has`} no manager yet, and leave requests go to their manager. Assign a manager first (Employees list, Managers column), then turn this on.` }}
          />
        </section>
      )}

      {/* Offboarding and runs only: checks are asked on the Onboard page, and tools show under Apps and roles. */}
      {showAccess && accessData && (
        <div className="adm2-legacy adm2-sec" id="tools">
          <div id="access" style={{ scrollMarginTop: 16 }} />
          <PersonAccess data={accessData} run={shownRun} />
        </div>
      )}

      {canManage && canDelete && (
        <DeleteEmployeeButton userId={employee.id} userLabel={employee.name || employee.email} offboarded={employee.status === "EXITED"} />
      )}
      </div>
    </div>
  );
}

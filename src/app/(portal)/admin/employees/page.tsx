import { redirect } from "next/navigation";
import { requireUser, can, fmtDate, accessOf, isAdminAccess } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { AddPersonButton, PendingInvites, AdminHead } from "../admin-client";
import { PeopleSection, type PersonRow, type ManagerOption, type RowMenuRights } from "../people-table";
import { ExternalLogins, type ExternalRow } from "./external-logins";
import { canManageAccess } from "@/lib/access/guard";
import { LIVE_GRANT_STATUSES, stageOf } from "@/lib/access/plan";
import { adminTabsFor } from "../tabs";

export const dynamic = "force-dynamic";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "16 Dec": day and month, for birthdays and recent dates. */
const dayMonth = (d: Date) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;

export default async function EmployeesPage() {
  const user = await requireUser();
  // Two levels here: view the lists, or manage them (which includes resetting a
  // password). The Super Admin account isn't listed, so it can't be reset here.
  const canManage = can(user, "users.manage");
  const canPermissions = can(user, "permissions.manage");
  const canView = canManage || canPermissions || can(user, "users.view");
  // Tool access moved into Administration: whoever may manage access sees this
  // list too (it replaced Tool access › People), and opens people for their tools.
  const canAccess = canManageAccess(user);
  if (!((canView && isAdminAccess(user)) || canAccess)) redirect("/?denied=1");
  // ⋯ opens a person's page: details and password (manage), permissions (toggle permissions), tools (access).
  const canOpen = canManage || canPermissions || canAccess;
  // The row ⋯ menu jumps to one section each, shown only where the person page shows it.
  const adminView = (canManage || canPermissions) && isAdminAccess(user);
  const rowMenu: RowMenuRights = {
    details: canManage && adminView,
    kyc: canManage && adminView,
    permissions: canPermissions && adminView,
    tools: canAccess,
  };
  // Who approves whose Leave / WFH (was the Managers tab): the same check as
  // setEmployeeManagersAction, which every Administration viewer passes.
  const canSetManagers = isAdminAccess(user);

  const [users, roles, invites, onboardingInvites, forms, tabs] = await Promise.all([
    // The Super Admin is the portal's own account, not a member of staff - it
    // has no real join date, no exit date and no meaningful Active/Exited
    // status, so listing it among people just invited confusion.
    prisma.user.findMany({
      // Joining forms wait under Pending invites until someone presses Onboard.
      // Deleted people (soft delete) stay in the database but leave the list.
      where: { role: { name: { not: "SUPER_ADMIN" } }, status: { not: "REQUESTED" }, deletedAt: null },
      orderBy: [{ status: "asc" }, { name: "asc" }],
      include: {
        userPermissions: { select: { permission: { select: { key: true } } } },
        jobRole: { select: { name: true } },
        managers: { select: { managerId: true }, orderBy: { createdAt: "asc" } },
        // For "Exited, access left": people who've left but still hold tools.
        accessGrants: { where: { status: { in: LIVE_GRANT_STATUSES } }, select: { status: true } },
      },
    }),
    prisma.role.findMany({ orderBy: { name: "asc" } }),
    canManage
      ? prisma.employeeInvite.findMany({ where: { usedAt: null, revokedAt: null }, orderBy: { createdAt: "desc" } })
      : Promise.resolve([]),
    canManage
      ? prisma.onboardingInvite.findMany({ where: { usedAt: null, revokedAt: null }, orderBy: { createdAt: "desc" } })
      : Promise.resolve([]),
    canManage
      ? prisma.user.findMany({
          where: { status: "REQUESTED", userType: "EMPLOYEE", deletedAt: null },
          orderBy: { createdAt: "desc" },
          select: { id: true, name: true, email: true, personalEmail: true, employmentType: true, createdAt: true, userPermissions: { select: { permission: { select: { key: true } } } } },
        })
      : Promise.resolve([]),
    adminTabsFor(user),
  ]);
  const now = new Date();
  const pendingInvites = invites.map((i) => ({
    id: i.id, email: i.email, employmentType: i.employmentType, sentTo: i.sentTo, access: (i.access === "ADMIN" ? "ADMIN" : "EMPLOYEE") as "ADMIN" | "EMPLOYEE",
    createdAt: dayMonth(i.createdAt), expiresAt: fmtDate(i.expiresAt), expired: i.expiresAt < now,
  }));
  const intakeLinks = onboardingInvites.map((i) => ({
    id: i.id, employmentType: i.employmentType, name: i.inviteName?.trim() || null, designation: i.designation?.trim() || null,
    createdAt: dayMonth(i.createdAt), expiresAt: fmtDate(i.expiresAt), expired: i.expiresAt < now,
  }));
  const submitted = forms.map((f) => ({
    id: f.id, email: f.email, name: f.name?.trim() || f.email, employmentType: f.employmentType, personalEmail: f.personalEmail,
    submittedAt: dayMonth(f.createdAt), access: accessOf(f.userPermissions.map((g) => g.permission.key)),
  }));
  // Super Admin is the portal's own account, not a role to hand out.
  const roleOptions = roles
    .filter((r) => r.name !== "SUPER_ADMIN")
    .map((r) => ({ id: r.id, label: r.label }));

  const employees = users.filter((u) => u.userType !== "EXTERNAL");
  const managerIdsOf = (u: (typeof users)[number]) =>
    [...new Set([...(u.managerId ? [u.managerId] : []), ...u.managers.map((m) => m.managerId)])];
  const rows: PersonRow[] = employees.map((u) => ({
    id: u.id,
    name: u.name?.trim() || u.email,
    email: u.email,
    personalEmail: u.personalEmail,
    type: u.employmentType,
    role: u.designation?.trim() || u.jobRole?.name || null,
    joined: u.joinDate ? fmtDate(u.joinDate) : null,
    birthday: u.dateOfBirth ? dayMonth(u.dateOfBirth) : null,
    left: u.status === "EXITED" && u.exitDate ? fmtDate(u.exitDate) : null,
    exited: u.status === "EXITED",
    // Same rule as the old Tool access › People "Exited, access left" stage.
    toolsLeft: stageOf(u, u.accessGrants) === "ACCESS_LEFT" ? u.accessGrants.length : 0,
    access: accessOf(u.userPermissions.map((g) => g.permission.key)),
    managerIds: managerIdsOf(u),
    isMe: u.id === user.id,
  }));
  // Anyone can be picked as a manager who's an active employee (as on the old Managers tab).
  const managerOptions: ManagerOption[] = employees
    .filter((u) => u.status === "ACTIVE")
    .map((u) => ({ id: u.id, name: u.name?.trim() || u.email, email: u.email }));
  const managerNames: Record<string, string> = Object.fromEntries(users.map((u) => [u.id, u.name?.trim() || u.email]));
  const missing = [...new Set(rows.flatMap((r) => r.managerIds))].filter((id) => !managerNames[id]);
  if (missing.length) {
    const extra = await prisma.user.findMany({ where: { id: { in: missing } }, select: { id: true, name: true, email: true } });
    for (const u of extra) managerNames[u.id] = u.name?.trim() || u.email;
  }

  const externals: ExternalRow[] = users.filter((u) => u.userType === "EXTERNAL").map((u) => ({
    id: u.id, name: u.name?.trim() || u.email, email: u.email, exited: u.status === "EXITED",
  }));

  return (
    <div className="pg">
      <AdminHead userPermissions={user.permissions} {...tabs}>
        {/* Attendance upload/export, leave balances and public holidays live on the Attendance screen, for admins. */}
        {canManage && <AddPersonButton roles={roleOptions} canGrantAdmin={canPermissions} />}
      </AdminHead>
      <div className="pg-body">
        <PeopleSection people={rows} canOpen={rowMenu} canSetAccess={canPermissions} canSetManagers={canSetManagers}
          managerOptions={managerOptions} managerNames={managerNames} />
        {canManage && <PendingInvites forms={submitted} invites={pendingInvites} intakeLinks={intakeLinks} canSetAccess={canPermissions} />}
        {externals.length > 0 && <ExternalLogins people={externals} canOpen={canOpen} />}
      </div>
    </div>
  );
}

import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, can, fmtDate, accessOf, isAdminAccess } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { AddPersonButton, InvitePersonButton, PendingInvites, OnboardingInviteButton, PendingOnboardingInvites, AdminHead } from "../admin-client";
import { PeopleSection, type PersonRow } from "../people-table";

const EMPLOYMENT_TYPE_LABEL: Record<string, string> = {
  FULL_TIME: "Full time",
  INTERNSHIP: "Internship",
  FREELANCE: "Freelance",
};

/**
 * Where KYC paperwork lives. The portal only links to it - Google decides who
 * can open it, so the link isn't a secret and can sit in the repo. To point it
 * somewhere else, change it here.
 */
const KYC_FOLDER_URL =
  "https://drive.google.com/drive/folders/1qzgtAY_GFlnh1fpTYBsvle9XbV_yLK6G?usp=drive_link";

type Person = {
  id: string; name: string | null; email: string; status: string; userType: string;
  joinDate: Date | null; exitDate: Date | null; personalEmail: string | null;
  employmentType: string | null; dateOfBirth: Date | null;
};

export default async function EmployeesPage() {
  const user = await requireUser();
  // Two levels here: view the lists, or manage them (which includes resetting a
  // password). The Super Admin account isn't listed, so it can't be reset here.
  const canManage = can(user, "users.manage");
  const canPermissions = can(user, "permissions.manage");
  const canView = canManage || canPermissions || can(user, "users.view");
  if (!canView || !isAdminAccess(user)) redirect("/?denied=1");
  // ⋯ opens a person's page: details and password (manage), permissions (toggle permissions).
  const canOpen = canManage || canPermissions;

  const [users, roles, invites, onboardingInvites] = await Promise.all([
    // The Super Admin is the portal's own account, not a member of staff - it
    // has no real join date, no exit date and no meaningful Active/Exited
    // status, so listing it among people just invited confusion.
    prisma.user.findMany({
      where: { role: { name: { not: "SUPER_ADMIN" } } },
      orderBy: [{ status: "asc" }, { name: "asc" }],
      include: { userPermissions: { select: { permission: { select: { key: true } } } } },
    }),
    prisma.role.findMany({ orderBy: { name: "asc" } }),
    canManage
      ? prisma.employeeInvite.findMany({
          where: { usedAt: null, revokedAt: null },
          orderBy: { createdAt: "desc" },
        })
      : Promise.resolve([]),
    canManage
      ? prisma.onboardingInvite.findMany({
          where: { usedAt: null, revokedAt: null },
          orderBy: { createdAt: "desc" },
        })
      : Promise.resolve([]),
  ]);
  const now = new Date();
  const pendingInvites = invites.map((i) => ({
    id: i.id, email: i.email, employmentType: i.employmentType, sentTo: i.sentTo, access: (i.access === "ADMIN" ? "ADMIN" : "EMPLOYEE") as "ADMIN" | "EMPLOYEE",
    createdAt: fmtDate(i.createdAt), expiresAt: fmtDate(i.expiresAt), expired: i.expiresAt < now,
  }));
  const pendingOnboardingInvites = onboardingInvites.map((i) => ({
    id: i.id, employmentType: i.employmentType,
    createdAt: fmtDate(i.createdAt), expiresAt: fmtDate(i.expiresAt), expired: i.expiresAt < now,
  }));
  // Super Admin is the portal's own account, not a role to hand out. Offering it
  // here was a dead end: assigning it dropped that person out of this list, with
  // no way left to edit or demote them.
  const roleOptions = roles
    .filter((r) => r.name !== "SUPER_ADMIN")
    .map((r) => ({ id: r.id, label: r.label }));

  const employees = users.filter((u) => u.userType !== "EXTERNAL");
  const rows: PersonRow[] = employees.map((u) => ({
    id: u.id,
    name: u.name?.trim() || u.email,
    email: u.email,
    personalEmail: u.personalEmail,
    type: u.employmentType,
    joined: u.joinDate ? fmtDate(u.joinDate) : null,
    birthday: u.dateOfBirth ? fmtDate(u.dateOfBirth) : null,
    left: u.status === "EXITED" && u.exitDate ? fmtDate(u.exitDate) : null,
    exited: u.status === "EXITED",
    access: accessOf(u.userPermissions.map((g) => g.permission.key)),
    isMe: u.id === user.id,
  }));
  const externals = users.filter((u) => u.userType === "EXTERNAL");

  return (
    <div className="studio-page fl-page" style={{ maxWidth: 980 }}>
      <AdminHead
        userPermissions={user.permissions}
        sub="Everyone on the team. Open someone with ⋯ to edit their details, reset their password or change what they can do."
      >
        <a href={KYC_FOLDER_URL} target="_blank" rel="noopener noreferrer" className="fl-btn ghost" style={{ boxShadow: "none", color: "#D0CDE0" }}>
          View KYC documents
          <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 3h6v6M10 14L21 3M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6" /></svg>
        </a>
        {/* Managers and Public holidays are tabs under the title. Attendance upload/export and leave balances live on the Attendance and Leaves & WFH screens, for admins. */}
        {canManage && <InvitePersonButton canGrantAdmin={canPermissions} />}
        {canManage && <OnboardingInviteButton />}
        {canManage && <AddPersonButton roles={roleOptions} canGrantAdmin={canPermissions} />}
      </AdminHead>

      <PeopleSection people={rows} canOpen={canOpen} canSetAccess={canPermissions} />

      {canManage && <PendingInvites invites={pendingInvites} typeLabels={EMPLOYMENT_TYPE_LABEL} />}
      {canManage && <PendingOnboardingInvites invites={pendingOnboardingInvites} typeLabels={EMPLOYMENT_TYPE_LABEL} />}

      {externals.length > 0 && (
        <section aria-labelledby="ext-h">
          <div className="ops-sec-head">
            <h2 id="ext-h" className="fl-h">External logins</h2>
            <span className="n">{externals.length}</span>
          </div>
          <PeopleTable people={externals} canOpen={canOpen} leave={false} />
        </section>
      )}
    </div>
  );
}

/**
 * `leave` distinguishes the two tables: staff carry employment type, dates and
 * personal email, while an external login is just an account with a status.
 */
function PeopleTable({ people, canOpen, leave }: { people: Person[]; canOpen: boolean; leave?: boolean }) {
  // The exit-date column is dead weight on a list that's all active people -
  // every cell reads "-". Shown only once there's an exited person to explain.
  const showDOE = people.some((u) => u.status === "EXITED");
  return (
    <div className="ops-scroll">
      <table className="ops-table auto" style={{ minWidth: leave ? 940 : 460 }}>
        <thead>
          <tr>
            <th>Name</th>
            {leave && <th>Employment type</th>}
            {leave && <th>Personal email</th>}
            {leave && <th>DOB</th>}
            {leave && <th>DOJ</th>}
            {leave && showDOE && <th>DOE</th>}
            <th>Status</th><th><span className="sr-only">Options</span></th>
          </tr>
        </thead>
        <tbody>
          {people.map((u) => (
            <tr key={u.id}>
              <td>
                <div style={{ fontWeight: 500 }}>{u.name || "-"}</div>
                <div className="soft" style={{ fontSize: 12.5 }}>{u.email}</div>
              </td>
              {leave && (
                <td>
                  {u.employmentType ? EMPLOYMENT_TYPE_LABEL[u.employmentType] ?? u.employmentType : <span className="soft">-</span>}
                </td>
              )}
              {leave && (
                <td>
                  {u.personalEmail || <span className="soft">-</span>}
                </td>
              )}
              {leave && <td>{u.dateOfBirth ? fmtDate(u.dateOfBirth) : "-"}</td>}
              {leave && <td>{u.joinDate ? fmtDate(u.joinDate) : "-"}</td>}
              {leave && showDOE && <td>{u.status === "EXITED" && u.exitDate ? fmtDate(u.exitDate) : "-"}</td>}
              <td>
                <span className="fl-chip">{u.status === "ACTIVE" ? "Active" : "Exited"}</span>
              </td>
              <td className="r">
                {canOpen && (
                  <Link href={`/admin/employees/${u.id}`} className="ops-rowdots" aria-label={`Open ${u.name || u.email}`} title="Open">
                    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>
                  </Link>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

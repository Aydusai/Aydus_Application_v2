import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, can, fmtDate, accessOf, isAdminAccess } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { AddPersonButton, InvitePersonButton, PendingInvites } from "../admin-client";
import { StudioHead } from "../../studio";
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

  const [users, roles, invites] = await Promise.all([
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
  ]);
  const now = new Date();
  const pendingInvites = invites.map((i) => ({
    id: i.id, email: i.email, employmentType: i.employmentType, sentTo: i.sentTo, access: (i.access === "ADMIN" ? "ADMIN" : "EMPLOYEE") as "ADMIN" | "EMPLOYEE",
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
    <div className="studio-page" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <StudioHead title="Administration" tint="blue" subtitle="Everyone on the team. Open someone with ⋯ to edit their details, reset their password or change what they can do.">
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <a href={KYC_FOLDER_URL} target="_blank" rel="noopener noreferrer" className="btn btn-ghost" style={{ textDecoration: "none" }}>
            View KYC documents
          </a>
          {/* Who approves whose Leave/WFH requests — new, separate from this page. */}
          {canManage && (
            <Link href="/admin/managers" className="btn btn-ghost" style={{ textDecoration: "none" }}>
              Managers
            </Link>
          )}
          {/* Download online clock events as .xlsx — new, separate from this page. */}
          {canManage && (
            <Link href="/admin/attendance" className="btn btn-ghost" style={{ textDecoration: "none" }}>
              Export attendance
            </Link>
          )}
          {/* Everyone's leave balances and adjusting them — new, separate from this page. */}
          {canManage && (
            <Link href="/admin/leave-balances" className="btn btn-ghost" style={{ textDecoration: "none" }}>
              Leave balances
            </Link>
          )}
          {/* The Public Holiday calendar — new, separate from this page. */}
          {canManage && (
            <Link href="/admin/holidays" className="btn btn-ghost" style={{ textDecoration: "none" }}>
              Public holidays
            </Link>
          )}
          {canManage && <InvitePersonButton canGrantAdmin={canPermissions} />}
          {canManage && <AddPersonButton roles={roleOptions} canGrantAdmin={canPermissions} />}
        </div>
      </StudioHead>

      <PeopleSection people={rows} canOpen={canOpen} canSetAccess={canPermissions} />

      {canManage && <PendingInvites invites={pendingInvites} typeLabels={EMPLOYMENT_TYPE_LABEL} />}

      {externals.length > 0 && (
        <section className="studio-card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <h2 className="studio-card-title">External logins</h2>
            <span className="studio-count">{externals.length}</span>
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
    <div style={{ overflowX: "auto" }}>
      <table style={{ borderCollapse: "collapse", width: "100%", minWidth: leave ? 940 : 460 }}>
        <thead>
          <tr style={{ fontSize: 12, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--soft)" }}>
            <Th>Name</Th>
            {leave && <Th>Employment type</Th>}
            {leave && <Th>Personal email</Th>}
            {leave && <Th>DOB</Th>}
            {leave && <Th>DOJ</Th>}
            {leave && showDOE && <Th>DOE</Th>}
            <Th>Status</Th><Th />
          </tr>
        </thead>
        <tbody>
          {people.map((u) => (
            <tr key={u.id} style={{ borderTop: "1px solid var(--line)" }}>
              <td style={td}>
                <div style={{ fontSize: 15, fontWeight: 600 }}>{u.name || "-"}</div>
                <div className="faint" style={{ fontSize: 12.5 }}>{u.email}</div>
              </td>
              {leave && (
                <td style={td}>
                  {u.employmentType ? EMPLOYMENT_TYPE_LABEL[u.employmentType] ?? u.employmentType : <span className="faint">-</span>}
                </td>
              )}
              {leave && (
                <td style={td}>
                  {u.personalEmail || <span className="faint">-</span>}
                </td>
              )}
              {leave && <td style={td}>{u.dateOfBirth ? fmtDate(u.dateOfBirth) : "-"}</td>}
              {leave && <td style={td}>{u.joinDate ? fmtDate(u.joinDate) : "-"}</td>}
              {leave && showDOE && <td style={td}>{u.status === "EXITED" && u.exitDate ? fmtDate(u.exitDate) : "-"}</td>}
              <td style={td}>
                <span className={u.status === "ACTIVE" ? "badge badge-ok" : "badge"}>
                  {u.status === "ACTIVE" ? "Active" : "Exited"}
                </span>
              </td>
              <td style={{ ...td, textAlign: "right" }}>
                {canOpen && (
                  <Link href={`/admin/employees/${u.id}`} className="row-dots" aria-label={`Open ${u.name || u.email}`} title="Open">
                    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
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

function Th({ children }: { children?: React.ReactNode }) {
  return <th style={{ textAlign: "left", padding: "0 12px 12px 0", fontWeight: 600 }}>{children}</th>;
}
const td: React.CSSProperties = { padding: "14px 12px 14px 0", fontSize: 14, verticalAlign: "top" };

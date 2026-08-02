import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, can, fmtDate } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { AdminNav, EmployeeForm, ResetPasswordButton } from "../admin-client";

type Person = {
  id: string; name: string | null; email: string; status: string; userType: string;
  joinDate: Date | null; exitDate: Date | null; role: { label: string } | null;
};

export default async function EmployeesPage() {
  const user = await requireUser();
  if (!can(user, "users.manage") && !can(user, "roles.assign")) redirect("/?denied=1");
  const canManage = can(user, "users.manage");

  const [users, roles] = await Promise.all([
    // The Super Admin is the portal's own account, not a member of staff — it
    // has no real join date, no exit date and no meaningful Active/Exited
    // status, so listing it among people just invited confusion.
    prisma.user.findMany({
      where: { role: { name: { not: "SUPER_ADMIN" } } },
      orderBy: [{ status: "asc" }, { name: "asc" }],
      include: { role: true },
    }),
    prisma.role.findMany({ orderBy: { name: "asc" } }),
  ]);
  // Super Admin is the portal's own account, not a role to hand out. Offering it
  // here was a dead end: assigning it dropped that person out of this list, with
  // no way left to edit or demote them.
  const roleOptions = roles
    .filter((r) => r.name !== "SUPER_ADMIN")
    .map((r) => ({ id: r.id, label: r.label }));

  const employees = users.filter((u) => u.userType !== "EXTERNAL");
  const externals = users.filter((u) => u.userType === "EXTERNAL");

  return (
    <div>
      <AdminNav userPermissions={user.permissions} />
      <h1 style={{ fontSize: "clamp(30px,5vw,42px)", margin: "0 0 30px" }}>People.</h1>

      {canManage && (
        <div style={{ marginBottom: 40 }}>
          <h2 style={{ fontSize: 20, marginBottom: 14 }}>Add a person</h2>
          <EmployeeForm roles={roleOptions} mode="create" canAssignRole={can(user, "roles.assign")} />
        </div>
      )}

      <h2 style={{ fontSize: 20, marginBottom: 14 }}>All employees ({employees.length})</h2>
      <PeopleTable people={employees} canManage={canManage} leave />

      {externals.length > 0 && (
        <div style={{ marginTop: 40 }}>
          <h2 style={{ fontSize: 20, marginBottom: 14 }}>External logins ({externals.length})</h2>
          <PeopleTable people={externals} canManage={canManage} leave={false} />
        </div>
      )}
    </div>
  );
}

function PeopleTable({ people, canManage, leave }: { people: Person[]; canManage: boolean; leave?: boolean }) {
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ borderCollapse: "collapse", width: "100%", minWidth: leave ? 620 : 460 }}>
        <thead>
          <tr style={{ fontSize: 11, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--soft)" }}>
            <Th>Name</Th><Th>Role</Th>
            {leave && <Th>Joined</Th>}
            {leave && <Th>Exited</Th>}
            <Th>Status</Th><Th />
          </tr>
        </thead>
        <tbody>
          {people.map((u) => (
            <tr key={u.id} style={{ borderTop: "1px solid var(--line)" }}>
              <td style={td}>
                <div style={{ fontSize: 14.5, fontWeight: 500 }}>{u.name || "—"}</div>
                <div className="faint" style={{ fontSize: 12.5 }}>{u.email}</div>
              </td>
              <td style={td}>{u.role?.label ?? "—"}</td>
              {leave && <td style={td}>{u.joinDate ? fmtDate(u.joinDate) : "—"}</td>}
              {leave && <td style={td}>{u.status === "EXITED" && u.exitDate ? fmtDate(u.exitDate) : "—"}</td>}
              <td style={td}>
                <span className={u.status === "ACTIVE" ? "badge badge-ok" : "badge"}>
                  {u.status === "ACTIVE" ? "Active" : "Exited"}
                </span>
              </td>
              <td style={{ ...td, textAlign: "right" }}>
                {canManage && (
                  <div style={{ display: "inline-flex", alignItems: "center", gap: 12 }}>
                    <ResetPasswordButton userId={u.id} userEmail={u.email} />
                    <Link href={`/admin/employees/${u.id}`} className="link" style={{ fontSize: 13 }}>Edit</Link>
                  </div>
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

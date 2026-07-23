import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, can, fmtDate } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { AdminNav, EmployeeForm, ResetPasswordButton } from "../admin-client";

export default async function EmployeesPage() {
  const user = await requireUser();
  if (!can(user, "users.manage") && !can(user, "roles.assign")) redirect("/?denied=1");
  const canManage = can(user, "users.manage");

  const [users, roles] = await Promise.all([
    prisma.user.findMany({ orderBy: [{ status: "asc" }, { name: "asc" }], include: { role: true } }),
    prisma.role.findMany({ orderBy: { name: "asc" } }),
  ]);
  const roleOptions = roles.map((r) => ({ id: r.id, label: r.label }));

  return (
    <div>
      <AdminNav userPermissions={user.permissions} />
      <h1 style={{ fontSize: "clamp(30px,5vw,42px)", marginBottom: 10 }}>Employees.</h1>
      <p className="serif muted" style={{ fontSize: 18, margin: "0 0 30px", maxWidth: "54ch" }}>
        Add people, set their join date &amp; leave allowance, assign roles, and mark leavers as Exited.
      </p>

      {canManage && (
        <div style={{ marginBottom: 40 }}>
          <h2 style={{ fontSize: 20, marginBottom: 14 }}>Add an employee</h2>
          <EmployeeForm roles={roleOptions} mode="create" canAssignRole={can(user, "roles.assign")} />
        </div>
      )}

      <h2 style={{ fontSize: 20, marginBottom: 14 }}>All employees ({users.length})</h2>
      <div style={{ overflowX: "auto" }}>
        <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 620 }}>
          <thead>
            <tr style={{ fontSize: 11, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--soft)" }}>
              <Th>Name</Th><Th>Role</Th><Th>Joined</Th><Th>Leaves</Th><Th>Status</Th><Th />
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} style={{ borderTop: "1px solid var(--line)" }}>
                <td style={td}>
                  <div style={{ fontSize: 14.5, fontWeight: 500 }}>{u.name || "—"}</div>
                  <div className="faint" style={{ fontSize: 12.5 }}>{u.email}</div>
                </td>
                <td style={td}>{u.role?.label ?? "—"}</td>
                <td style={td}>{fmtDate(u.joinDate)}</td>
                <td style={td}>{u.annualEntitlement}</td>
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
    </div>
  );
}

function Th({ children }: { children?: React.ReactNode }) {
  return <th style={{ textAlign: "left", padding: "0 12px 12px 0", fontWeight: 600 }}>{children}</th>;
}
const td: React.CSSProperties = { padding: "14px 12px 14px 0", fontSize: 14, verticalAlign: "top" };

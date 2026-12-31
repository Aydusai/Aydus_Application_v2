import { isSharedLogin } from "@/lib/shared-login";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { PersonAvatar } from "../avatar";

export const dynamic = "force-dynamic";

// Shared logins that aren't a person (same list as Who's in).
const NOT_A_PERSON = ["admin@aydus.co"];

const PEOPLE_ICON = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.5 3.4-5 6.5-5s5.7 1.5 6.5 5M16 4.5a3.5 3.5 0 0 1 0 7M18 15c2 .6 3.2 2.2 3.5 5" /></svg>;

/**
 * My Team: who's on the team, read-only. Shown in the sidebar to people who
 * can't see Administration (where the full Employees list lives). Name, role
 * and department only: nothing private.
 */
export default async function MyTeamPage() {
  const user = await requireUser();
  if (user.userType === "EXTERNAL") redirect("/");

  const people = await prisma.user.findMany({
    where: {
      userType: "EMPLOYEE",
      status: "ACTIVE",
      deletedAt: null,
      email: { notIn: NOT_A_PERSON, mode: "insensitive" },
    },
    select: {
      id: true, name: true, email: true, designation: true,
      jobRole: { select: { name: true } },
      department: { select: { name: true } },
    },
  });
  const rows = people
    .filter((p) => !isSharedLogin(p))
    .map((p) => ({
      id: p.id,
      name: p.name?.trim() || p.email,
      role: p.jobRole?.name?.trim() || p.designation?.trim() || null,
      department: p.department?.name ?? null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));

  return (
    <div className="pg">
      <header className="pg-head">
        <h1 className="pg-title">My Team</h1>
      </header>
      <div className="pg-body">
        <section className="pg-card" aria-labelledby="team-h">
          <div className="pg-card-head">
            <span className="pg-ico">{PEOPLE_ICON}</span>
            <div className="pg-card-titles">
              <h2 id="team-h" className="pg-card-title">Everyone</h2>
              <div className="pg-card-sub">{rows.length} {rows.length === 1 ? "person" : "people"}</div>
            </div>
          </div>
          <div className="sb-scroll">
            <table className="sb-t team-t">
              <thead>
                <tr>
                  <th scope="col" style={{ width: "40%" }}>Name</th>
                  <th scope="col" style={{ width: "30%" }}>Role</th>
                  <th scope="col" style={{ width: "30%" }}>Department</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && <tr><td colSpan={3} className="adm2-empty-cell">No one here yet.</td></tr>}
                {rows.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <span className="adm2-who">
                        <PersonAvatar name={p.name} userId={p.id} size={28} />
                        <span className="adm2-who-name">{p.name}{p.id === user.id && <em> · you</em>}</span>
                      </span>
                    </td>
                    <td>{p.role ?? <span className="team-muted">Not set</span>}</td>
                    <td>{p.department ?? <span className="team-muted">Not set</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

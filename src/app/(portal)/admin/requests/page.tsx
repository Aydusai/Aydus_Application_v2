import { redirect } from "next/navigation";
import Link from "next/link";
import { requireUser, can, fmtDate, isAdminAccess } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { AdminHead } from "../admin-client";
import { OnboardRequestButton } from "./requests-client";

export const dynamic = "force-dynamic";

const TYPE_LABEL: Record<string, string> = { FULL_TIME: "Full time", INTERNSHIP: "Internship", FREELANCE: "Freelance" };

/**
 * Joining forms that came in through an intake link. Nobody here is an
 * employee yet: an admin reviews the details, then presses Onboard, which
 * makes them an employee and opens their page to pick their tools.
 */
export default async function RequestsPage() {
  const user = await requireUser();
  if (!can(user, "users.manage") || !isAdminAccess(user)) redirect("/?denied=1");

  const people = await prisma.user.findMany({
    where: { status: "REQUESTED", userType: "EMPLOYEE" },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, email: true, personalEmail: true, employmentType: true, joinDate: true, createdAt: true },
  });

  return (
    <div className="studio-page fl-page" style={{ maxWidth: 980 }}>
      <AdminHead userPermissions={user.permissions} sub="Joining forms people sent in. Review the details, then press Onboard to add them to the team." />
      <section aria-labelledby="req-h">
        <div className="ops-bar">
          <h2 id="req-h" className="fl-h">Requests</h2>
          <span className="n">{people.length}</span>
        </div>
        {people.length === 0 ? (
          <p className="fl-empty" style={{ margin: 0 }}>No joining requests right now. When someone fills in their joining link, they show up here.</p>
        ) : (
          <div className="ops-scroll">
            <table className="ops-table auto">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Personal email</th>
                  <th>Type</th>
                  <th>Joins</th>
                  <th>Sent</th>
                  <th><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {people.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <div style={{ fontWeight: 500 }}>{p.name?.trim() || p.email}</div>
                      <div className="soft" style={{ fontSize: 12.5 }}>Work email: {p.email}</div>
                    </td>
                    <td className="soft">{p.personalEmail ?? "-"}</td>
                    <td>{TYPE_LABEL[p.employmentType ?? ""] ?? p.employmentType ?? "-"}</td>
                    <td>{p.joinDate ? fmtDate(p.joinDate) : "-"}</td>
                    <td className="soft">{fmtDate(p.createdAt)}</td>
                    <td style={{ whiteSpace: "nowrap", textAlign: "right" }}>
                      <Link href={`/admin/employees/${p.id}`} className="fl-btn ghost sm" style={{ marginRight: 8 }}>Review</Link>
                      <OnboardRequestButton userId={p.id} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, can, isAdminAccess, fmtDate } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { AdminHead } from "../admin-client";
import { adminTabsFor } from "../tabs";
import { DEFAULT_TEMPLATES, EMPLOYMENT_LABEL, EMPLOYMENT_TYPES, parseCustomFields, type EmploymentType } from "@/lib/agreements";
import { AgreementEditor } from "./agreements-client";

export const dynamic = "force-dynamic";

/**
 * The agreements new joiners sign on their joining link: one per employment
 * type. A type with no saved agreement asks nobody to sign anything.
 */
export default async function AgreementsPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const user = await requireUser();
  if (!can(user, "users.manage") || !isAdminAccess(user)) redirect("/?denied=1");
  const sp = await searchParams;
  const type: EmploymentType = EMPLOYMENT_TYPES.includes(sp.type as EmploymentType) ? (sp.type as EmploymentType) : "FULL_TIME";

  const [templates, signed, tabs] = await Promise.all([
    prisma.agreementTemplate.findMany(),
    prisma.signedAgreement.findMany({
      where: { employmentType: type },
      orderBy: { signedAt: "desc" },
      take: 50,
      select: { id: true, signedAt: true, method: true, templateVersion: true, user: { select: { id: true, name: true, email: true } } },
    }),
    adminTabsFor(user),
  ]);
  const byType = new Map(templates.map((t) => [t.employmentType, t]));
  const t = byType.get(type);
  const fallback = DEFAULT_TEMPLATES[type];
  const editor = {
    employmentType: type,
    live: !!t,
    version: t?.version ?? 0,
    updatedAt: t ? fmtDate(t.updatedAt) : null,
    title: t?.title ?? fallback.title,
    body: t?.body ?? fallback.body,
    customFields: t ? parseCustomFields(t.customFields) : fallback.customFields,
    signatoryName: t?.signatoryName ?? fallback.signatoryName ?? "",
    signatoryTitle: t?.signatoryTitle ?? fallback.signatoryTitle ?? "",
  };
  const METHOD: Record<string, string> = { DRAWN: "Signed on screen", TYPED: "Typed signature", UPLOADED: "Signed on paper, uploaded" };

  return (
    <div className="pg">
      <AdminHead userPermissions={user.permissions} {...tabs}
        sub="What new joiners sign on their joining link, after their details. Each employment type has its own agreement." />
      <div className="pg-body">
        <nav className="tm-filter" aria-label="Employment type" style={{ padding: 0 }}>
          {EMPLOYMENT_TYPES.map((k) => (
            <Link key={k} href={`/admin/agreements?type=${k}`} aria-current={k === type ? "page" : undefined} className={k === type ? "on" : ""}>
              {EMPLOYMENT_LABEL[k]}{byType.has(k) ? "" : " · off"}
            </Link>
          ))}
        </nav>

        <AgreementEditor key={`${type}-${editor.version}`} initial={editor} />

        <section className="pg-card" aria-labelledby="signed-h">
          <div className="pg-card-head">
            <div className="pg-card-titles">
              <h2 id="signed-h" className="pg-card-title">Signed</h2>
              <div className="pg-card-sub">{EMPLOYMENT_LABEL[type]} agreements signed on the joining link</div>
            </div>
          </div>
          {signed.length === 0 ? <p className="pg-empty">Nobody has signed this one yet.</p> : (
            <div className="sb-scroll">
              <table className="sb-t">
                <thead>
                  <tr>
                    <th scope="col">Person</th>
                    <th scope="col">Signed</th>
                    <th scope="col">How</th>
                    <th scope="col">Version</th>
                    <th scope="col"><span className="sr-only">Open</span></th>
                  </tr>
                </thead>
                <tbody>
                  {signed.map((s) => (
                    <tr key={s.id}>
                      <td><Link href={`/admin/employees/${s.user.id}`} className="clm-strong" style={{ textDecoration: "none" }}>{s.user.name?.trim() || s.user.email}</Link></td>
                      <td className="clm-nowrap">{fmtDate(s.signedAt)}</td>
                      <td className="clm-nowrap">{METHOD[s.method] ?? s.method}</td>
                      <td>v{s.templateVersion}</td>
                      <td className="clm-acts"><a className="fl-btn ghost sm" href={`/api/agreements/${s.id}`} target="_blank" rel="noopener noreferrer">View</a></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

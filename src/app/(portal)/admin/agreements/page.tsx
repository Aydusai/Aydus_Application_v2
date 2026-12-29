import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, can, isAdminAccess, fmtDate } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { AdminHead } from "../admin-client";
import { adminTabsFor } from "../tabs";
import { DEFAULT_TEMPLATES, EMPLOYMENT_TYPES, parseCustomFields, type EmploymentType } from "@/lib/agreements";
import { formatName } from "@/lib/agreement-formats";
import { AgreementEditor, type Initial } from "./agreements-client";

export const dynamic = "force-dynamic";

const STARTER_NAME: Record<EmploymentType, string> = { FULL_TIME: "Employment agreement", INTERNSHIP: "Internship agreement", FREELANCE: "Freelance agreement" };
const BLANK_BODY = "This agreement is made on {{agreement_date}} between {{company_name}} and {{full_name}}.\n\n## 1. Terms\n\nWrite the terms here.";

/**
 * Agreement formats new joiners sign on their joining link. Make as many as
 * you need; whoever sends a link picks which one (or none) that person signs.
 *   ?id=<format>  edit a format
 *   ?new=blank | draft:<TYPE> | copy:<id>  start a new one
 */
export default async function AgreementsPage({ searchParams }: { searchParams: Promise<{ id?: string; new?: string }> }) {
  const user = await requireUser();
  if (!can(user, "users.manage") || !isAdminAccess(user)) redirect("/?denied=1");
  const sp = await searchParams;

  const [formats, tabs] = await Promise.all([
    prisma.agreementTemplate.findMany({ where: { archived: false }, orderBy: { createdAt: "asc" } }),
    adminTabsFor(user),
  ]);
  const list = formats.map((f) => ({ id: f.id, name: formatName(f) }));

  let editor: Initial;
  const current = sp.new ? null : formats.find((f) => f.id === sp.id) ?? formats[0] ?? null;
  if (current) {
    editor = {
      id: current.id, name: formatName(current), version: current.version, title: current.title, body: current.body,
      customFields: parseCustomFields(current.customFields), signatoryName: current.signatoryName, signatoryTitle: current.signatoryTitle,
    };
  } else {
    const src = sp.new ?? "draft:FULL_TIME";
    const copy = src.startsWith("copy:") ? formats.find((f) => f.id === src.slice(5)) : undefined;
    const type = src.slice(6) as EmploymentType;
    const draft = src.startsWith("draft:") && EMPLOYMENT_TYPES.includes(type) ? DEFAULT_TEMPLATES[type] : undefined;
    const sign = formats[0] ?? DEFAULT_TEMPLATES.FULL_TIME;
    editor = copy ? {
      id: null, name: `${formatName(copy)} (copy)`, version: 0, title: copy.title, body: copy.body,
      customFields: parseCustomFields(copy.customFields), signatoryName: copy.signatoryName, signatoryTitle: copy.signatoryTitle,
    } : draft ? {
      id: null, name: STARTER_NAME[type], version: 0, title: draft.title, body: draft.body, customFields: draft.customFields,
      signatoryName: draft.signatoryName ?? sign.signatoryName ?? "", signatoryTitle: draft.signatoryTitle ?? sign.signatoryTitle ?? "",
    } : {
      id: null, name: "", version: 0, title: "Agreement", body: BLANK_BODY, customFields: [],
      signatoryName: sign.signatoryName ?? "", signatoryTitle: sign.signatoryTitle ?? "",
    };
  }

  // Signed with this format: by its id, plus (for the formats from before
  // formats existed) copies signed back then under its employment type.
  const signed = current ? await prisma.signedAgreement.findMany({
    where: { OR: [{ templateId: current.id }, ...(current.employmentType ? [{ templateId: null, employmentType: current.employmentType }] : [])] },
    orderBy: { signedAt: "desc" },
    take: 50,
    select: { id: true, signedAt: true, method: true, templateVersion: true, user: { select: { id: true, name: true, email: true } } },
  }) : [];
  const METHOD: Record<string, string> = { DRAWN: "Signed on screen", TYPED: "Typed signature", UPLOADED: "Signed on paper, uploaded" };

  return (
    <div className="pg">
      <AdminHead userPermissions={user.permissions} {...tabs}
        sub="Agreement formats new joiners sign. Make as many as you need, then pick one when you send a joining link." />
      <div className="pg-body">
        <AgreementEditor key={`${editor.id ?? sp.new}-${editor.version}`} initial={editor} formats={list} />

        {current && (
          <section className="pg-card" aria-labelledby="signed-h">
            <div className="pg-card-head">
              <div className="pg-card-titles">
                <h2 id="signed-h" className="pg-card-title">Signed</h2>
                <div className="pg-card-sub">{signed.length ? `${signed.length} signed with ${editor.name}` : editor.name}</div>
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
        )}
      </div>
    </div>
  );
}

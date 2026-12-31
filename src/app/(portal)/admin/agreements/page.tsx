import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, can, isAdminAccess } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { AdminHead } from "../admin-client";
import { adminTabsFor } from "../tabs";
import { DEFAULT_TEMPLATES, EMPLOYMENT_TYPES, parseCustomFields, type EmploymentType } from "@/lib/agreements";
import { formatName } from "@/lib/agreement-formats";
import { AgreementEditor, type Initial } from "./agreements-client";
import { FormatsTable, type FormatRow } from "./formats-table";
import { editedAgo } from "@/lib/relative-time";
import { Signatures } from "./signatures-client";
import { istLabel } from "@/lib/agreement-formats";

export const dynamic = "force-dynamic";

const STARTER_NAME: Record<EmploymentType, string> = { FULL_TIME: "Employment agreement", INTERNSHIP: "Internship agreement", FREELANCE: "Freelance agreement" };
const BLANK_BODY = "This agreement is made on {{agreement_date}} between {{company_name}} and {{full_name}}.\n\n## 1. Terms\n\nWrite the terms here.";

/**
 * Agreement formats new joiners sign on their joining link. Make as many as
 * you need; whoever sends a link picks which one (or none) that person signs.
 *   (nothing)     the list of formats
 *   ?id=<format>  edit a format
 *   ?new=blank | draft:<TYPE> | copy:<id>  start a new one
 */
export default async function AgreementsPage({ searchParams }: { searchParams: Promise<{ id?: string; new?: string; tab?: string }> }) {
  const user = await requireUser();
  if (!can(user, "users.manage") || !isAdminAccess(user)) redirect("/?denied=1");
  const sp = await searchParams;
  const tab = sp.tab === "signatures" || sp.tab === "signed" ? sp.tab : "formats";
  const [formatCount, signedCount] = await Promise.all([
    prisma.agreementTemplate.count({ where: { archived: false } }),
    prisma.signedAgreement.count(),
  ]);
  const tabs2 = (
    <nav className="agt-tabs" aria-label="Agreements">
      <Link href="/admin/agreements" className={tab === "formats" ? "on" : ""} aria-current={tab === "formats" ? "page" : undefined}>Formats <span>{formatCount}</span></Link>
      <Link href="/admin/agreements?tab=signatures" className={tab === "signatures" ? "on" : ""} aria-current={tab === "signatures" ? "page" : undefined}>Signatures</Link>
      <Link href="/admin/agreements?tab=signed" className={tab === "signed" ? "on" : ""} aria-current={tab === "signed" ? "page" : undefined}>Signed <span>{signedCount}</span></Link>
    </nav>
  );
  const METHOD: Record<string, string> = { DRAWN: "Signed on screen", TYPED: "Typed signature", UPLOADED: "Signed on paper, uploaded" };
  const head = (
    <AdminHead userPermissions={user.permissions} {...(await adminTabsFor(user))}
      sub="Agreement formats new joiners sign. Make as many as you need, then pick one when you send a joining link." />
  );

  if (tab === "signatures") {
    const rows = await prisma.agreementSignature.findMany({ orderBy: { name: "asc" } });
    const view = (r: (typeof rows)[number]) => ({ userId: r.userId, name: r.name, title: r.title, method: r.method, image: r.image, savedAt: istLabel(r.updatedAt) });
    const mine = rows.find((r) => r.userId === user.id);
    const me = await prisma.user.findUnique({ where: { id: user.id }, select: { name: true, designation: true } });
    return (
      <div className="pg">
        {head}
        <div className="pg-body">
          {tabs2}
          <Signatures mine={mine ? view(mine) : null} team={rows.filter((r) => r.userId !== user.id).map(view)} me={{ name: me?.name ?? "", title: me?.designation ?? "" }} />
        </div>
      </div>
    );
  }

  if (tab === "signed") {
    const all = await prisma.signedAgreement.findMany({
      orderBy: { signedAt: "desc" },
      take: 200,
      select: { id: true, title: true, signedAt: true, method: true, templateVersion: true, fingerprint: true, user: { select: { id: true, name: true, email: true } } },
    });
    return (
      <div className="pg">
        {head}
        <div className="pg-body">
          {tabs2}
          <section className="pg-card" aria-labelledby="signed-all-h">
            <div className="pg-card-head">
              <div className="pg-card-titles">
                <h2 id="signed-all-h" className="pg-card-title">Signed agreements</h2>
                <div className="pg-card-sub">Each opens as the signed PDF, with its signing certificate on the last page. Also on each person&rsquo;s page under Employees.</div>
              </div>
            </div>
            {all.length === 0 ? <p className="pg-empty">Nobody has signed an agreement yet.</p> : (
              <div className="sb-scroll">
                <table className="sb-t">
                  <thead>
                    <tr>
                      <th scope="col">Person</th>
                      <th scope="col">Agreement</th>
                      <th scope="col">Signed</th>
                      <th scope="col">How</th>
                      <th scope="col"><span className="sr-only">Open</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {all.map((s) => (
                      <tr key={s.id}>
                        <td><Link href={`/admin/employees/${s.user.id}`} className="clm-strong" style={{ textDecoration: "none" }}>{s.user.name?.trim() || s.user.email}</Link></td>
                        <td>{s.title} <span className="clm-sub">v{s.templateVersion}</span></td>
                        <td className="clm-nowrap">{istLabel(s.signedAt)}</td>
                        <td className="clm-nowrap">{METHOD[s.method] ?? s.method}</td>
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

  const formats = await prisma.agreementTemplate.findMany({ where: { archived: false }, orderBy: { createdAt: "asc" } });
  const typeOf = (f: { formatType: string | null; employmentType: string | null }) => {
    const t = (f.formatType ?? f.employmentType) as EmploymentType | null;
    return t && EMPLOYMENT_TYPES.includes(t) ? t : null;
  };

  // The list: no format picked and nothing new being made.
  const current = sp.new ? null : formats.find((f) => f.id === sp.id) ?? null;
  if (!sp.new && !current) {
    const editorIds = [...new Set(formats.map((f) => f.updatedById).filter((id): id is string => !!id))];
    const [editors, versions] = await Promise.all([
      editorIds.length ? prisma.user.findMany({ where: { id: { in: editorIds } }, select: { id: true, name: true, email: true } }) : [],
      // Who saved each one last, for formats saved before updatedById was kept.
      prisma.agreementTemplateVersion.findMany({
        where: { templateId: { in: formats.map((f) => f.id) }, savedByName: { not: null } },
        orderBy: { version: "desc" }, distinct: ["templateId"], select: { templateId: true, savedByName: true },
      }),
    ]);
    const editorName = new Map(editors.map((u) => [u.id, u.name?.trim() || u.email]));
    const savedBy = new Map(versions.map((v) => [v.templateId, v.savedByName]));
    const rows: FormatRow[] = formats.map((f) => ({
      id: f.id, name: formatName(f), type: typeOf(f), version: f.version,
      edited: editedAgo(f.updatedAt), editedBy: (f.updatedById && editorName.get(f.updatedById)) || savedBy.get(f.id) || null,
    }));
    return (
      <div className="pg">
        {head}
        <div className="pg-body">
          {tabs2}
          <FormatsTable rows={rows} />
        </div>
      </div>
    );
  }

  let editor: Initial;
  if (current) {
    editor = {
      id: current.id, name: formatName(current), version: current.version, title: current.title, body: current.body, type: typeOf(current),
      customFields: parseCustomFields(current.customFields), signatoryName: current.signatoryName, signatoryTitle: current.signatoryTitle,
    };
  } else {
    const src = sp.new ?? "blank";
    const copy = src.startsWith("copy:") ? formats.find((f) => f.id === src.slice(5)) : undefined;
    const type = src.slice(6) as EmploymentType;
    const draft = src.startsWith("draft:") && EMPLOYMENT_TYPES.includes(type) ? DEFAULT_TEMPLATES[type] : undefined;
    const sign = formats[0] ?? DEFAULT_TEMPLATES.FULL_TIME;
    editor = copy ? {
      id: null, name: `${formatName(copy)} (copy)`, version: 0, title: copy.title, body: copy.body, type: typeOf(copy),
      customFields: parseCustomFields(copy.customFields), signatoryName: copy.signatoryName, signatoryTitle: copy.signatoryTitle,
    } : draft ? {
      id: null, name: STARTER_NAME[type], version: 0, title: draft.title, body: draft.body, customFields: draft.customFields, type,
      signatoryName: draft.signatoryName ?? sign.signatoryName ?? "", signatoryTitle: draft.signatoryTitle ?? sign.signatoryTitle ?? "",
    } : {
      id: null, name: "", version: 0, title: "Agreement", body: BLANK_BODY, customFields: [], type: null,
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

  return (
    <div className="pg">
      {head}
      <div className="pg-body">
        {tabs2}
        <AgreementEditor key={`${editor.id ?? sp.new}-${editor.version}`} initial={editor} />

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
                        <td className="clm-nowrap">{istLabel(s.signedAt)}</td>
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

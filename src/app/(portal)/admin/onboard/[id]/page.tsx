import { notFound, redirect } from "next/navigation";
import { requireUser, can, isAdminAccess, fmtDate, audit } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { canManageAccess } from "@/lib/access/guard";
import { previewRun } from "@/lib/access/engine";
import { TIER_LABELS, levelList, type Tier } from "@/lib/access/types";
import { formatAadhaar } from "@/lib/kyc";
import { reveal } from "../../employees/[id]/kyc-card";
import { KycDocs } from "../../employees/[id]/kyc-docs";
import { OnboardReview, type ToolPick, type CheckState } from "./onboard-client";

export const dynamic = "force-dynamic";

const TYPE_LABEL: Record<string, string> = { FULL_TIME: "Full time", INTERNSHIP: "Internship", FREELANCE: "Freelance" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayMonth = (d: Date) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;

const FORM_ICON = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M9 13h6M9 17h4" /></svg>;

/**
 * "Onboard, review": a joining form that came in through an intake link. The
 * admin reads what they filled in, ticks the two checks, picks their tools,
 * then Onboard makes them an employee (what the old Requests tab's Onboard
 * did) and starts giving the picked tools.
 */
export default async function OnboardPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, "users.manage") || !isAdminAccess(user)) redirect("/?denied=1");
  const { id } = await params;
  const person = await prisma.user.findUnique({
    where: { id },
    select: {
      id: true, name: true, email: true, personalEmail: true, status: true, userType: true, employmentType: true,
      dateOfBirth: true, gender: true, joinDate: true, createdAt: true, backgroundCheckAt: true, agreementSignedAt: true,
      role: { select: { name: true } }, kyc: true,
    },
  });
  if (!person || person.userType !== "EMPLOYEE" || person.role.name === "SUPER_ADMIN") notFound();
  // Already onboarded (or never a request): their own page has everything.
  if (person.status !== "REQUESTED") redirect(`/admin/employees/${id}`);

  const canAccess = canManageAccess(user);
  let tools: ToolPick[] = [];
  const checks: { background: CheckState; agreement: CheckState } = {
    background: { at: person.backgroundCheckAt?.toISOString() ?? null, by: null },
    agreement: { at: person.agreementSignedAt?.toISOString() ?? null, by: null },
  };
  if (canAccess) {
    const [{ steps }, apps, logs] = await Promise.all([
      previewRun(id, "ONBOARD"),
      prisma.accessApp.findMany({ select: { id: true, name: true, category: true, tier: true, connector: true, identity: true, levels: true } }),
      prisma.auditLog.findMany({ where: { action: "access.check_set", target: person.email }, orderBy: { createdAt: "desc" }, take: 30, select: { actorEmail: true, meta: true } }),
    ]);
    const appBy = new Map(apps.map((a) => [a.id, a]));
    tools = steps.filter((s) => s.action === "GRANT").flatMap((s) => {
      const a = appBy.get(s.appId);
      if (!a) return [];
      const levels = levelList(a.levels);
      return [{
        appId: a.id, name: a.name, category: a.category, tier: TIER_LABELS[a.tier as Tier] ?? a.tier,
        identity: a.identity, manual: a.connector === "manual" || a.tier === "C",
        levels: levels.includes(s.level) ? levels : [s.level, ...levels], level: s.level, picked: s.required,
      }];
    });
    // Who ticked each check: the latest "on" entry in the audit log.
    for (const key of ["background", "agreement"] as const) {
      if (!checks[key].at) continue;
      for (const l of logs) {
        let meta: { check?: string; done?: boolean } = {};
        try { meta = JSON.parse(l.meta ?? "{}"); } catch { /* not JSON */ }
        if (meta.check === key) { if (meta.done) checks[key].by = l.actorEmail; break; }
      }
    }
  }

  const name = person.name?.trim() || person.email;
  const type = person.employmentType ? TYPE_LABEL[person.employmentType] ?? person.employmentType : null;
  const kyc = person.kyc;
  if (kyc) await audit({ actorId: user.id, actorEmail: user.email, action: "user.kyc_view", target: person.email }).catch(() => {});

  const kv = (rows: [string, string | null | undefined][]) => (
    <div className="adm2-kvs">
      {rows.map(([k, v]) => <div key={k}><div className="adm2-k">{k}</div><div className="adm2-v">{v || "-"}</div></div>)}
    </div>
  );
  const form = (
    <section className="pg-card" aria-labelledby="form-h">
      <div className="pg-card-head">
        <span className="pg-ico">{FORM_ICON}</span>
        <div className="pg-card-titles">
          <h2 id="form-h" className="pg-card-title">Joining form</h2>
          <div className="pg-card-sub">What {name.split(/\s+/)[0]} filled in</div>
        </div>
      </div>
      <div className="adm2-grp">
        <div className="adm2-gh">About</div>
        {kv([
          ["Full name", name],
          ["Personal email", person.personalEmail],
          ["Date of birth", person.dateOfBirth ? fmtDate(person.dateOfBirth) : null],
          ["Gender", person.gender === "FEMALE" ? "Female" : person.gender === "MALE" ? "Male" : null],
          ["Joining date", person.joinDate ? fmtDate(person.joinDate) : null],
        ])}
      </div>
      {kyc ? (
        <>
          <div className="adm2-grp">
            <div className="adm2-gh">Identity</div>
            {kv([
              ["Aadhaar number", formatAadhaar(reveal(kyc.aadhaarNumber))],
              ["PAN", reveal(kyc.panNumber)],
              ["UAN (PF number)", reveal(kyc.uan) || "Not given"],
            ])}
            {/* An admin may have filled KYC in by hand without every document. */}
            <KycDocs userId={person.id} variant="chip" docs={([
              { kind: "aadhaar", label: "Aadhaar card", fileName: kyc.aadhaarFileName, key: kyc.aadhaarFileKey },
              { kind: "pan", label: "PAN card", fileName: kyc.panFileName, key: kyc.panFileKey },
              { kind: "photo", label: "Photo", fileName: kyc.photoFileName, key: kyc.photoFileKey },
            ] as const).filter((d) => d.key).map(({ kind, label, fileName }) => ({ kind, label, fileName }))} />
          </div>
          <div className="adm2-grp">
            <div className="adm2-gh">Bank details</div>
            {kv([["Bank name", kyc.bankName], ["Branch", kyc.branchName], ["Account number", reveal(kyc.accountNumber)], ["IFSC", kyc.ifsc]])}
          </div>
          <div className="adm2-grp">
            <div className="adm2-gh">Emergency contact</div>
            {kv([["Name", kyc.emergency1Name], ["Relationship", kyc.emergency1Relation], ["Phone number", kyc.emergency1Phone]])}
            {kyc.emergency2Name && kv([["Name", kyc.emergency2Name], ["Relationship", kyc.emergency2Relation], ["Phone number", kyc.emergency2Phone]])}
          </div>
        </>
      ) : (
        <p className="pg-empty">No KYC was sent with this form.</p>
      )}
    </section>
  );

  const sub = [person.email, type, person.joinDate ? `Joins ${fmtDate(person.joinDate)}` : null, `Form submitted ${dayMonth(person.createdAt)}`].filter(Boolean).join(" · ");
  return (
    <OnboardReview
      userPermissions={user.permissions}
      person={{ id: person.id, name, sub, gender: person.gender }}
      viewerEmail={user.email ?? ""}
      canAccess={canAccess}
      checks={checks}
      tools={tools}
      form={form}
    />
  );
}

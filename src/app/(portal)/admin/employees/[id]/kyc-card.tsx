import { prisma } from "@/lib/prisma";
import { decryptKyc } from "@/lib/secret-box";
import { KycDocs } from "./kyc-docs";
import { KycHead, KycEditable, AdminKycForm, type AdminKycValues } from "./kyc-admin-form";
import { CopyButton } from "../../people-table";
import { formatAadhaar } from "@/lib/kyc";
import { audit, type SessionUser } from "@/lib/core";

// Admin-only view of what a new hire submitted on the intake link (or an admin
// filled in here; Edit opens the same fields as a form). Documents
// open in a viewer on this page, streamed by the portal (never a shareable
// link). Opening the card and each document is written to the audit log.

// Paperwork from before the intake link collected KYC lives in this Drive folder.
const OLD_KYC_FOLDER_URL = "https://drive.google.com/drive/folders/1qzgtAY_GFlnh1fpTYBsvle9XbV_yLK6G?usp=drive_link";

export function reveal(v: string | null): string {
  if (!v) return "";
  try {
    return decryptKyc(v);
  } catch {
    return "(can't be read: encryption key missing)";
  }
}

export async function KycCard({ userId, viewer, personEmail }: { userId: string; viewer: SessionUser; personEmail: string }) {
  const kyc = await prisma.employeeKyc.findUnique({ where: { userId } });
  if (!kyc) {
    // Nothing on file yet: admins can fill it in right here (same rule as kyc-status: a record means Filled).
    return (
      <section id="kyc" aria-labelledby="kyc-h" className="pg-card" style={{ scrollMarginTop: 16 }}>
        <KycHead
          sub="New hires fill it in on the joining link. Admins can fill or edit it here."
          chip={<span className="kyc3-chip is-amber">Not filled yet</span>}
        />
        <p className="adm2-note kyca-note">
          Older paperwork is in the <a className="link" href={OLD_KYC_FOLDER_URL} target="_blank" rel="noopener noreferrer">KYC folder on Google Drive</a>.
        </p>
        <AdminKycForm userId={userId} initial={EMPTY} docs={{ aadhaar: "", pan: "", photo: "" }} />
      </section>
    );
  }

  await audit({ actorId: viewer.id, actorEmail: viewer.email, action: "user.kyc_view", target: personEmail }).catch(() => {});

  // An admin may have saved only part of it: anything not given yet shows as such.
  const or = (v: string) => v || "Not given";
  const values: AdminKycValues = {
    aadhaarNumber: reveal(kyc.aadhaarNumber), panNumber: reveal(kyc.panNumber), uan: reveal(kyc.uan),
    bankName: kyc.bankName, accountNumber: reveal(kyc.accountNumber), ifsc: kyc.ifsc, branchName: kyc.branchName,
    emergency1Name: kyc.emergency1Name, emergency1Relation: kyc.emergency1Relation, emergency1Phone: kyc.emergency1Phone,
    emergency2Name: kyc.emergency2Name, emergency2Relation: kyc.emergency2Relation, emergency2Phone: kyc.emergency2Phone,
  };
  const rows: [string, string][] = [
    ["Aadhaar number", or(formatAadhaar(values.aadhaarNumber))],
    ["PAN", or(values.panNumber)],
    ["UAN (PF)", or(values.uan)],
    ...(kyc.permanentAddress ? [["Permanent address", kyc.permanentAddress] as [string, string]] : []),
  ];
  const bank: [string, string][] = [
    ["Bank", or(kyc.bankName)],
    ["Account number", or(values.accountNumber)],
    ["IFSC", or(kyc.ifsc)],
    ["Branch", or(kyc.branchName)],
  ];
  const contacts: [string, string][] = [
    { n: 1, name: kyc.emergency1Name, rel: kyc.emergency1Relation, phone: kyc.emergency1Phone },
    { n: 2, name: kyc.emergency2Name, rel: kyc.emergency2Relation, phone: kyc.emergency2Phone },
  ].filter((c) => c.name || c.phone).map((c) => [
    [`Contact ${c.n}`, c.rel].filter(Boolean).join(" · "),
    [c.name, c.phone].filter(Boolean).join(", "),
  ]);
  const docs = [
    { kind: "aadhaar" as const, label: "Aadhaar card", fileName: kyc.aadhaarFileName, key: kyc.aadhaarFileKey },
    { kind: "pan" as const, label: "PAN card", fileName: kyc.panFileName, key: kyc.panFileKey },
    { kind: "photo" as const, label: "Photo", fileName: kyc.photoFileName, key: kyc.photoFileKey },
  ].filter((d) => d.key).map(({ kind, label, fileName }) => ({ kind, label, fileName }));
  const submitted = kyc.submittedAt.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

  const view = (
    <div className="adm2-kyc">
      <div><div className="adm2-kyc-h">Identity</div><Grid rows={rows} /></div>
      <div>
        <div className="adm2-kyc-hrow">
          <span className="adm2-kyc-h">Bank details</span>
          <CopyButton text={bank.map(([k, v]) => `${k}: ${v}`).join("\n")} label="Copy bank details" />
        </div>
        <Grid rows={bank} />
      </div>
      {contacts.length > 0 && <div><div className="adm2-kyc-h">Emergency contacts</div><Grid rows={contacts} /></div>}
      <div>
        <div className="adm2-kyc-h">Documents</div>
        {docs.length > 0 ? <KycDocs userId={userId} docs={docs} /> : <p className="kyca-none">No documents uploaded yet.</p>}
      </div>
    </div>
  );

  return (
    <section id="kyc" aria-labelledby="kyc-h" className="pg-card" style={{ scrollMarginTop: 16 }}>
      <KycEditable userId={userId} sub={`Filled on ${submitted}. Admins only; each view is logged.`} view={view} initial={values}
        docs={{ aadhaar: kyc.aadhaarFileKey ? kyc.aadhaarFileName : "", pan: kyc.panFileKey ? kyc.panFileName : "", photo: kyc.photoFileKey ? kyc.photoFileName : "" }} />
    </section>
  );
}

const EMPTY: AdminKycValues = {
  aadhaarNumber: "", panNumber: "", uan: "", bankName: "", accountNumber: "", ifsc: "", branchName: "",
  emergency1Name: "", emergency1Relation: "", emergency1Phone: "", emergency2Name: "", emergency2Relation: "", emergency2Phone: "",
};

function Grid({ rows }: { rows: [string, string][] }) {
  return (
    <div className="adm2-kv-grid">
      {rows.map(([k, v]) => (
        <div key={k} className="adm2-kv"><span>{k}</span><span>{v}</span></div>
      ))}
    </div>
  );
}

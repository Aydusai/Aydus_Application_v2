import { prisma } from "@/lib/prisma";
import { decryptKyc } from "@/lib/secret-box";
import { KycDocs } from "./kyc-docs";
import { CopyButton } from "../../people-table";
import { formatAadhaar } from "@/lib/kyc";
import { audit, type SessionUser } from "@/lib/core";

// Admin-only view of what a new hire submitted on the intake link. Documents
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

const ID_ICON = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="9" cy="12" r="2.5" /><path d="M14 10h4M14 14h4" /></svg>;

function Head({ sub, chip }: { sub: React.ReactNode; chip: React.ReactNode }) {
  return (
    <div className="pg-card-head">
      <span className="pg-ico">{ID_ICON}</span>
      <div className="pg-card-titles">
        <h2 id="kyc-h" className="pg-card-title">KYC</h2>
        <div className="pg-card-sub">{sub}</div>
      </div>
      {chip}
    </div>
  );
}

export async function KycCard({ userId, viewer, personEmail }: { userId: string; viewer: SessionUser; personEmail: string }) {
  const kyc = await prisma.employeeKyc.findUnique({ where: { userId } });
  if (!kyc) {
    return (
      <section id="kyc" aria-labelledby="kyc-h" className="pg-card" style={{ scrollMarginTop: 16 }}>
        <Head
          sub="New hires fill it in on the joining link; everyone else from Home."
          chip={<span className="kyc3-chip is-amber">Not filled yet</span>}
        />
        <p className="adm2-note">
          Older paperwork is in the <a className="link" href={OLD_KYC_FOLDER_URL} target="_blank" rel="noopener noreferrer">KYC folder on Google Drive</a>.
        </p>
      </section>
    );
  }

  await audit({ actorId: viewer.id, actorEmail: viewer.email, action: "user.kyc_view", target: personEmail }).catch(() => {});

  const rows: [string, string][] = [
    ["Aadhaar number", formatAadhaar(reveal(kyc.aadhaarNumber))],
    ["PAN", reveal(kyc.panNumber)],
    ["UAN (PF)", reveal(kyc.uan) || "Not given"],
  ];
  const bank: [string, string][] = [
    ["Bank", kyc.bankName],
    ["Account number", reveal(kyc.accountNumber)],
    ["IFSC", kyc.ifsc],
    ["Branch", kyc.branchName],
  ];
  const contacts: [string, string][] = [
    { n: 1, name: kyc.emergency1Name, rel: kyc.emergency1Relation, phone: kyc.emergency1Phone },
    { n: 2, name: kyc.emergency2Name, rel: kyc.emergency2Relation, phone: kyc.emergency2Phone },
  ].filter((c) => c.name).map((c) => [`Contact ${c.n} · ${c.rel}`, `${c.name}, ${c.phone}`]);
  const docs = [
    { kind: "aadhaar" as const, label: "Aadhaar card", fileName: kyc.aadhaarFileName },
    { kind: "pan" as const, label: "PAN card", fileName: kyc.panFileName },
    { kind: "photo" as const, label: "Photo", fileName: kyc.photoFileName },
  ];
  const submitted = kyc.submittedAt.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

  return (
    <section id="kyc" aria-labelledby="kyc-h" className="pg-card" style={{ scrollMarginTop: 16 }}>
      <Head sub={`Filled on ${submitted}. Admins only; each view is logged.`} chip={<span className="kyc3-chip is-ok">Filled</span>} />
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
        <div><div className="adm2-kyc-h">Documents</div><KycDocs userId={userId} docs={docs} /></div>
      </div>
    </section>
  );
}

function Grid({ rows }: { rows: [string, string][] }) {
  return (
    <div className="adm2-kv-grid">
      {rows.map(([k, v]) => (
        <div key={k} className="adm2-kv"><span>{k}</span><span>{v}</span></div>
      ))}
    </div>
  );
}

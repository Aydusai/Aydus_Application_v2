import { prisma } from "@/lib/prisma";
import { decryptKyc } from "@/lib/secret-box";
import { KycDocs } from "./kyc-docs";
import { formatAadhaar } from "@/lib/kyc";
import { audit, type SessionUser } from "@/lib/core";

// Admin-only view of what a new hire submitted on the intake link. Documents
// open in a viewer on this page, streamed by the portal (never a shareable
// link). Opening the card and each document is written to the audit log.

// Paperwork from before the intake link collected KYC lives in this Drive folder.
const OLD_KYC_FOLDER_URL = "https://drive.google.com/drive/folders/1qzgtAY_GFlnh1fpTYBsvle9XbV_yLK6G?usp=drive_link";

function reveal(v: string | null): string {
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
    return (
      <section id="kyc" aria-labelledby="kyc-h" className="studio-card">
        <h2 id="kyc-h" className="fl-h" style={{ margin: 0 }}>KYC</h2>
        <p className="fl-sub" style={{ margin: "6px 0 0" }}>
          Not submitted on the portal yet. New hires fill it in on the intake link.
          {" "}Older paperwork is in the <a className="link" href={OLD_KYC_FOLDER_URL} target="_blank" rel="noopener noreferrer">KYC folder on Google Drive</a>.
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
  const contacts = [
    { n: 1, name: kyc.emergency1Name, rel: kyc.emergency1Relation, phone: kyc.emergency1Phone },
    { n: 2, name: kyc.emergency2Name, rel: kyc.emergency2Relation, phone: kyc.emergency2Phone },
  ];
  const docs = [
    { kind: "aadhaar" as const, label: "Aadhaar card", fileName: kyc.aadhaarFileName },
    { kind: "pan" as const, label: "PAN card", fileName: kyc.panFileName },
    { kind: "photo" as const, label: "Photo", fileName: kyc.photoFileName },
  ];
  const photoUrl = `/api/kyc/${encodeURIComponent(userId)}/photo?thumb=1`;

  return (
    <section id="kyc" aria-labelledby="kyc-h" className="studio-card" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div style={{ display: "flex", gap: 16, alignItems: "flex-start", justifyContent: "space-between", flexWrap: "wrap" }}>
        <div>
          <h2 id="kyc-h" className="fl-h" style={{ margin: 0 }}>KYC</h2>
          <p className="fl-sub" style={{ margin: "4px 0 0", fontSize: 12.5 }}>
            Submitted {kyc.submittedAt.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}. Admins only; each view is logged.
          </p>
        </div>
        {photoUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photoUrl} alt="Photo" style={{ width: 84, height: 104, objectFit: "cover", borderRadius: 8, border: "1px solid var(--line)" }} />
        )}
      </div>

      <Grid title="Identity" rows={rows} />
      <Grid title="Bank details" rows={bank} />

      <div>
        <h3 style={h3}>Emergency contacts</h3>
        <div style={grid}>
          {contacts.map((c) => (
            <div key={c.n}>
              <div style={label}>Contact {c.n} · {c.rel}</div>
              <div style={value}>{c.name}</div>
              <a className="link" href={`tel:${c.phone}`} style={{ fontSize: 14 }}>{c.phone}</a>
            </div>
          ))}
        </div>
      </div>

      <div>
        <h3 style={h3}>Documents</h3>
        <KycDocs userId={userId} docs={docs} />
        <p className="faint" style={{ fontSize: 12, margin: "8px 0 0" }}>Click a document to view it here. Each one you open is logged.</p>
      </div>
    </section>
  );
}

function Grid({ title, rows }: { title: string; rows: [string, string][] }) {
  return (
    <div>
      <h3 style={h3}>{title}</h3>
      <div style={grid}>
        {rows.map(([k, v]) => (
          <div key={k}>
            <div style={label}>{k}</div>
            <div style={{ ...value, fontVariantNumeric: "tabular-nums" }}>{v}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

const h3: React.CSSProperties = { fontSize: 13, margin: "0 0 10px", color: "var(--soft)", fontWeight: 600 };
const grid: React.CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "12px 20px" };
const label: React.CSSProperties = { fontSize: 11, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--soft)", fontWeight: 600, marginBottom: 3 };
const value: React.CSSProperties = { fontSize: 14.5, color: "var(--ink)", wordBreak: "break-word" };

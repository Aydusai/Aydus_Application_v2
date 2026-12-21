import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { asksForKyc } from "@/lib/kyc-status";
import { KycForm } from "./kyc-form";

export const dynamic = "force-dynamic";

const ID_ICON = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="9" cy="12" r="2.5" /><path d="M14 10h4M14 14h4" /></svg>;

/** Fill your KYC: for people who joined before the intake link collected it. */
export default async function MyKycPage() {
  const user = await requireUser();
  if (user.userType === "EXTERNAL") redirect("/kanban");
  const kyc = asksForKyc(user)
    ? await prisma.employeeKyc.findUnique({ where: { userId: user.id }, select: { submittedAt: true } })
    : null;
  const filledOn = kyc?.submittedAt.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

  return (
    <div className="pg kyc3">
      <header className="pg-head">
        <h1 className="pg-title">Fill your KYC</h1>
      </header>
      <div className="pg-body">
        <section aria-labelledby="kyc3-h" className="pg-card kyc3-card">
          <div className="pg-card-head">
            <span className="pg-ico">{ID_ICON}</span>
            <div className="pg-card-titles">
              <h2 id="kyc3-h" className="pg-card-title">KYC details</h2>
              <div className="pg-card-sub">
                {!asksForKyc(user) ? "Not needed for this login."
                  : kyc ? `Filled on ${filledOn}.`
                  : "Keep your Aadhaar, PAN, a photo and bank details handy."}
              </div>
            </div>
          </div>
          {!asksForKyc(user) ? (
            <div className="kyc3-done">
              <p>This login doesn&apos;t need KYC details.</p>
              <Link href="/dashboard" className="pg-btn">Back to Home</Link>
            </div>
          ) : kyc ? (
            <div className="kyc3-done">
              <span className="kyc3-chip is-ok">Submitted</span>
              <p>Thanks, your KYC details are on file. To change anything, ask an admin.</p>
              <Link href="/dashboard" className="pg-btn">Back to Home</Link>
            </div>
          ) : (
            <div className="kyc3-body"><KycForm /></div>
          )}
        </section>
      </div>
    </div>
  );
}

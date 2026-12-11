import Link from "next/link";
import { findUsableOnboardingInvite } from "@/lib/invites";
import { JoinForm } from "./join-form";

const TYPE_LABEL: Record<string, string> = {
  FULL_TIME: "Full time",
  INTERNSHIP: "Internship",
  FREELANCE: "Freelance",
};

// Public page (outside the portal group) - reached via a link HR shares before
// the person has a work email or Google account. The token is checked here
// for display and again on submit.
export const dynamic = "force-dynamic";

export default async function JoinPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  const invite = token ? await findUsableOnboardingInvite(token) : null;

  return (
    <main className="studio-page studio-auth" style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div className="card" style={{ width: "100%", maxWidth: 600, padding: "44px 40px" }}>
        <img src="/aydus-logo.png" alt="Aydus" style={{ height: 34, width: "auto", display: "block", margin: "0 auto 30px", mixBlendMode: "multiply" }} />

        {!invite || !token ? (
          <>
            <h1 style={{ fontSize: 28, marginBottom: 12 }}>This link doesn&rsquo;t work</h1>
            <p className="serif muted" style={{ fontSize: 16, lineHeight: 1.5, margin: "0 0 24px" }}>
              Intake links work once and expire after a couple of weeks. Ask whoever sent it to you for a new one.
            </p>
            <Link href="/login" className="link" style={{ fontSize: 14 }}>Go to sign in</Link>
          </>
        ) : (
          <>
            <h1 style={{ fontSize: 30, marginBottom: 12 }}>Welcome to Aydus</h1>
            <p className="serif muted" style={{ fontSize: 16.5, lineHeight: 1.5, margin: "0 0 8px" }}>
              Fill in your details and KYC to get started. Keep your Aadhaar card, PAN card, a photo and your bank details handy. We&rsquo;ll set up your work account and email the login details
              to your personal email below once it&rsquo;s ready.
            </p>
            <p className="faint" style={{ fontSize: 13, margin: "0 0 26px" }}>
              {TYPE_LABEL[invite.employmentType] ?? invite.employmentType}
            </p>
            <JoinForm token={token} />
          </>
        )}
      </div>
    </main>
  );
}

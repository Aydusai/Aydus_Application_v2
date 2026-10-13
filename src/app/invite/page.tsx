import Link from "next/link";
import { findUsableInvite } from "@/lib/invites";
import { InviteForm } from "./invite-form";

const TYPE_LABEL: Record<string, string> = {
  FULL_TIME: "Full time",
  INTERNSHIP: "Internship",
  FREELANCE: "Freelance",
};

// Public page (outside the portal group) - reached via an emailed or shared
// invite link. The token is checked here for display and again on submit.
export const dynamic = "force-dynamic";

export default async function InvitePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  const invite = token ? await findUsableInvite(token) : null;

  return (
    <main className="studio-page studio-auth" style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div className="card" style={{ width: "100%", maxWidth: 520, padding: "44px 40px" }}>
        <img src="/aydus-logo.png" alt="Aydus" style={{ height: 34, width: "auto", display: "block", margin: "0 auto 30px", mixBlendMode: "multiply" }} />

        {!invite || !token ? (
          <>
            <h1 style={{ fontSize: 28, marginBottom: 12 }}>This link doesn&rsquo;t work</h1>
            <p className="serif muted" style={{ fontSize: 16, lineHeight: 1.5, margin: "0 0 24px" }}>
              Invite links work once and expire after 7 days. If you&rsquo;ve already set up your account, sign in.
              Otherwise, ask whoever invited you for a new link.
            </p>
            <Link href="/login" className="link" style={{ fontSize: 14 }}>Go to sign in</Link>
          </>
        ) : (
          <>
            <h1 style={{ fontSize: 30, marginBottom: 12 }}>Welcome to Aydus</h1>
            <p className="serif muted" style={{ fontSize: 16.5, lineHeight: 1.5, margin: "0 0 8px" }}>
              Fill in your details and choose a password to set up your portal account.
            </p>
            <p className="faint" style={{ fontSize: 13, margin: "0 0 26px" }}>
              {invite.email} &middot; {TYPE_LABEL[invite.employmentType] ?? invite.employmentType}
            </p>
            <InviteForm token={token} email={invite.email} />
          </>
        )}
      </div>
    </main>
  );
}

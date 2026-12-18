import { findUsableOnboardingInvite, onboardingInviteProblem } from "@/lib/invites";
import { JoinForm } from "./join-form";

// What to tell someone whose link can't be used. New hires have no portal
// login yet, so there is no sign-in link to send them to.
const PROBLEM: Record<"used" | "expired" | "revoked" | "invalid", { title: string; body: string }> = {
  used: { title: "You’ve already sent your details", body: "Thanks, we have everything we need. We’ll be in touch at your personal email soon. There’s nothing more to do here." },
  expired: { title: "This link has expired", body: "Joining links last two weeks. Ask the person who sent it to you for a new one." },
  revoked: { title: "This link is no longer active", body: "It was cancelled by the team. If you still need to send your details, ask the person who shared it for a new link." },
  invalid: { title: "We couldn’t open this link", body: "Make sure you copied the whole link from the message you got. If it still doesn’t open, ask for a new one." },
};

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
  const problem = !invite ? PROBLEM[await onboardingInviteProblem(token ?? "")] : null;

  return (
    <main className="studio-page studio-auth" style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div className="card" style={{ width: "100%", maxWidth: 600, padding: "44px 40px" }}>
        <img src="/aydus-logo.png" alt="Aydus" style={{ height: 34, width: "auto", display: "block", margin: "0 auto 30px", mixBlendMode: "multiply" }} />

        {!invite || !token ? (
          <>
            <h1 style={{ fontSize: 28, marginBottom: 12 }}>{problem?.title}</h1>
            <p className="serif muted" style={{ fontSize: 16, lineHeight: 1.5, margin: 0 }}>{problem?.body}</p>
          </>
        ) : (
          <>
            <JoinForm token={token} typeLabel={TYPE_LABEL[invite.employmentType] ?? invite.employmentType} />
          </>
        )}
      </div>
    </main>
  );
}

import Link from "next/link";
import { findUsableInvite } from "@/lib/invites";
import { InviteForm } from "./invite-form";
import { AuthShell, AuthTitle } from "@/app/login/auth-ui";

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
    <AuthShell>
      {!invite || !token ? (
        <>
          <AuthTitle title="This link doesn’t work" sub="Invite links work once and expire after 7 days. If you’ve already set up your account, sign in. Otherwise, ask whoever invited you for a new link." />
          <Link href="/login" className="rda-lnk">Go to sign in</Link>
        </>
      ) : (
        <>
          <AuthTitle title="Welcome to Aydus" sub={<>Fill in your details and choose a password to set up your portal account.<br />{invite.email} · {TYPE_LABEL[invite.employmentType] ?? invite.employmentType}</>} />
          <InviteForm token={token} email={invite.email} />
        </>
      )}
    </AuthShell>
  );
}

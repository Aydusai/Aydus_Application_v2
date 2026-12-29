import { findUsableOnboardingInvite, onboardingInviteProblem } from "@/lib/invites";
import { JoinForm } from "./join-form";
import { AuthShell, AuthTitle } from "@/app/login/auth-ui";
import { prisma } from "@/lib/prisma";
import { templateForInvite, parseCompanySignature, istLabel } from "@/lib/agreement-formats";
import { parseValues, parseCustomFields } from "@/lib/agreements";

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
  // The agreement they sign after their details, when the link has one.
  const template = invite ? await templateForInvite(invite) : null;
  // First time the link is opened, for the signing certificate.
  if (invite && !invite.openedAt) await prisma.onboardingInvite.updateMany({ where: { id: invite.id, openedAt: null }, data: { openedAt: new Date() } }).catch(() => {});
  const company = invite ? parseCompanySignature(invite.companySignature) : null;
  const agreement = invite && template ? {
    version: template.version, title: template.title, body: template.body,
    signatoryName: company?.name || template.signatoryName, signatoryTitle: company ? company.title : template.signatoryTitle,
    companyImage: company?.image ?? null, companySignedAt: company ? `Signed ${istLabel(company.signedAt)}` : null,
    employmentType: invite.employmentType, designation: invite.designation, custom: parseValues(invite.agreementValues), customFields: parseCustomFields(template.customFields),
  } : null;
  // A link sent before this agreement asked for something only the sender
  // knows (duties, pay): say so now, before they fill in the whole form.
  const unfilled = agreement ? agreement.customFields.filter((f) => !agreement.custom[f.key]?.trim()) : [];

  return (
    <AuthShell wide={!!invite && !!token && unfilled.length === 0}>
      {!invite || !token ? (
        <AuthTitle title={problem?.title} sub={problem?.body} />
      ) : unfilled.length > 0 ? (
        <AuthTitle title="This link needs updating"
          sub="Your joining link was sent before your agreement was ready, so a few details are missing from it. Please ask the person who sent it to you for a new link." />
      ) : (
        <JoinForm token={token} typeLabel={TYPE_LABEL[invite.employmentType] ?? invite.employmentType} agreement={agreement} />
      )}
    </AuthShell>
  );
}

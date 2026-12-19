import Link from "next/link";
import { ResetPasswordForm } from "./reset-password-form";
import { AuthShell, AuthTitle } from "@/app/login/auth-ui";

// Public page (outside the portal group) - reached via the emailed reset link.
export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;

  return (
    <AuthShell>
      {!token ? (
        <>
          <AuthTitle title="Invalid link" sub="This password-reset link is missing or malformed. Please request a new one from the sign-in page." />
          <Link href="/login" className="rda-lnk">Back to sign in</Link>
        </>
      ) : (
        <>
          <AuthTitle title="Set a new password" sub="Choose a new password for your account." />
          <ResetPasswordForm token={token} />
        </>
      )}
    </AuthShell>
  );
}

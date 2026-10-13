import Link from "next/link";
import { ResetPasswordForm } from "./reset-password-form";

// Public page (outside the portal group) - reached via the emailed reset link.
export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;

  return (
    <main className="studio-page studio-auth" style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div className="card" style={{ width: "100%", maxWidth: 430, padding: "44px 40px" }}>
        <img src="/aydus-logo.png" alt="Aydus" style={{ height: 34, width: "auto", display: "block", margin: "0 auto 30px", mixBlendMode: "multiply" }} />

        {!token ? (
          <>
            <h1 style={{ fontSize: 28, marginBottom: 12 }}>Invalid link</h1>
            <p className="serif muted" style={{ fontSize: 16, lineHeight: 1.5, margin: "0 0 24px" }}>
              This password-reset link is missing or malformed. Please request a new one from the sign-in page.
            </p>
            <Link href="/login" className="link" style={{ fontSize: 14 }}>Back to sign in</Link>
          </>
        ) : (
          <>
            <h1 style={{ fontSize: 30, marginBottom: 12 }}>Set a new password</h1>
            <p className="serif muted" style={{ fontSize: 16.5, lineHeight: 1.5, margin: "0 0 26px" }}>
              Choose a new password for your account.
            </p>
            <ResetPasswordForm token={token} />
          </>
        )}
      </div>
    </main>
  );
}

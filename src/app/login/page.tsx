import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { SignInButton } from "./sign-in-button";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const session = await auth();
  if (session?.user) redirect("/");

  const { error } = await searchParams;
  const domain = process.env.ALLOWED_EMAIL_DOMAIN || "aydus.co";

  return (
    <main
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "24px",
      }}
    >
      <div className="card" style={{ width: "100%", maxWidth: 420, padding: "44px 40px" }}>
        <div className="eyebrow">
          <span>Aydus</span>
          <span className="dot" />
          <span>Portal</span>
        </div>
        <hr className="rule" style={{ margin: "18px 0 28px" }} />

        <h1 style={{ fontSize: 34, marginBottom: 12 }}>Sign in.</h1>
        <p className="serif muted" style={{ fontSize: 17, lineHeight: 1.5, margin: "0 0 28px" }}>
          Use your Google account to continue.
        </p>

        {error && (
          <div
            className="badge-err"
            style={{
              display: "block",
              padding: "12px 15px",
              borderRadius: 10,
              fontSize: 13.5,
              lineHeight: 1.5,
              marginBottom: 22,
              textTransform: "none",
              letterSpacing: 0,
              fontWeight: 400,
            }}
          >
            {error === "CredentialsSignin" || error === "AccessDenied"
              ? "Invalid email or password. Make sure your account has been added to the employee directory by an admin."
              : "Something went wrong signing in. Please try again."}
          </div>
        )}

        <SignInButton />

        <p className="faint" style={{ fontSize: 12, textAlign: "center", marginTop: 16 }}>
          Pre-registered employee accounts only.
        </p>
      </div>
    </main>
  );
}

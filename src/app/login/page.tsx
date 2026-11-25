import { auth, googleSignInEnabled } from "@/auth";
import { SignInButton } from "./sign-in-button";
import { AlreadySignedIn } from "./already-signed-in";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const session = await auth();
  // A silent redirect to "/" here used to mean opening /login in a browser
  // that was already signed in as someone else landed you on THEIR dashboard
  // with no indication why - confusing at best, and the wrong thing to do
  // without warning in a browser you don't fully control. Say who it is and
  // make switching accounts an explicit choice instead.
  if (session?.user) {
    return (
      <AlreadySignedIn
        name={session.user.name || session.user.email || "this account"}
        email={session.user.email || ""}
        roleLabel={session.user.roleLabel}
      />
    );
  }

  const { error } = await searchParams;
  const domain = process.env.ALLOWED_EMAIL_DOMAIN || "aydus.co";

  return (
    <main
      className="studio-page studio-auth"
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "24px",
      }}
    >
      <div className="card" style={{ width: "100%", maxWidth: 420, padding: "44px 40px" }}>
        <img src="/aydus-wordmark.png" alt="Aydus" style={{ height: 34, width: "auto", display: "block", margin: "0 auto 30px" }} />

        <h1 style={{ fontSize: 34, marginBottom: 24 }}>Sign in</h1>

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
              ? "Invalid email or password."
              : error === "GoogleNotAllowed"
                ? `Use your @${domain} Google account.`
                : error === "GoogleNoAccount"
                  ? "There's no active portal account for that Google account. Ask an admin to add you."
                  : "Something went wrong signing in. Please try again."}
          </div>
        )}

        <SignInButton googleEnabled={googleSignInEnabled} />
      </div>
    </main>
  );
}

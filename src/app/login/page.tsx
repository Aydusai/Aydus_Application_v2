import { auth, googleSignInEnabled } from "@/auth";
import { SignInButton } from "./sign-in-button";
import { AlreadySignedIn } from "./already-signed-in";
import { AuthShell } from "./auth-ui";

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

  const message = !error ? null
    : error === "CredentialsSignin" || error === "AccessDenied"
      ? "Invalid email or password."
      : error === "GoogleNotAllowed"
        ? `Use your @${domain} Google account.`
        : error === "GoogleNoAccount"
          ? "There's no active portal account for that Google account. Ask an admin to add you."
          : "Something went wrong signing in. Please try again.";

  return (
    <AuthShell>
      <SignInButton googleEnabled={googleSignInEnabled} error={message} />
    </AuthShell>
  );
}

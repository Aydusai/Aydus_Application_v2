"use client";

import { signOut } from "next-auth/react";
import Link from "next/link";
import { useState } from "react";
import { AuthShell, AuthTitle } from "./auth-ui";

/**
 * Shown at /login instead of silently redirecting when a session cookie is
 * already present in this browser - testing an invite link (or any second
 * account) in the same browser you're normally signed in on used to land you
 * straight on that other account's dashboard with no indication why. This
 * says plainly who the browser is currently signed in as, and makes
 * switching accounts an explicit choice rather than something that just
 * silently happens.
 */
export function AlreadySignedIn({
  name,
  email,
  roleLabel,
}: {
  name: string;
  email: string;
  roleLabel: string;
}) {
  const [signingOut, setSigningOut] = useState(false);

  return (
    <AuthShell>
      <AuthTitle title="Already signed in" sub={<>This browser is signed in as <strong>{name}</strong> ({email}), {roleLabel}.</>} />
      <div className="rda-auth-form">
        <Link href="/" className="pg-btn primary rda-auth-btn">Continue as {name.split(" ")[0]}</Link>
        <button type="button" className="pg-btn rda-auth-btn" disabled={signingOut}
          onClick={() => { setSigningOut(true); signOut({ callbackUrl: "/login" }); }}>
          {signingOut ? "Signing out…" : "Sign in as someone else"}
        </button>
      </div>
    </AuthShell>
  );
}

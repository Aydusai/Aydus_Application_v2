"use client";

import { signOut } from "next-auth/react";
import Link from "next/link";
import { useState } from "react";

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
    <main className="studio-page studio-auth" style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div className="card" style={{ width: "100%", maxWidth: 420, padding: "44px 40px" }}>
        <img src="/aydus-logo.png" alt="Aydus" style={{ height: 34, width: "auto", display: "block", margin: "0 auto 30px", mixBlendMode: "multiply" }} />

        <h1 style={{ fontSize: 28, marginBottom: 12 }}>Already signed in</h1>
        <p className="serif muted" style={{ fontSize: 16, lineHeight: 1.5, margin: "0 0 26px" }}>
          This browser is signed in as <strong>{name}</strong> ({email}), {roleLabel}.
        </p>

        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <Link href="/" className="btn" style={{ textAlign: "center", padding: "13px" }}>
            Continue as {name.split(" ")[0]}
          </Link>
          <button
            type="button"
            className="btn-ghost"
            style={{ padding: "13px" }}
            disabled={signingOut}
            onClick={() => { setSigningOut(true); signOut({ callbackUrl: "/login" }); }}
          >
            {signingOut ? "Signing out…" : "Sign in as someone else"}
          </button>
        </div>
      </div>
    </main>
  );
}

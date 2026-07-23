"use client";

import { signIn } from "next-auth/react";
import { useState } from "react";

export function SignInButton() {
  const [loading, setLoading] = useState(false);
  return (
    <button
      className="btn"
      style={{ width: "100%", padding: "15px" }}
      disabled={loading}
      onClick={() => {
        setLoading(true);
        signIn("credentials", { email: "hi@aydus.co", callbackUrl: "/" });
      }}
    >
      {loading ? "Redirecting…" : (
        <>
          <GoogleG />
          Sign in as Local Admin
        </>
      )}
    </button>
  );
}

function GoogleG() {
  return (
    <svg width="17" height="17" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3c-1.6 4.7-6.1 8-11.3 8-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 3.5 29.3 1.5 24 1.5 11.6 1.5 1.5 11.6 1.5 24S11.6 46.5 24 46.5 46.5 36.4 46.5 24c0-1.2-.1-2.4-.4-3.5z"/>
      <path fill="#FF3D00" d="M4.3 13.7l6.6 4.8C12.7 15 18 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 5.5 29.3 3.5 24 3.5 15.6 3.5 8.3 8.3 4.3 13.7z"/>
      <path fill="#4CAF50" d="M24 46.5c5.2 0 9.9-2 13.4-5.2l-6.2-5.2c-2 1.5-4.6 2.4-7.2 2.4-5.2 0-9.6-3.3-11.2-7.9l-6.5 5C8.2 41.6 15.5 46.5 24 46.5z"/>
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.1-4.1 5.6l6.2 5.2C41.6 36 46.5 30.6 46.5 24c0-1.2-.1-2.4-.4-3.5z"/>
    </svg>
  );
}

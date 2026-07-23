"use client";

import { signIn } from "next-auth/react";
import { useState } from "react";

export function SignInButton() {
  const [email, setEmail] = useState("hi@aydus.co");
  const [loading, setLoading] = useState(false);

  const handleSignIn = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setLoading(true);
    signIn("credentials", { email: email.trim().toLowerCase(), callbackUrl: "/" });
  };

  return (
    <form onSubmit={handleSignIn} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div>
        <label
          style={{
            display: "block",
            fontSize: 11,
            letterSpacing: ".14em",
            textTransform: "uppercase",
            fontWeight: 600,
            color: "var(--soft)",
            marginBottom: 8,
          }}
        >
          Employee Email Address
        </label>
        <input
          required
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="your.email@company.com"
          style={{
            width: "100%",
            fontFamily: "var(--font-sans)",
            fontSize: 15,
            color: "var(--ink)",
            background: "var(--paper)",
            border: "1px solid var(--line)",
            borderRadius: "var(--radius)",
            padding: "12px 14px",
            outline: "none",
          }}
        />
      </div>

      <button
        type="submit"
        className="btn"
        style={{ width: "100%", padding: "14px", marginTop: 4 }}
        disabled={loading}
      >
        {loading ? "Signing in…" : "Sign in to Portal"}
      </button>
    </form>
  );
}

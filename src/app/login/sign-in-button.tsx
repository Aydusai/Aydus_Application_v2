"use client";

import { signIn } from "next-auth/react";
import { useState } from "react";

export function SignInButton() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSignIn = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setLoading(true);
    signIn("credentials", {
      email: email.trim().toLowerCase(),
      password,
      callbackUrl: "/",
    });
  };

  return (
    <form onSubmit={handleSignIn} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div>
        <label style={labelStyle}>Work email</label>
        <input
          required
          type="email"
          autoComplete="username"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@aydus.co"
          style={inputStyle}
        />
      </div>

      <div>
        <label style={labelStyle}>Password</label>
        <input
          required
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="••••••••"
          style={inputStyle}
        />
      </div>

      <button
        type="submit"
        className="btn"
        style={{ width: "100%", padding: "14px", marginTop: 6 }}
        disabled={loading}
      >
        {loading ? "Signing in…" : "Sign in"}
      </button>

      <p className="faint" style={{ fontSize: 11.5, textAlign: "center", margin: "2px 0 0", lineHeight: 1.5 }}>
        Forgot your password? Ask an admin to reset it for you.
      </p>
    </form>
  );
}

const labelStyle: React.CSSProperties = {
  display: "block",
  fontSize: 11,
  letterSpacing: ".14em",
  textTransform: "uppercase",
  fontWeight: 600,
  color: "var(--soft)",
  marginBottom: 6,
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  fontFamily: "var(--font-sans)",
  fontSize: 14.5,
  color: "var(--ink)",
  background: "var(--paper)",
  border: "1px solid var(--line)",
  borderRadius: 8,
  padding: "10px 12px",
  outline: "none",
};

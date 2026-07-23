"use client";

import { signIn } from "next-auth/react";
import { useState } from "react";
import { resetForgotPasswordAction } from "@/app/actions";

export function SignInButton() {
  const [email, setEmail] = useState("hi@aydus.co");
  const [password, setPassword] = useState("Aydus@2026");
  const [loading, setLoading] = useState(false);
  const [showForgot, setShowForgot] = useState(false);

  // Forgot password form state
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotNewPass, setForgotNewPass] = useState("");
  const [forgotMsg, setForgotMsg] = useState("");
  const [forgotError, setForgotError] = useState("");
  const [forgotPending, setForgotPending] = useState(false);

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

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotMsg("");
    setForgotError("");
    setForgotPending(true);

    const res = await resetForgotPasswordAction(forgotEmail, forgotNewPass);
    setForgotPending(false);

    if (res.ok) {
      setForgotMsg(res.message || "Password updated! You can now sign in.");
      setEmail(forgotEmail.trim().toLowerCase());
      setPassword(forgotNewPass);
    } else {
      setForgotError(res.message || "Could not reset password.");
    }
  };

  if (showForgot) {
    return (
      <div className="card" style={{ padding: "20px", background: "var(--sheet)" }}>
        <h3 style={{ fontSize: 18, marginBottom: 6 }}>Reset Password</h3>
        <p className="faint" style={{ fontSize: 12.5, marginBottom: 16 }}>
          Enter your registered work email and choose a new password.
        </p>

        {forgotError && (
          <div className="badge-err" style={{ display: "block", padding: "8px 12px", marginBottom: 12, fontSize: 12 }}>
            {forgotError}
          </div>
        )}
        {forgotMsg && (
          <div className="badge-ok" style={{ display: "block", padding: "8px 12px", marginBottom: 12, fontSize: 12 }}>
            {forgotMsg}
          </div>
        )}

        <form onSubmit={handleForgotSubmit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div>
            <label style={labelStyle}>Registered Email</label>
            <input
              required
              type="email"
              placeholder="jane@aydus.co"
              value={forgotEmail}
              onChange={(e) => setForgotEmail(e.target.value)}
              style={inputStyle}
            />
          </div>

          <div>
            <label style={labelStyle}>New Password (min 6 chars)</label>
            <input
              required
              type="password"
              placeholder="••••••••"
              value={forgotNewPass}
              onChange={(e) => setForgotNewPass(e.target.value)}
              style={inputStyle}
            />
          </div>

          <div style={{ display: "flex", gap: 10, marginTop: 6 }}>
            <button
              type="button"
              className="btn btn-ghost"
              style={{ flex: 1, padding: "10px", fontSize: 13 }}
              onClick={() => setShowForgot(false)}
            >
              Back to Sign in
            </button>
            <button
              type="submit"
              className="btn"
              style={{ flex: 1, padding: "10px", fontSize: 13 }}
              disabled={forgotPending}
            >
              {forgotPending ? "Updating…" : "Save New Password"}
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <form onSubmit={handleSignIn} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div>
        <label style={labelStyle}>Employee Email Address</label>
        <input
          required
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="your.email@company.com"
          style={inputStyle}
        />
      </div>

      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
          <label style={{ ...labelStyle, margin: 0 }}>Password</label>
          <button
            type="button"
            onClick={() => setShowForgot(true)}
            style={{
              background: "none",
              border: "none",
              cursor: "pointer",
              fontSize: 11.5,
              color: "var(--accent)",
              fontWeight: 600,
              padding: 0,
            }}
          >
            Forgot password?
          </button>
        </div>
        <input
          required
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="••••••••"
          style={inputStyle}
        />
        <div className="faint" style={{ fontSize: 11, marginTop: 4 }}>
          Default password for new accounts: <code>Aydus@2026</code>
        </div>
      </div>

      <button
        type="submit"
        className="btn"
        style={{ width: "100%", padding: "14px", marginTop: 6 }}
        disabled={loading}
      >
        {loading ? "Signing in…" : "Sign in to Portal"}
      </button>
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

"use client";

import { signIn } from "next-auth/react";
import { useState, useTransition } from "react";
import { requestPasswordResetAction } from "@/app/actions";

export function SignInButton() {
  const [mode, setMode] = useState<"signin" | "forgot">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  // forgot-password state
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotMsg, setForgotMsg] = useState("");
  const [forgotErr, setForgotErr] = useState("");
  const [pending, startT] = useTransition();

  const handleSignIn = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setLoading(true);
    signIn("credentials", { email: email.trim().toLowerCase(), password, callbackUrl: "/" });
  };

  const handleForgot = (e: React.FormEvent) => {
    e.preventDefault();
    setForgotMsg(""); setForgotErr("");
    startT(async () => {
      const res = await requestPasswordResetAction(forgotEmail);
      if (res.ok) setForgotMsg(res.message || "If that email is registered, a reset link has been sent.");
      else setForgotErr(res.message || "Something went wrong.");
    });
  };

  if (mode === "forgot") {
    return (
      <div>
        <h3 style={{ fontSize: 17, margin: "0 0 6px" }}>Reset your password</h3>
        <p className="faint" style={{ fontSize: 12.5, margin: "0 0 16px" }}>
          Enter your email and we’ll send you a reset link.
        </p>

        {forgotErr && <div className="badge-err" style={bannerStyle}>{forgotErr}</div>}
        {forgotMsg && <div className="badge-ok" style={bannerStyle}>{forgotMsg}</div>}

        <form onSubmit={handleForgot} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div>
            <label style={labelStyle}>Email</label>
            <input required type="email" autoComplete="username" value={forgotEmail}
              onChange={(e) => setForgotEmail(e.target.value)} placeholder="Enter your email here" style={inputStyle} />
          </div>
          <div style={{ display: "flex", gap: 10 }}>
            <button type="button" className="btn btn-ghost" style={{ flex: 1, padding: "11px", fontSize: 13 }}
              onClick={() => { setMode("signin"); setForgotMsg(""); setForgotErr(""); }}>
              Back to sign in
            </button>
            <button type="submit" className="btn" style={{ flex: 1, padding: "11px", fontSize: 13 }} disabled={pending}>
              {pending ? "Sending…" : "Send reset link"}
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <form onSubmit={handleSignIn} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div>
        <label style={labelStyle}>Email</label>
        <input required type="email" autoComplete="username" value={email}
          onChange={(e) => setEmail(e.target.value)} placeholder="Enter your email here" style={inputStyle} />
      </div>

      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
          <label style={{ ...labelStyle, margin: 0 }}>Password</label>
          <button type="button" onClick={() => setMode("forgot")}
            style={{ background: "none", border: "none", cursor: "pointer", fontSize: 11.5, color: "var(--accent)", fontWeight: 600, padding: 0 }}>
            Forgot password?
          </button>
        </div>
        <input required type="password" autoComplete="current-password" value={password}
          onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" style={inputStyle} />
      </div>

      <button type="submit" className="btn" style={{ width: "100%", padding: "14px", marginTop: 6 }} disabled={loading}>
        {loading ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}

const labelStyle: React.CSSProperties = {
  display: "block", fontSize: 11, letterSpacing: ".14em", textTransform: "uppercase",
  fontWeight: 600, color: "var(--soft)", marginBottom: 6,
};

const inputStyle: React.CSSProperties = {
  width: "100%", fontFamily: "var(--font-sans)", fontSize: 14.5, color: "var(--ink)",
  background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 8,
  padding: "10px 12px", outline: "none",
};

const bannerStyle: React.CSSProperties = {
  display: "block", padding: "9px 12px", borderRadius: 8, fontSize: 12.5, marginBottom: 14,
  textTransform: "none", letterSpacing: 0, fontWeight: 400,
};

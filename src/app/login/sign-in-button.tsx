"use client";

import { signIn } from "next-auth/react";
import { useState, useTransition } from "react";
import { requestPasswordResetAction } from "@/app/actions";

export function SignInButton({ googleEnabled = false }: { googleEnabled?: boolean }) {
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

      {googleEnabled && (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 10, color: "var(--soft)", fontSize: 11.5 }}>
            <span style={{ flex: 1, height: 1, background: "var(--line)" }} />
            or
            <span style={{ flex: 1, height: 1, background: "var(--line)" }} />
          </div>
          <button type="button" className="btn btn-ghost" disabled={loading}
            onClick={() => { setLoading(true); signIn("google", { callbackUrl: "/" }); }}
            style={{ width: "100%", padding: "13px", display: "flex", alignItems: "center", justifyContent: "center", gap: 10 }}>
            <GoogleMark />
            Continue with Google
          </button>
        </>
      )}
    </form>
  );
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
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

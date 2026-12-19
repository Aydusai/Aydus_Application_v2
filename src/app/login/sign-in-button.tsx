"use client";

import { signIn } from "next-auth/react";
import { useState, useTransition } from "react";
import { requestPasswordResetAction } from "@/app/actions";
import { AuthTitle, AuthBanner, PasswordInput } from "./auth-ui";

export function SignInButton({ googleEnabled = false, error = null }: { googleEnabled?: boolean; error?: string | null }) {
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
      <>
        <AuthTitle title="Reset your password" sub="Enter your email and we’ll send you a reset link." />
        <form onSubmit={handleForgot} className="rda-auth-form">
          {forgotErr && <AuthBanner kind="err">{forgotErr}</AuthBanner>}
          {forgotMsg && <AuthBanner kind="ok">{forgotMsg}</AuthBanner>}
          <label className="rda-field">
            Email
            <input required type="email" autoComplete="username" value={forgotEmail} className="rda-input rda-auth-input"
              onChange={(e) => setForgotEmail(e.target.value)} placeholder="Enter your email here" />
          </label>
          <div className="rda-auth-two">
            <button type="button" className="pg-btn rda-auth-btn"
              onClick={() => { setMode("signin"); setForgotMsg(""); setForgotErr(""); }}>
              Back to sign in
            </button>
            <button type="submit" className="pg-btn primary rda-auth-btn" disabled={pending}>
              {pending ? "Sending…" : "Send reset link"}
            </button>
          </div>
        </form>
      </>
    );
  }

  return (
    <>
      <AuthTitle title="Sign in" sub="Welcome back to the Aydus team portal." />
      {error && <div className="rda-auth-gap"><AuthBanner kind="err">{error}</AuthBanner></div>}
      {googleEnabled && (
        <>
          <button type="button" className="pg-btn rda-auth-btn rda-auth-google" disabled={loading}
            onClick={() => { setLoading(true); signIn("google", { callbackUrl: "/" }); }}>
            <GoogleMark />
            Continue with Google
          </button>
          <div className="rda-auth-or"><span />or<span /></div>
        </>
      )}
      <form onSubmit={handleSignIn} className="rda-auth-form">
        <label className="rda-field">
          Email
          <input required type="email" autoComplete="username" value={email} className="rda-input rda-auth-input"
            onChange={(e) => setEmail(e.target.value)} placeholder="Enter your email here" />
        </label>
        <div className="rda-field">
          <span className="rda-auth-labelrow">
            <label htmlFor="rda-signin-pw">Password</label>
            <button type="button" className="rda-lnk" onClick={() => setMode("forgot")}>Forgot password?</button>
          </span>
          <PasswordInput id="rda-signin-pw" required autoComplete="current-password" value={password}
            onChange={(e) => setPassword(e.target.value)} />
        </div>
        <button type="submit" className="pg-btn primary rda-auth-btn" disabled={loading}>
          {loading ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </>
  );
}

function GoogleMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}


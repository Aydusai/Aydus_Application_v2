"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { resetPasswordWithTokenAction } from "@/app/actions";
import { AuthBanner, PasswordInput } from "@/app/login/auth-ui";

export function ResetPasswordForm({ token }: { token: string }) {
  const router = useRouter();
  const [pw, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  const [pending, startT] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(""); setOk("");
    if (pw.length < 8) return setErr("Password must be at least 8 characters.");
    if (pw !== confirm) return setErr("The two passwords don’t match.");
    startT(async () => {
      const res = await resetPasswordWithTokenAction(token, pw);
      if (!res.ok) { setErr(res.message || "Couldn’t reset your password."); return; }
      setOk((res.message || "Password updated.") + " Redirecting to sign in…");
      setTimeout(() => router.push("/login"), 1600);
    });
  }

  return (
    <form onSubmit={submit} className="rda-auth-form">
      {err && <AuthBanner kind="err">{err}</AuthBanner>}
      {ok && <AuthBanner kind="ok">{ok}</AuthBanner>}

      <div className="rda-field">
        <label htmlFor="rda-rp-new">New password</label>
        <PasswordInput id="rda-rp-new" required autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="At least 8 characters" />
      </div>
      <div className="rda-field">
        <label htmlFor="rda-rp-confirm">Confirm new password</label>
        <PasswordInput id="rda-rp-confirm" required autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Repeat it" />
      </div>

      <button type="submit" className="pg-btn primary rda-auth-btn" disabled={pending || !!ok}>
        {pending ? "Saving…" : "Set new password"}
      </button>
    </form>
  );
}

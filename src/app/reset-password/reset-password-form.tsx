"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { resetPasswordWithTokenAction } from "@/app/actions";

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
    <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {err && <div className="badge-err" style={banner}>{err}</div>}
      {ok && <div className="badge-ok" style={banner}>{ok}</div>}

      <div>
        <label style={labelStyle}>New password</label>
        <input required type="password" autoComplete="new-password" value={pw}
          onChange={(e) => setPw(e.target.value)} placeholder="At least 8 characters" style={inputStyle} />
      </div>
      <div>
        <label style={labelStyle}>Confirm new password</label>
        <input required type="password" autoComplete="new-password" value={confirm}
          onChange={(e) => setConfirm(e.target.value)} placeholder="Repeat it" style={inputStyle} />
      </div>

      <button type="submit" className="btn" style={{ width: "100%", padding: "14px", marginTop: 6 }} disabled={pending || !!ok}>
        {pending ? "Saving…" : "Set new password"}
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
  background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 8, padding: "10px 12px", outline: "none",
};
const banner: React.CSSProperties = {
  display: "block", padding: "9px 12px", borderRadius: 8, fontSize: 12.5,
  textTransform: "none", letterSpacing: 0, fontWeight: 400,
};

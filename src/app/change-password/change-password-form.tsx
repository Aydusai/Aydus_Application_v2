"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { changeOwnPasswordAction } from "@/app/actions";

export function ChangePasswordForm({ forced }: { forced: boolean }) {
  const router = useRouter();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [pending, startT] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (next.length < 8) return setError("New password must be at least 8 characters.");
    if (next !== confirm) return setError("The two new passwords don't match.");

    startT(async () => {
      const res = await changeOwnPasswordAction(current, next);
      if (!res.ok) return setError(res.message || "Couldn't update your password.");
      router.push("/");
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {error && (
        <div className="badge-err" style={{ display: "block", padding: "10px 14px", borderRadius: 8, fontSize: 13, textTransform: "none", letterSpacing: 0, fontWeight: 400 }}>
          {error}
        </div>
      )}

      {!forced && (
        <div>
          <label style={labelStyle}>Current password</label>
          <input required type="password" autoComplete="current-password" value={current}
            onChange={(e) => setCurrent(e.target.value)} placeholder="••••••••" style={inputStyle} />
        </div>
      )}

      <div>
        <label style={labelStyle}>New password</label>
        <input required type="password" autoComplete="new-password" value={next}
          onChange={(e) => setNext(e.target.value)} placeholder="At least 8 characters" style={inputStyle} />
      </div>

      <div>
        <label style={labelStyle}>Confirm new password</label>
        <input required type="password" autoComplete="new-password" value={confirm}
          onChange={(e) => setConfirm(e.target.value)} placeholder="Repeat it" style={inputStyle} />
      </div>

      <button type="submit" className="btn" style={{ width: "100%", padding: "14px", marginTop: 6 }} disabled={pending}>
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
  background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 8,
  padding: "10px 12px", outline: "none",
};

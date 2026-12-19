"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { changeOwnPasswordAction } from "@/app/actions";
import { AuthBanner, PasswordInput } from "@/app/login/auth-ui";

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
    <form onSubmit={submit} className="rda-auth-form">
      {error && <AuthBanner kind="err">{error}</AuthBanner>}

      {/* Right after a temporary password there's nothing to re-check, so this only shows for a normal change. */}
      {!forced && (
        <div className="rda-field">
          <label htmlFor="rda-cp-current">Current password</label>
          <PasswordInput id="rda-cp-current" required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        </div>
      )}
      <div className="rda-field">
        <label htmlFor="rda-cp-new">New password</label>
        <PasswordInput id="rda-cp-new" required autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} placeholder="At least 8 characters" />
      </div>
      <div className="rda-field">
        <label htmlFor="rda-cp-confirm">Confirm new password</label>
        <PasswordInput id="rda-cp-confirm" required autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Repeat it" />
      </div>

      <button type="submit" className="pg-btn primary rda-auth-btn" disabled={pending}>
        {pending ? "Saving…" : "Set new password"}
      </button>
    </form>
  );
}

"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { acceptJoiningRequestAction } from "@/app/actions";

/**
 * Onboard: the request becomes an employee, and their page opens at the
 * Tools section so the admin can pick what they get.
 */
export function OnboardRequestButton({ userId, label = "Onboard" }: { userId: string; label?: string }) {
  const router = useRouter();
  const [pending, startT] = useTransition();
  const [error, setError] = useState("");
  return (
    <>
      <button
        type="button"
        className="fl-btn sm"
        disabled={pending}
        onClick={() => startT(async () => {
          setError("");
          try {
            const res = await acceptJoiningRequestAction(userId);
            if (!res.ok) { setError(res.message || "Couldn't onboard them."); return; }
            router.push(`/admin/employees/${userId}#access`);
          } catch {
            setError("The app was just updated. Reload the page and try again.");
          }
        })}
      >
        {pending ? "Onboarding…" : label}
      </button>
      {error && <div role="alert" style={{ color: "var(--err)", fontSize: 12.5, marginTop: 4, whiteSpace: "normal" }}>{error}</div>}
    </>
  );
}

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { ChangePasswordForm } from "./change-password-form";

// Lives OUTSIDE the (portal) group so the "must change password" gate in the
// portal layout can redirect here without looping.
export default async function ChangePasswordPage() {
  const user = await requireUser();

  const account = await prisma.user.findUnique({
    where: { id: user.id },
    select: { mustChangePassword: true, status: true },
  });
  if (!account || account.status !== "ACTIVE") redirect("/login");

  const forced = account.mustChangePassword;

  return (
    <main style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div className="card" style={{ width: "100%", maxWidth: 430, padding: "44px 40px" }}>
        <div className="eyebrow">
          <span>Aydus</span><span className="dot" /><span>Portal</span>
        </div>
        <hr className="rule" style={{ margin: "18px 0 28px" }} />

        <h1 style={{ fontSize: 30, marginBottom: 12 }}>
          {forced ? "Set your password." : "Change password."}
        </h1>
        <p className="serif muted" style={{ fontSize: 16.5, lineHeight: 1.5, margin: "0 0 26px" }}>
          {forced
            ? "You're signed in with a temporary password. Choose your own to continue."
            : "Pick a new password for your account."}
        </p>

        <ChangePasswordForm forced={forced} />
      </div>
    </main>
  );
}

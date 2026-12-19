import { redirect } from "next/navigation";
import { requireUser } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { ChangePasswordForm } from "./change-password-form";
import { AuthShell, AuthTitle } from "@/app/login/auth-ui";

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
    <AuthShell>
      <AuthTitle
        title={forced ? "Set your password" : "Change password"}
        sub={forced ? "Your account was given a temporary password. Choose your own to continue." : "Pick a new password for your account."}
      />
      <ChangePasswordForm forced={forced} />
    </AuthShell>
  );
}

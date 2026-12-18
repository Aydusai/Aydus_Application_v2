import { createHash } from "crypto";
import { prisma } from "@/lib/prisma";

export const hashInviteToken = (raw: string) => createHash("sha256").update(raw).digest("hex");

/**
 * The invite a raw token points at, if it can still be used: not used, not
 * revoked, not expired, and nobody has an account with that email yet.
 * Kept out of the server-actions file so it isn't callable from the browser.
 */
export async function findUsableInvite(rawToken: string) {
  const token = (rawToken || "").trim();
  if (!token) return null;
  const invite = await prisma.employeeInvite.findUnique({ where: { tokenHash: hashInviteToken(token) } });
  if (!invite || invite.usedAt || invite.revokedAt || invite.expiresAt < new Date()) return null;
  if (await prisma.user.findUnique({ where: { email: invite.email } })) return null;
  return invite;
}

/**
 * Why an intake link can't be used, so the page can say the right thing:
 * "used" (they already sent their details), "expired", "revoked" or "invalid".
 */
export async function onboardingInviteProblem(rawToken: string): Promise<"used" | "expired" | "revoked" | "invalid"> {
  const token = (rawToken || "").trim();
  if (!token) return "invalid";
  const invite = await prisma.onboardingInvite.findUnique({ where: { tokenHash: hashInviteToken(token) } });
  if (!invite) return "invalid";
  if (invite.usedAt) return "used";
  if (invite.revokedAt) return "revoked";
  return "expired";
}

/** Same shape of check as findUsableInvite, for the new-hire intake link (OnboardingInvite). */
export async function findUsableOnboardingInvite(rawToken: string) {
  const token = (rawToken || "").trim();
  if (!token) return null;
  const invite = await prisma.onboardingInvite.findUnique({ where: { tokenHash: hashInviteToken(token) } });
  if (!invite || invite.usedAt || invite.revokedAt || invite.expiresAt < new Date()) return null;
  return invite;
}

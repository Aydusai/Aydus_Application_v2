import { prisma } from "@/lib/prisma";
import { type SessionUser } from "@/lib/core";
import { decryptKyc } from "@/lib/secret-box";
import { CATEGORIES } from "@/lib/reimbursement";

/**
 * Reimbursements and payments: who decides, and the numbers the form needs.
 *
 * Claims are decided by the Super Admin and anyone with the "Approve
 * reimbursements" (claims.approve) switch on, not by managers: money leaves
 * the company on an approval.
 */

export function isClaimsAdmin(user: Pick<SessionUser, "role" | "permissions"> | null): boolean {
  return !!user && (user.role === "SUPER_ADMIN" || user.permissions.includes("claims.approve"));
}

/** Everyone who should hear about a new claim: active approvers. */
export async function claimsAdmins(): Promise<{ id: string; email: string; name: string | null }[]> {
  const rows = await prisma.user.findMany({
    where: { status: "ACTIVE", userType: "EMPLOYEE" },
    select: {
      id: true, email: true, name: true,
      role: { select: { name: true, permissions: { select: { permission: { select: { key: true } } } } } },
      userPermissions: { select: { permission: { select: { key: true } } } },
    },
  });
  return rows
    .filter((u) => isClaimsAdmin({
      role: u.role?.name ?? "EMPLOYEE",
      permissions: [...(u.role?.permissions ?? []).map((p) => p.permission.key), ...u.userPermissions.map((p) => p.permission.key)],
    }))
    .map((u) => ({ id: u.id, email: u.email, name: u.name }));
}

/** "2026-12" for a date, in UTC (claims store UTC midnight). */
export const monthKey = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

/** First day of the date's month, UTC midnight: what Reimbursement.forMonth holds. */
export const monthStart = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));

/**
 * How much of each capped category this person has already committed per
 * month (approved plus still pending: two claims in one month can't each take
 * the whole budget). Keyed "YYYY-MM|CATEGORY".
 */
export async function claimedByMonth(userId: string, opts: { exceptClaimId?: string; since?: Date } = {}): Promise<Record<string, number>> {
  const capped = CATEGORIES.filter((c) => c.budget !== null).map((c) => c.key as string);
  const items = await prisma.reimbursementItem.findMany({
    where: {
      category: { in: capped },
      claim: {
        userId,
        kind: "REIMBURSEMENT",
        status: { in: ["PENDING", "APPROVED"] },
        ...(opts.exceptClaimId ? { id: { not: opts.exceptClaimId } } : {}),
        ...(opts.since ? { forMonth: { gte: opts.since } } : {}),
      },
    },
    select: { category: true, claimable: true, claim: { select: { forMonth: true } } },
  });
  const out: Record<string, number> = {};
  for (const i of items) {
    const k = `${monthKey(i.claim.forMonth)}|${i.category}`;
    out[k] = Math.round(((out[k] ?? 0) + i.claimable) * 100) / 100;
  }
  return out;
}

/**
 * The bank account a payout goes to: the one on the person's KYC record
 * (filled in on the joining form, or by an admin). Null when there's none.
 */
export async function payoutBankFor(userId: string): Promise<{ holderName: string; ifsc: string; accountNumber: string; masked: string } | null> {
  const row = await prisma.employeeKyc.findUnique({
    where: { userId },
    select: { accountNumber: true, ifsc: true, user: { select: { name: true, email: true } } },
  });
  if (!row?.accountNumber || !row.ifsc) return null;
  let accountNumber: string;
  try {
    accountNumber = decryptKyc(row.accountNumber);
  } catch {
    return null;
  }
  if (!/^\d{6,18}$/.test(accountNumber)) return null;
  return {
    holderName: row.user.name?.trim() || row.user.email,
    ifsc: row.ifsc,
    accountNumber,
    masked: `•••• ${accountNumber.slice(-4)}`,
  };
}

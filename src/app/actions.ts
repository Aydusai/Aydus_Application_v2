"use server";

import { randomBytes, createHash } from "crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  requireUser,
  can,
  audit,
  parseISODate,
  createLeaveRequest,
  decideLeaveRequest,
  sendPasswordResetEmail,
  LOCKED_FOR_SUPER_ADMIN,
  type SubmitResult,
  type DecisionResult,
  type PermissionKey,
} from "@/lib/core";
import { hashPassword, verifyPassword, generateTempPassword } from "@/lib/password";

// ==========================================
// 1. Time Off Actions
// ==========================================

export async function submitLeaveAction(input: {
  startDate: string;
  endDate: string;
  reason?: string;
}): Promise<SubmitResult> {
  const user = await requireUser();
  if (!can(user, "timeoff.request")) {
    return { ok: false, message: "You don't have permission to request leave." };
  }
  const res = await createLeaveRequest(user.id, input);
  if (res.ok) revalidatePath("/timeoff");
  return res;
}

export async function decideLeaveAction(
  requestId: string,
  action: "approve" | "deny"
): Promise<DecisionResult> {
  const user = await requireUser();
  if (!can(user, "timeoff.approve")) {
    return { ok: false, message: "You don't have permission to approve leave." };
  }
  const res = await decideLeaveRequest({
    requestId,
    action,
    via: "In-app",
    deciderId: user.id,
    deciderEmail: user.email ?? undefined,
  });
  if (res.ok) {
    revalidatePath("/timeoff/approvals");
    revalidatePath("/timeoff");
  }
  return res;
}

// ==========================================
// 2. Employee Actions
// ==========================================

const employeeSchema = z.object({
  name: z.string().trim().min(1, "Name is required."),
  email: z.string().trim().email("A valid email is required."),
  joinDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a join date."),
  annualEntitlement: z.coerce.number().int().min(0).max(365),
  roleId: z.string().min(1, "Pick a role."),
  status: z.enum(["ACTIVE", "EXITED"]),
});

export type EmployeeInput = z.infer<typeof employeeSchema>;
type Result = { ok: boolean; message?: string };

export async function createEmployee(input: EmployeeInput): Promise<Result> {
  const actor = await requireUser();
  if (!can(actor, "users.manage")) return { ok: false, message: "You can't manage employees." };

  const parsed = employeeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  const email = d.email.toLowerCase();

  if (await prisma.user.findUnique({ where: { email } })) {
    return { ok: false, message: "A user with that email already exists." };
  }
  const jd = parseISODate(d.joinDate);
  if (!jd) return { ok: false, message: "Invalid join date." };

  // A unique random temporary password per account (never a shared company-wide
  // default). The employee is forced to replace it on first sign-in.
  const tempPassword = generateTempPassword();

  await prisma.user.create({
    data: {
      name: d.name,
      email,
      joinDate: jd,
      annualEntitlement: d.annualEntitlement,
      roleId: d.roleId,
      status: d.status,
      passwordHash: hashPassword(tempPassword),
      mustChangePassword: true,
    },
  });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "user.create", target: email });
  revalidatePath("/admin/employees");
  return { ok: true, message: `Employee added. Temporary password: ${tempPassword}` };
}

export async function resetEmployeePasswordAction(
  userId: string,
  newPassword?: string
): Promise<Result> {
  const actor = await requireUser();
  if (!can(actor, "users.manage")) return { ok: false, message: "You can't manage employee passwords." };

  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) return { ok: false, message: "Employee not found." };

  const passToSet = newPassword?.trim() || generateTempPassword();
  if (passToSet.length < 6) return { ok: false, message: "Password must be at least 6 characters." };

  await prisma.user.update({
    where: { id: userId },
    // Temporary password — the employee must set their own on next sign-in.
    data: { passwordHash: hashPassword(passToSet), mustChangePassword: true },
  });

  await audit({ actorId: actor.id, actorEmail: actor.email, action: "user.reset_password", target: target.email });
  revalidatePath("/admin/employees");
  return { ok: true, message: `Password reset to: ${passToSet}` };
}

/**
 * SECURITY: the previous public `resetForgotPasswordAction` was removed.
 * It reset ANY account's password with no verification (no token, no email
 * confirmation, no current password), which allowed full account takeover of
 * any user — including Super Admin — from the public login page.
 *
 * Password resets are now admin-only via `resetEmployeePasswordAction` below.
 * A proper token-based email reset flow can be added once SMTP is verified.
 */

/** Signed-in user changes their own password (also clears the must-change flag). */
export async function changeOwnPasswordAction(
  currentPassword: string,
  newPassword: string
): Promise<Result> {
  const actor = await requireUser();

  const trimmed = (newPassword ?? "").trim();
  if (trimmed.length < 8) return { ok: false, message: "New password must be at least 8 characters." };

  const dbUser = await prisma.user.findUnique({ where: { id: actor.id } });
  if (!dbUser) return { ok: false, message: "Account not found." };

  if (!verifyPassword(currentPassword ?? "", dbUser.passwordHash)) {
    return { ok: false, message: "Your current password is incorrect." };
  }
  if (verifyPassword(trimmed, dbUser.passwordHash)) {
    return { ok: false, message: "Please choose a password different from your current one." };
  }

  await prisma.user.update({
    where: { id: dbUser.id },
    data: { passwordHash: hashPassword(trimmed), mustChangePassword: false },
  });

  await audit({ actorId: dbUser.id, actorEmail: dbUser.email, action: "user.change_own_password", target: dbUser.email });
  return { ok: true, message: "Password updated." };
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/**
 * Public "forgot password": emails a one-time reset link. Always returns a
 * generic success (never reveals whether an email is registered). Only a HASH
 * of the token is stored; the raw token lives only in the emailed link.
 */
export async function requestPasswordResetAction(emailInput: string): Promise<Result> {
  const email = (emailInput || "").trim().toLowerCase();
  const generic = { ok: true, message: "If that email is registered, we’ve sent a reset link. Check your inbox." };
  if (!email) return { ok: false, message: "Enter your work email address." };

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || user.status !== "ACTIVE") return generic; // don't leak account existence

  // Invalidate any previous unused tokens for this user.
  await prisma.passwordResetToken.deleteMany({ where: { userId: user.id, usedAt: null } });

  const rawToken = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
  await prisma.passwordResetToken.create({
    data: { tokenHash: sha256(rawToken), userId: user.id, expiresAt },
  });

  const base = process.env.AUTH_URL || "http://localhost:3000";
  const url = `${base}/reset-password?token=${encodeURIComponent(rawToken)}`;
  await sendPasswordResetEmail(user.email, user.name || user.email, url);
  await audit({ actorId: user.id, actorEmail: user.email, action: "user.request_password_reset", target: user.email });

  return generic;
}

/** Public: consume a reset token and set a new password. */
export async function resetPasswordWithTokenAction(rawToken: string, newPassword: string): Promise<Result> {
  const token = (rawToken || "").trim();
  const pw = (newPassword || "").trim();
  if (!token) return { ok: false, message: "Invalid or missing reset link." };
  if (pw.length < 8) return { ok: false, message: "New password must be at least 8 characters." };

  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: sha256(token) },
    include: { user: true },
  });
  if (!record || record.usedAt || record.expiresAt < new Date() || record.user.status !== "ACTIVE") {
    return { ok: false, message: "This reset link is invalid or has expired. Please request a new one." };
  }

  await prisma.$transaction([
    prisma.user.update({
      where: { id: record.userId },
      data: { passwordHash: hashPassword(pw), mustChangePassword: false },
    }),
    prisma.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
  ]);
  await audit({ actorId: record.userId, actorEmail: record.user.email, action: "user.reset_password_via_token", target: record.user.email });

  return { ok: true, message: "Password updated. You can now sign in." };
}

export async function updateEmployee(id: string, input: EmployeeInput): Promise<Result> {
  const actor = await requireUser();
  if (!can(actor, "users.manage")) return { ok: false, message: "You can't manage employees." };

  const parsed = employeeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;

  const current = await prisma.user.findUnique({ where: { id } });
  if (!current) return { ok: false, message: "Employee not found." };

  const roleChanged = d.roleId !== current.roleId;
  if (roleChanged && !can(actor, "roles.assign")) {
    return { ok: false, message: "You can't change roles." };
  }
  // Safety: don't let admins change their own role or deactivate themselves here.
  if (id === actor.id && (roleChanged || d.status === "EXITED")) {
    return { ok: false, message: "You can't change your own role or status." };
  }

  const email = d.email.toLowerCase();
  if (email !== current.email) {
    const clash = await prisma.user.findUnique({ where: { email } });
    if (clash) return { ok: false, message: "Another user already has that email." };
  }
  const jd = parseISODate(d.joinDate);
  if (!jd) return { ok: false, message: "Invalid join date." };

  await prisma.user.update({
    where: { id },
    data: {
      name: d.name,
      email,
      joinDate: jd,
      annualEntitlement: d.annualEntitlement,
      roleId: d.roleId,
      status: d.status,
    },
  });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "user.update", target: email,
    meta: { roleChanged, status: d.status } });
  revalidatePath("/admin/employees");
  return { ok: true };
}

// ==========================================
// 3. Permission Actions
// ==========================================

export async function setGrant(
  roleId: string,
  permissionKey: string,
  enabled: boolean
): Promise<{ ok: boolean; message?: string }> {
  const actor = await requireUser();
  if (!can(actor, "permissions.manage")) return { ok: false, message: "You can't manage permissions." };

  const [role, perm] = await Promise.all([
    prisma.role.findUnique({ where: { id: roleId } }),
    prisma.permission.findUnique({ where: { key: permissionKey } }),
  ]);
  if (!role || !perm) return { ok: false, message: "Unknown role or permission." };

  // Never remove a locked permission from Super Admin (prevents lockout).
  if (role.name === "SUPER_ADMIN" && !enabled && LOCKED_FOR_SUPER_ADMIN.includes(permissionKey as PermissionKey)) {
    return { ok: false, message: "This permission is locked for Super Admin." };
  }

  if (enabled) {
    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: role.id, permissionId: perm.id } },
      update: {},
      create: { roleId: role.id, permissionId: perm.id },
    });
  } else {
    await prisma.rolePermission.deleteMany({ where: { roleId: role.id, permissionId: perm.id } });
  }

  await audit({
    actorId: actor.id,
    actorEmail: actor.email,
    action: "permission.toggle",
    target: `${role.name}:${permissionKey}`,
    meta: { enabled },
  });

  revalidatePath("/admin/permissions");
  return { ok: true };
}

export async function setUserGrant(
  userId: string,
  permissionKey: string,
  enabled: boolean
): Promise<{ ok: boolean; message?: string }> {
  const actor = await requireUser();
  if (!can(actor, "permissions.manage")) return { ok: false, message: "You can't manage permissions." };

  const [targetUser, perm] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, include: { role: true } }),
    prisma.permission.findUnique({ where: { key: permissionKey } }),
  ]);
  if (!targetUser || !perm) return { ok: false, message: "Unknown user or permission." };

  if (targetUser.role.name === "SUPER_ADMIN") {
    return { ok: false, message: "Super Admin automatically has all permissions." };
  }

  if (enabled) {
    await prisma.userPermission.upsert({
      where: { userId_permissionId: { userId: targetUser.id, permissionId: perm.id } },
      update: {},
      create: { userId: targetUser.id, permissionId: perm.id },
    });
  } else {
    await prisma.userPermission.deleteMany({
      where: { userId: targetUser.id, permissionId: perm.id },
    });
  }

  await audit({
    actorId: actor.id,
    actorEmail: actor.email,
    action: "user_permission.toggle",
    target: `${targetUser.email}:${permissionKey}`,
    meta: { enabled },
  });

  revalidatePath("/admin/permissions");
  return { ok: true };
}

// ==========================================
// 4. Sheets (client-campaign Google Sheets)
// ==========================================

const sheetSchema = z.object({
  title: z.string().trim().min(1, "Give the sheet a name."),
  url: z.string().trim().url("Enter a valid Google Sheets link."),
  category: z.string().trim().max(80).optional(),
  description: z.string().trim().max(500).optional(),
});
export type SheetInput = z.infer<typeof sheetSchema>;

function assertGoogleSheet(url: string): boolean {
  return /\/spreadsheets\/d\/[a-zA-Z0-9_-]+/.test(url);
}

export async function addSheetAction(input: SheetInput): Promise<Result> {
  const actor = await requireUser();
  if (!can(actor, "sheets.manage")) return { ok: false, message: "You can’t manage sheets." };

  const parsed = sheetSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  if (!assertGoogleSheet(d.url)) return { ok: false, message: "That doesn’t look like a Google Sheets link." };

  await prisma.sheet.create({
    data: {
      title: d.title,
      url: d.url,
      category: d.category?.trim() || null,
      description: d.description?.trim() || null,
      addedById: actor.id,
    },
  });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "sheet.create", target: d.title });
  revalidatePath("/sheets");
  return { ok: true };
}

export async function updateSheetAction(id: string, input: SheetInput): Promise<Result> {
  const actor = await requireUser();
  if (!can(actor, "sheets.manage")) return { ok: false, message: "You can’t manage sheets." };

  const parsed = sheetSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  if (!assertGoogleSheet(d.url)) return { ok: false, message: "That doesn’t look like a Google Sheets link." };

  const existing = await prisma.sheet.findUnique({ where: { id } });
  if (!existing) return { ok: false, message: "Sheet not found." };

  await prisma.sheet.update({
    where: { id },
    data: {
      title: d.title,
      url: d.url,
      category: d.category?.trim() || null,
      description: d.description?.trim() || null,
    },
  });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "sheet.update", target: d.title });
  revalidatePath("/sheets");
  revalidatePath(`/sheets/${id}`);
  return { ok: true };
}

export async function deleteSheetAction(id: string): Promise<Result> {
  const actor = await requireUser();
  if (!can(actor, "sheets.manage")) return { ok: false, message: "You can’t manage sheets." };

  const existing = await prisma.sheet.findUnique({ where: { id } });
  if (!existing) return { ok: false, message: "Sheet not found." };

  await prisma.sheet.delete({ where: { id } });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "sheet.delete", target: existing.title });
  revalidatePath("/sheets");
  return { ok: true };
}

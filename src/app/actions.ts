"use server";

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
  LOCKED_FOR_SUPER_ADMIN,
  type SubmitResult,
  type DecisionResult,
  type PermissionKey,
} from "@/lib/core";
import { hashPassword, DEFAULT_EMPLOYEE_PASSWORD } from "@/lib/password";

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

  const defaultPasswordHash = hashPassword(DEFAULT_EMPLOYEE_PASSWORD);

  await prisma.user.create({
    data: {
      name: d.name,
      email,
      joinDate: jd,
      annualEntitlement: d.annualEntitlement,
      roleId: d.roleId,
      status: d.status,
      passwordHash: defaultPasswordHash,
    },
  });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "user.create", target: email });
  revalidatePath("/admin/employees");
  return { ok: true };
}

export async function resetEmployeePasswordAction(
  userId: string,
  newPassword?: string
): Promise<Result> {
  const actor = await requireUser();
  if (!can(actor, "users.manage")) return { ok: false, message: "You can't manage employee passwords." };

  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) return { ok: false, message: "Employee not found." };

  const passToSet = newPassword?.trim() || DEFAULT_EMPLOYEE_PASSWORD;
  if (passToSet.length < 6) return { ok: false, message: "Password must be at least 6 characters." };

  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash: hashPassword(passToSet) },
  });

  await audit({ actorId: actor.id, actorEmail: actor.email, action: "user.reset_password", target: target.email });
  revalidatePath("/admin/employees");
  return { ok: true, message: `Password reset to: ${passToSet}` };
}

export async function resetForgotPasswordAction(
  emailInput: string,
  newPassword: string
): Promise<Result> {
  const email = emailInput.trim().toLowerCase();
  if (!email) return { ok: false, message: "Enter your work email address." };
  if (!newPassword || newPassword.trim().length < 6) {
    return { ok: false, message: "New password must be at least 6 characters." };
  }

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || user.status !== "ACTIVE") {
    return { ok: false, message: "We couldn't find an active account registered to that email." };
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: hashPassword(newPassword.trim()) },
  });

  await audit({ actorId: user.id, actorEmail: user.email, action: "user.forgot_password_reset", target: user.email });
  return { ok: true, message: "Password updated successfully! You can now sign in." };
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

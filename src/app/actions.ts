"use server";

import { randomBytes, createHash } from "crypto";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { templateForInvite, formatName, parseCompanySignature, istLabel, deviceOf, pngBytes, type CompanySignature } from "@/lib/agreement-formats";
import {
  requireUser,
  can,
  isAdminAccess,
  audit,
  GOAL_STATUS_BUILTINS,
  parseISODate,
  countWorkingDays,
  getBalance,
  leaveWindow,
  splitPending,
  paidDaysFor,
  round1,
  toISODate,
  createLeaveRequest,
  decideLeaveRequest,
  ensureDefaultBoard,
  uniqueCampaignSlug,
  notify,
  usersByLabels,
  splitOwners,
  fmtDate,
  sendTaskAssignedEmail,
  sendGoalAssignedEmail,
  sendTicketAssignedEmail,
  sendTicketClosedEmail,
  sendTicketReopenedEmail,
  ticketVisibleWhere,
  sendPasswordResetEmail,
  sendInviteEmail,
  EMPLOYEE_DEFAULT_PERMISSIONS,
  LOCKED_FOR_SUPER_ADMIN,
  canCreateSpaces,
  type SubmitResult,
  type DecisionResult,
  type PermissionKey,
  namesByIds,
  ensureSpaceBoard,
  sendIntakeSubmittedEmail,
} from "@/lib/core";
import { isManagerOf, personalBoardLevel, canRequestLeaveNow, needsLeaveGrant, VISIBLE_PERMISSIONS } from "@/lib/core";
import { hashPassword, verifyPassword, generateTempPassword } from "@/lib/password";
import { findUsableInvite, findUsableOnboardingInvite, hashInviteToken } from "@/lib/invites";
import { notifyIntakeSubmitted } from "@/lib/access/approvals";
import { encryptField, encryptKyc, decryptKyc } from "@/lib/secret-box";
import { kycSchema, kycFields } from "@/lib/kyc";
import { putKycFile, deleteKycFile, kycFileProblem, putAgreementFile, agreementScanProblem, type KycKind } from "@/lib/storage";
import { agreementBlocks, filledText, missingFields, joinValues, parseCustomFields, parseValues, parseAmount, COMPANY_LEGAL_NAME } from "@/lib/agreements";
import { headers } from "next/headers";
import { agreementPdf } from "@/lib/agreement-pdf";
import { getDocAccess } from "@/lib/docs";
import { spaceHref } from "@/lib/space-url";
import { lookupIfsc, type IfscResult } from "@/lib/ifsc";
import { googleAddressInUse } from "@/lib/access/connectors/googleAuth";
import { applyJoiningCredit, computeExitSettlement } from "@/lib/leave-engine";
import { ensureJobRole } from "@/lib/access/designation";
import { sendJoiningLinkEmail } from "@/lib/core";
import {
  fetchEscalationChannels,
  saveEscalationChannels,
  type EscalationSnapshot,
  type EscalationSaveResult,
  type EscalationChannelUpdate,
} from "@/lib/slack-relay";

// ==========================================
// 1. Time Off Actions
// ==========================================

export async function submitLeaveAction(input: {
  startDate: string;
  endDate: string;
  reason?: string;
}): Promise<SubmitResult> {
  const user = await requireUser();
  if (!(await canRequestLeaveNow(user.id))) {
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
  // Leave is decided by the requester's manager(s), or the Super Admin.
  const req = await prisma.leaveRequest.findUnique({ where: { id: requestId }, select: { userId: true } });
  if (!req) return { ok: false, message: "We couldn't find that leave request." };
  if (user.role !== "SUPER_ADMIN" && !(await isManagerOf(user.id, req.userId))) {
    return { ok: false, message: "Only their manager can decide this request." };
  }
  const res = await decideLeaveRequest({
    requestId,
    action,
    via: "In-app",
    deciderId: user.id,
    deciderEmail: user.email ?? undefined,
  });
  if (res.ok) {
    revalidatePath("/timeoff");
    revalidatePath("/timeoff/records");
  }
  return res;
}

const addLeaveSchema = z.object({
  userId: z.string().min(1, "Choose an employee."),
  startDate: z.string().trim().min(1, "Pick a first day."),
  endDate: z.string().trim().min(1, "Pick a last day."),
  paidDays: z.coerce.number().min(0, "Paid days can’t be negative.").max(366).refine((n) => Number.isInteger(n * 2), "Use whole or half days, like 1 or 1.5."),
  unpaidDays: z.coerce.number().min(0, "Unpaid days can’t be negative.").max(366).refine((n) => Number.isInteger(n * 2), "Use whole or half days, like 1 or 1.5."),
  reason: z.string().trim().max(500).optional(),
});
export type AddLeaveInput = z.infer<typeof addLeaveSchema>;

/**
 * What the policy would give for a stretch of dates, so the person recording it
 * doesn't have to work the split out by hand.
 *
 * Judged as of the first day off and against the balance at that point, which is
 * how a request raised at the time would have been treated.
 */
export async function suggestLeaveSplitAction(
  userId: string,
  startDate: string,
  endDate: string
): Promise<{ ok: false; message: string } | { ok: true; workingDays: number; paidDays: number; unpaidDays: number }> {
  const actor = await requireUser();
  if (!isAdminAccess(actor)) return { ok: false, message: "You can’t record leave." };

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) return { ok: false, message: "Employee not found." };

  const start = parseISODate(startDate);
  const end = parseISODate(endDate);
  if (!start || !end) return { ok: false, message: "Those dates aren’t valid." };
  if (end < start) return { ok: false, message: "The last day can’t be before the first." };

  const workingDays = countWorkingDays(start, end);
  if (workingDays === 0) return { ok: false, message: "That range is all weekend." };
  if (!user.joinDate) return { ok: false, message: "Set their join date before recording leave." };

  // Deliberately NOT getBalance: that counts every pending request against the
  // allowance, including ones starting AFTER these dates. A later request
  // shouldn't block an earlier absence - and it won't in the end, because
  // pending splits are re-allocated earliest-first the moment this record
  // exists. Counting it here only understates what's available today.
  const win = leaveWindow(user.joinDate, start);
  const rows = await prisma.leaveRequest.findMany({
    where: {
      userId: user.id,
      status: { in: ["APPROVED", "PENDING"] },
      startDate: { gte: win.start, lte: win.end },
    },
    select: { id: true, status: true, startDate: true, endDate: true, workingDays: true, paidDays: true },
  });

  const approvedUsed = round1(
    rows.filter((r) => r.status === "APPROVED").reduce((sum, r) => sum + r.paidDays, 0)
  );
  // Only pending leave that begins before these dates has the earlier claim.
  const earlierPending = splitPending(
    rows.filter((r) => r.status === "PENDING" && r.startDate < start),
    win.start,
    user.annualEntitlement,
    approvedUsed
  );
  const committed = round1(approvedUsed + earlierPending.reduce((sum, p) => sum + p.paid, 0));

  const paidDays = paidDaysFor(win.start, start, end, user.annualEntitlement, committed);
  return { ok: true, workingDays, paidDays, unpaidDays: round1(workingDays - paidDays) };
}

/**
 * Record leave on somebody's behalf, already approved.
 *
 * This is how leave taken before the portal existed gets entered, and how an
 * approver fixes an absence nobody filed. It deliberately sends no email: these
 * are usually historical, and a burst of "your leave was approved" notices about
 * last March would be noise.
 *
 * Enter a person's history OLDEST FIRST. The paid/unpaid split is judged against
 * the balance at the time, so recording May after August would charge May
 * against days August had already taken.
 */
export async function addLeaveRecordAction(input: AddLeaveInput): Promise<Result> {
  const actor = await requireUser();
  if (!isAdminAccess(actor)) return { ok: false, message: "You can’t record leave." };

  const parsed = addLeaveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;

  const user = await prisma.user.findUnique({ where: { id: d.userId } });
  if (!user) return { ok: false, message: "Employee not found." };
  if (user.status !== "ACTIVE") return { ok: false, message: "That account isn’t active." };

  const start = parseISODate(d.startDate);
  const end = parseISODate(d.endDate);
  if (!start || !end) return { ok: false, message: "Those dates aren’t valid." };
  if (end < start) return { ok: false, message: "The last day can’t be before the first." };
  if (user.joinDate && start < user.joinDate) {
    return { ok: false, message: `That's before ${user.name || user.email} joined (${fmtDate(user.joinDate)}).` };
  }

  const workingDays = countWorkingDays(start, end);
  if (workingDays === 0) {
    return { ok: false, message: "That range is all weekend - there are no working days in it." };
  }

  const paidDays = round1(d.paidDays);
  const unpaidDays = round1(d.unpaidDays);
  if (paidDays + unpaidDays === 0) {
    return { ok: false, message: "A record of no days isn’t a leave record." };
  }
  if (paidDays + unpaidDays > workingDays) {
    return {
      ok: false,
      message: `Paid and unpaid together can’t exceed the ${workingDays} working day(s) in that range.`,
    };
  }

  await prisma.leaveRequest.create({
    data: {
      userId: user.id,
      startDate: start,
      endDate: end,
      workingDays,
      paidDays,
      unpaidDays,
      reason: d.reason?.trim() || null,
      status: "APPROVED",
      decidedById: actor.id,
      decidedAt: new Date(),
      decidedVia: "In-app",
      // Unused for a record entered this way, but the column is unique and
      // required - the one-click email links rely on it.
      token: randomBytes(24).toString("base64url"),
    },
  });

  await audit({
    actorId: actor.id, actorEmail: actor.email, action: "leave.record_add", target: user.email,
    meta: { start: d.startDate, end: d.endDate, workingDays, paidDays, unpaidDays },
  });
  revalidatePath("/timeoff");
  revalidatePath("/timeoff/records");
  return { ok: true };
}

const leaveRecordSchema = z.object({
  startDate: z.string().trim().min(1, "Pick a first day."),
  endDate: z.string().trim().min(1, "Pick a last day."),
  paidDays: z.coerce.number().min(0, "Paid days can’t be negative.").max(366).refine((n) => Number.isInteger(n * 2), "Use whole or half days, like 1 or 1.5."),
  unpaidDays: z.coerce.number().min(0, "Unpaid days can’t be negative.").max(366).refine((n) => Number.isInteger(n * 2), "Use whole or half days, like 1 or 1.5."),
  reason: z.string().trim().max(500).optional(),
});
export type LeaveRecordInput = z.infer<typeof leaveRecordSchema>;

/**
 * Correct a leave record. Whoever decides leave can also fix what was recorded -
 * a wrong date or a split that should have been half-paid otherwise leaves them
 * deleting and re-entering someone else's request.
 *
 * Working days come from the dates rather than the form: it's arithmetic, not a
 * judgement, and letting it be typed invites records that don't add up. The
 * paid/unpaid split stays manual, since half days are a real thing.
 */
export async function updateLeaveRecordAction(id: string, input: LeaveRecordInput): Promise<Result> {
  const actor = await requireUser();
  if (!isAdminAccess(actor)) {
    return { ok: false, message: "You can’t edit leave records." };
  }
  const rec = await prisma.leaveRequest.findUnique({ where: { id }, include: { user: true } });
  if (!rec) return { ok: false, message: "Record not found." };

  const parsed = leaveRecordSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;

  const start = parseISODate(d.startDate);
  const end = parseISODate(d.endDate);
  if (!start || !end) return { ok: false, message: "Those dates aren’t valid." };
  if (end < start) return { ok: false, message: "The last day can’t be before the first." };

  const workingDays = countWorkingDays(start, end);
  if (workingDays === 0) {
    return { ok: false, message: "That range is all weekend - there are no working days in it." };
  }

  const paidDays = round1(d.paidDays);
  const unpaidDays = round1(d.unpaidDays);
  if (paidDays + unpaidDays === 0) {
    return { ok: false, message: "A record of no days isn’t a leave record. Delete it instead." };
  }
  if (paidDays + unpaidDays > workingDays) {
    return {
      ok: false,
      message: `Paid and unpaid together can’t exceed the ${workingDays} working day(s) in that range.`,
    };
  }

  await prisma.leaveRequest.update({
    where: { id },
    data: { startDate: start, endDate: end, workingDays, paidDays, unpaidDays, reason: d.reason?.trim() || null },
  });

  await audit({
    actorId: actor.id,
    actorEmail: actor.email,
    action: "leave.record_edit",
    target: id,
    meta: {
      employee: rec.user.email,
      from: { start: toISODate(rec.startDate), end: toISODate(rec.endDate), paid: rec.paidDays, unpaid: rec.unpaidDays },
      to: { start: d.startDate, end: d.endDate, paid: paidDays, unpaid: unpaidDays },
    },
  });
  revalidatePath("/timeoff");
  revalidatePath("/timeoff/records");
  return { ok: true };
}

/** Permanently delete a decided leave record (admin/approver only). */
export async function deleteLeaveRecordAction(id: string): Promise<Result> {
  const actor = await requireUser();
  if (!isAdminAccess(actor)) {
    return { ok: false, message: "You can’t delete leave records." };
  }
  const rec = await prisma.leaveRequest.findUnique({ where: { id }, include: { user: true } });
  if (!rec) return { ok: false, message: "Record not found." };

  await prisma.leaveRequest.delete({ where: { id } });
  await audit({
    actorId: actor.id,
    actorEmail: actor.email,
    action: "leave.record_delete",
    target: rec.id,
    meta: { employee: rec.user.email, status: rec.status, workingDays: rec.workingDays },
  });
  revalidatePath("/timeoff");
  revalidatePath("/timeoff/records");
  return { ok: true };
}

// ==========================================
// 2. Employee Actions
// ==========================================

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A personal email has to be outside the company domain. */
const notWorkEmail = (v: string) => !/@aydus\.co$/i.test(v.trim());
const WORK_EMAIL_MSG = "Personal email can't be an aydus.co address. Use their own email, like Gmail.";

const employeeSchema = z.object({
  name: z.string().trim().min(1, "Name is required."),
  email: z.string().trim().email("A valid email is required."),
  joinDate: z.string().trim().regex(ISO_DATE, "Join date is required."),
  // Required when adding someone; optional on edit so people added before DOB
  // existed can still be saved without it.
  dateOfBirth: z.string().trim().optional(),
  annualEntitlement: z.coerce.number().int().min(0).max(365),
  roleId: z.string().min(1, "Pick a role."),
  // Not asked when adding a person - everyone starts Active, and status is
  // changed later from Edit.
  status: z.enum(["ACTIVE", "EXITED"]).default("ACTIVE"),
  exitDate: z.string().optional(), // "YYYY-MM-DD" - only meaningful when status is EXITED
  // New people are always employees. Kept so editing an existing external
  // login doesn't silently convert it.
  userType: z.enum(["EMPLOYEE", "EXTERNAL"]).default("EMPLOYEE"),

  employmentType: z.enum(["", "FULL_TIME", "INTERNSHIP", "FREELANCE"]).optional(),
  personalEmail: z.union([z.string().trim().email("Enter a valid personal email.").refine(notWorkEmail, WORK_EMAIL_MSG), z.literal("")]).optional(),
  // OFFICE | REMOTE — admin-set, governs the new Attendance tab's online
  // clock-in gate (see src/lib/attendance-leave.ts). Defaulted so the Add
  // form, which doesn't show this picker, still saves a valid value.
  workMode: z.enum(["OFFICE", "REMOTE"]).default("OFFICE"),
  // "" | "FEMALE" | "MALE" — admin-set, same as workMode. The only thing it
  // gates is Menstrual Leave eligibility (src/lib/leave-engine.ts). "" means
  // not recorded.
  gender: z.enum(["", "FEMALE", "MALE"]).default(""),
  // Job title, e.g. "Creator Manager". Editing it here is optional: left out,
  // the stored one stays. Blank clears it.
  designation: z.string().max(200).transform((v) => v.trim().replace(/\s+/g, " ")).pipe(z.string().max(60, "Keep the role under 60 characters.")).optional(),
}).superRefine((d, ctx) => {
  if (d.userType === "EMPLOYEE" && !d.employmentType) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["employmentType"], message: "Choose an employment type." });
  }
  if (d.dateOfBirth && !validDob(d.dateOfBirth)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["dateOfBirth"], message: "Enter a valid date of birth." });
  }
});

/** Blank optional input means "not recorded", which is null in the database. */
const orNull = (s: string | undefined | null) => (s ?? "").trim() || null;

/** A real calendar date, in the past, for someone of working age. */
function validDob(iso: string): boolean {
  const d = parseISODate(iso);
  if (!d || toISODate(d) !== iso) return false; // rejects 31 Feb and friends
  const years = (Date.now() - d.getTime()) / (365.25 * 24 * 3600 * 1000);
  return years >= 14 && years <= 100;
}

/**
 * The staff-only part of a person's record. Bank details and PAN are
 * deliberately absent: they're no longer shown or edited anywhere in the
 * portal, and leaving them out of every write is what keeps the values already
 * stored intact.
 */
function hrFields(d: EmployeeInput) {
  const keep = (v: string | undefined) => (d.userType === "EMPLOYEE" ? orNull(v) : null);
  return {
    employmentType: keep(d.employmentType),
    personalEmail: keep(d.personalEmail)?.toLowerCase() ?? null,
  };
}

export type EmployeeInput = z.infer<typeof employeeSchema>;
type Result = { ok: boolean; message?: string };

export async function createEmployee(input: EmployeeInput): Promise<Result> {
  const actor = await requireUser();
  if (!can(actor, "users.manage")) return { ok: false, message: "You can't manage employees." };

  // Everyone added here is an employee starting Active; the form no longer
  // offers either choice, and the action doesn't take the payload's word for it.
  const parsed = employeeSchema.safeParse({ ...input, userType: "EMPLOYEE", status: "ACTIVE", exitDate: "" });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  const email = d.email.toLowerCase();
  if (!/@aydus\.co$/.test(email)) return { ok: false, message: "Work email must be an @aydus.co address." };
  if (!/^[A-Za-z][A-Za-z .'-]*$/.test(d.name.trim())) return { ok: false, message: "Names can only have letters, spaces, dots and hyphens." };

  if (await prisma.user.findUnique({ where: { email } })) {
    return { ok: false, message: "A user with that email already exists." };
  }

  // Validate the role server-side. The dropdown omits Super Admin, but a form
  // post can name any role id, and hiding an option is not the same as
  // refusing it.
  const role = await prisma.role.findUnique({ where: { id: d.roleId } });
  if (!role) return { ok: false, message: "Pick a valid role." };
  if (role.name === "SUPER_ADMIN") {
    return { ok: false, message: "The Super Admin role can’t be assigned." };
  }

  const jd = parseISODate(d.joinDate);
  if (!jd) return { ok: false, message: "Join date is required." };

  // A unique random temporary password per account (never a shared company-wide
  // default). The person is forced to replace it on first sign-in.
  const tempPassword = generateTempPassword();

  const exitDate = d.status === "EXITED" && d.exitDate ? parseISODate(d.exitDate) : null;

  const created = await prisma.user.create({
    data: {
      name: d.name,
      email,
      userType: d.userType,
      joinDate: jd,
      dateOfBirth: d.dateOfBirth ? parseISODate(d.dateOfBirth) : null,
      exitDate,
      annualEntitlement: d.annualEntitlement,
      roleId: d.roleId,
      status: d.status,
      workMode: d.workMode,
      gender: d.gender || null,
      designation: d.designation || null,
      ...hrFields(d),
      passwordHash: hashPassword(tempPassword),
      mustChangePassword: true,
    },
  });
  // One-time Year-1-Q1 Earned/Sick Leave credit, on the join date itself
  // (full-time only — see src/lib/leave-engine.ts). Never blocks account
  // creation if it fails.
  await applyJoiningCredit(created.id).catch((e) => console.error("applyJoiningCredit failed:", e));

  // Employees start with the default permissions; anything more is switched
  // on per person afterwards. External logins start with NONE.
  if (d.userType === "EMPLOYEE") {
    const defaultPerms = await prisma.permission.findMany({
      where: { key: { in: EMPLOYEE_DEFAULT_PERMISSIONS as unknown as string[] } },
      select: { id: true },
    });
    if (defaultPerms.length > 0) {
      await prisma.userPermission.createMany({
        data: defaultPerms.map((p) => ({ userId: created.id, permissionId: p.id })),
        skipDuplicates: true,
      });
    }
  }

  if (d.designation) await ensureJobRole(d.designation);
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "user.create", target: email, meta: { userType: d.userType } });
  revalidatePath("/admin/employees");
  const label = d.userType === "EXTERNAL" ? "External login" : "Employee";
  return { ok: true, message: `${label} added. Temporary password: ${tempPassword}` };
}

export async function resetEmployeePasswordAction(
  userId: string,
  newPassword?: string
): Promise<Result> {
  const actor = await requireUser();
  // Anyone who manages employees can reset their passwords. The Super Admin
  // account itself is off-limits to everyone but the Super Admin, so this can't
  // be used to take over the portal's own admin login. Checked here, not only
  // in the UI - hiding the button doesn't stop the call.
  const isSuper = actor.role === "SUPER_ADMIN";
  if (!isSuper && !can(actor, "users.manage")) {
    return { ok: false, message: "You don't have permission to reset passwords." };
  }

  const target = await prisma.user.findUnique({ where: { id: userId }, include: { role: { select: { name: true } } } });
  if (!target) return { ok: false, message: "Employee not found." };
  if (target.role.name === "SUPER_ADMIN" && !isSuper) {
    return { ok: false, message: "Only the admin can reset the admin account's password." };
  }
  const blockedReset = await guardTargetAccount(actor, userId);
  if (blockedReset) return { ok: false, message: blockedReset };

  const passToSet = newPassword?.trim() || generateTempPassword();
  if (passToSet.length < 6) return { ok: false, message: "Password must be at least 6 characters." };

  await prisma.user.update({
    where: { id: userId },
    // A temporary password beside their own: their current password keeps
    // working, and signing in with this one asks them to set a new one.
    // Someone who has never set their own (still on a temporary one) just gets the new one.
    data: target.mustChangePassword
      ? { passwordHash: hashPassword(passToSet), tempPasswordHash: null }
      : { tempPasswordHash: hashPassword(passToSet) },
  });

  await audit({ actorId: actor.id, actorEmail: actor.email, action: "user.reset_password", target: target.email });
  revalidatePath("/admin/employees");
  return { ok: true, message: `Temporary password: ${passToSet}` };
}

/**
 * SECURITY: the previous public `resetForgotPasswordAction` was removed.
 * It reset ANY account's password with no verification (no token, no email
 * confirmation, no current password), which allowed full account takeover of
 * any user - including Super Admin - from the public login page.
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

  // Right after signing in with a temporary password there's nothing to
  // re-check: asking for it again only invited the browser to fill in an old
  // saved one. Otherwise the current password is checked the way sign-in
  // checks it (trimmed).
  if (!dbUser.mustChangePassword && !verifyPassword((currentPassword ?? "").trim(), dbUser.passwordHash)) {
    return { ok: false, message: "Your current password is incorrect." };
  }
  if (verifyPassword(trimmed, dbUser.passwordHash)) {
    return { ok: false, message: "Please choose a password different from your current one." };
  }

  await prisma.user.update({
    where: { id: dbUser.id },
    data: { passwordHash: hashPassword(trimmed), mustChangePassword: false, tempPasswordHash: null },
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

  // One reset email every two minutes per account, so nobody can flood an
  // inbox from the login page. The generic reply still says it was sent.
  const recent = await prisma.passwordResetToken.count({ where: { userId: user.id, createdAt: { gte: new Date(Date.now() - 2 * 60 * 1000) } } });
  if (recent > 0) return generic;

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
      data: { passwordHash: hashPassword(pw), mustChangePassword: false, tempPasswordHash: null },
    }),
    prisma.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
  ]);
  await audit({ actorId: record.userId, actorEmail: record.user.email, action: "user.reset_password_via_token", target: record.user.email });

  return { ok: true, message: "Password updated. You can now sign in." };
}

/**
 * Who may edit, reset or delete whom. Both older switches ("users.manage" and
 * "permissions.manage") resolve through Administration (admin.access) now, but
 * the rule stays: only the Super Admin touches the Super Admin, and only
 * someone with Administration touches an account that has it.
 * Otherwise an employee manager could change an admin's email, reset their
 * password and sign in as them. Returns why not, or null when allowed.
 */
async function guardTargetAccount(actor: { id: string; role: string; permissions: string[] }, targetId: string): Promise<string | null> {
  if (actor.role === "SUPER_ADMIN") return null;
  const t = await prisma.user.findUnique({
    where: { id: targetId },
    select: {
      role: { select: { name: true, permissions: { select: { permission: { select: { key: true } } } } } },
      userPermissions: { select: { permission: { select: { key: true } } } },
    },
  });
  if (!t) return null;
  if (t.role.name === "SUPER_ADMIN") return "Only the Super Admin can change the Super Admin account.";
  const keys = [...t.role.permissions, ...t.userPermissions].map((x) => x.permission.key);
  // "Administration" (admin.access) replaced Toggle permissions; the older key no longer counts.
  if (keys.includes("admin.access") && !isAdminAccess(actor)) {
    return "Only someone with Administration can change this admin's account.";
  }
  return null;
}

export async function updateEmployee(id: string, input: EmployeeInput): Promise<Result> {
  const actor = await requireUser();
  if (!can(actor, "users.manage")) return { ok: false, message: "You can't manage employees." };

  const parsed = employeeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;

  const current = await prisma.user.findUnique({ where: { id } });
  if (!current) return { ok: false, message: "Employee not found." };
  const blockedTarget = await guardTargetAccount(actor, id);
  if (blockedTarget) return { ok: false, message: blockedTarget };
  // Switching someone between employee and external login changes what they
  // can reach, so it sits with the permission managers, like their grants do.
  if (d.userType !== current.userType && actor.role !== "SUPER_ADMIN" && !can(actor, "permissions.manage")) {
    return { ok: false, message: "Only someone who can toggle permissions can change the login type." };
  }

  // Setting someone's role is part of managing them, already required above.
  const roleChanged = d.roleId !== current.roleId;
  if (roleChanged) {
    // Same reasoning as createEmployee: the dropdown hides Super Admin, but the
    // action has to refuse it rather than trust the form.
    const nextRole = await prisma.role.findUnique({ where: { id: d.roleId } });
    if (!nextRole) return { ok: false, message: "Pick a valid role." };
    if (nextRole.name === "SUPER_ADMIN") {
      return { ok: false, message: "The Super Admin role can’t be assigned." };
    }
    const nextRoleGrants = await prisma.rolePermission.count({ where: { roleId: nextRole.id, permission: { key: { in: ["admin.access", "permissions.manage"] } } } });
    if (nextRoleGrants > 0 && actor.role !== "SUPER_ADMIN" && !can(actor, "permissions.manage")) {
      return { ok: false, message: "Only someone who can toggle permissions can give that role." };
    }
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
  if (!jd) return { ok: false, message: "Join date is required." };

  // Record an exit date only while Exited; clear it if they're set back to Active.
  const exitDate = d.status === "EXITED" && d.exitDate ? parseISODate(d.exitDate) : null;

  // Earned Leave is credited a full quarter in advance, so leaving mid-quarter
  // owes either a payout or a clawback — compute it (from the balance as it
  // stands right now) before this save changes anything else. Per the policy,
  // exiting also forfeits Sick and Menstrual Leave outright.
  const justExited = current.status === "ACTIVE" && d.status === "EXITED";
  const settlement = justExited ? await computeExitSettlement(id) : null;

  await prisma.user.update({
    where: { id },
    data: {
      name: d.name,
      email,
      userType: d.userType,
      joinDate: jd,
      // Blank on edit leaves an unrecorded DOB unrecorded rather than failing.
      dateOfBirth: d.dateOfBirth ? parseISODate(d.dateOfBirth) : current.dateOfBirth,
      exitDate,
      annualEntitlement: d.annualEntitlement,
      roleId: d.roleId,
      // A joining request stays one until Onboard on the Requests tab (that also sets up leave).
      status: current.status === "REQUESTED" ? "REQUESTED" : d.status,
      workMode: d.workMode,
      gender: d.gender || null,
      ...(d.designation !== undefined ? { designation: d.designation || null } : {}),
      ...(justExited ? { slBalance: 0, mlBalance: 0 } : {}),
      ...hrFields(d),
    },
  });
  if (d.designation) await ensureJobRole(d.designation);
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "user.update", target: email,
    meta: { roleChanged, status: d.status } });
  if (settlement) {
    await audit({
      actorId: actor.id, actorEmail: actor.email, action: "leave.exit_settlement", target: email,
      meta: settlement, // { settlementDays, unearned, elBalance } — positive = pay out, negative = recover
    });
  }
  revalidatePath("/admin/employees");
  return { ok: true };
}

/** "Delete employee": a soft delete. The account and all its history stay in the database. */
/**
 * Offboard someone (replaces Delete): they're marked Exited, so they can't
 * sign in, and stay in the Employees list under Offboarded with every record
 * kept and their page still open. If they still hold tools and the admin may
 * manage access, the tool offboarding starts too (Google is suspended, not
 * deleted, so the company keeps the account and its data).
 */
export async function offboardEmployeeAction(id: string): Promise<Result> {
  const actor = await requireUser();
  if (!can(actor, "users.manage")) return { ok: false, message: "You can’t manage employees." };
  if (id === actor.id) return { ok: false, message: "You can’t offboard yourself." };
  const target = await prisma.user.findUnique({ where: { id }, include: { role: true } });
  if (!target || target.deletedAt) return { ok: false, message: "Employee not found." };
  if (target.role.name === "SUPER_ADMIN") return { ok: false, message: "The Super Admin account can’t be offboarded." };
  const blocked = await guardTargetAccount(actor, id);
  if (blocked) return { ok: false, message: blocked };

  const { canManageAccess } = await import("@/lib/access/guard");
  const { LIVE_GRANT_STATUSES } = await import("@/lib/access/plan");
  const live = await prisma.accessGrant.count({ where: { userId: id, status: { in: LIVE_GRANT_STATUSES } } });
  let tools = "";
  if (live > 0 && canManageAccess(actor)) {
    const { startRun } = await import("@/lib/access/engine");
    const res = await startRun({ userId: id, kind: "OFFBOARD", dryRun: false, endDate: null, actor });
    tools = res.ok ? ` Removing their ${live} tool${live === 1 ? "" : "s"}: progress shows under Access.` : ` Their tools weren’t removed: ${res.message}`;
  }
  // startRun marks them Exited; this covers no tools, or no access rights.
  const now = new Date();
  const fresh = await prisma.user.findUnique({ where: { id }, select: { status: true, exitDate: true } });
  if (fresh?.status !== "EXITED") {
    await prisma.user.update({ where: { id }, data: { status: "EXITED", exitDate: fresh?.exitDate ?? now } });
  }
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "user.offboard", target: target.email, meta: { liveTools: live } });
  revalidatePath("/admin/employees");
  revalidatePath(`/admin/employees/${id}`);
  return { ok: true, message: `${target.name?.trim() || target.email} is offboarded and can’t sign in. Their records stay under Employees › Offboarded.${tools}` };
}

export async function deleteEmployeeAction(id: string): Promise<Result> {
  const actor = await requireUser();
  if (!can(actor, "users.manage")) return { ok: false, message: "You can’t manage employees." };
  if (id === actor.id) return { ok: false, message: "You can’t delete your own account." };

  const target = await prisma.user.findUnique({ where: { id }, include: { role: true } });
  if (!target) return { ok: false, message: "Employee not found." };
  if (target.role.name === "SUPER_ADMIN") {
    return { ok: false, message: "The Super Admin account can’t be deleted." };
  }
  const blockedDelete = await guardTargetAccount(actor, id);
  if (blockedDelete) return { ok: false, message: blockedDelete };

  if (target.deletedAt) return { ok: true };

  // Soft delete: nothing is removed. They're marked deleted (and Exited, so
  // they can't sign in), hidden from the Employees list, and every record
  // they're part of - leave, attendance, tasks, decisions - stays as it was.
  const now = new Date();
  await prisma.user.update({
    where: { id },
    data: {
      deletedAt: now,
      deletedById: actor.id,
      status: "EXITED",
      exitDate: target.exitDate ?? (target.status === "ACTIVE" ? now : null),
    },
  });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "user.delete", target: target.email, meta: { soft: true } });
  revalidatePath("/admin/employees");
  return { ok: true };
}

// ==========================================
// 2b. Invite links
// ==========================================

const INVITE_DAYS = 7;

const inviteSchema = z.object({
  email: z.string().trim().email("Enter the person's work email."),
  employmentType: z.enum(["FULL_TIME", "INTERNSHIP", "FREELANCE"], { message: "Choose an employment type." }),
  // Where to email the link. Blank means "just give me the link to copy".
  sendTo: z.union([z.string().trim().email("Enter a valid email to send the invite to."), z.literal("")]).optional(),
});

export type InviteInput = z.infer<typeof inviteSchema>;
export type InviteResult = { ok: boolean; message?: string; url?: string; emailed?: boolean };

/**
 * Admin creates a one-time invite for a specific work email. Returns the link
 * so it can be copied; also emails it when `sendTo` is given. Any earlier
 * unused invite for the same email is revoked, so only the newest link works.
 */
export async function createInviteAction(input: InviteInput): Promise<InviteResult> {
  const actor = await requireUser();
  if (!can(actor, "users.manage")) return { ok: false, message: "You can't manage employees." };

  const parsed = inviteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  const email = d.email.toLowerCase();

  if (await prisma.user.findUnique({ where: { email } })) {
    return { ok: false, message: "Someone with that work email already has an account." };
  }

  await prisma.employeeInvite.updateMany({
    where: { email, usedAt: null, revokedAt: null },
    data: { revokedAt: new Date() },
  });

  const rawToken = randomBytes(32).toString("base64url");
  const sendTo = (d.sendTo || "").toLowerCase() || null;
  await prisma.employeeInvite.create({
    data: {
      tokenHash: hashInviteToken(rawToken),
      email,
      employmentType: d.employmentType,
      sentTo: sendTo,
      // No Admin preset any more: everyone starts with the default permissions.
      access: "EMPLOYEE",
      createdById: actor.id,
      createdByEmail: actor.email,
      expiresAt: new Date(Date.now() + INVITE_DAYS * 24 * 3600 * 1000),
    },
  });

  const base = process.env.AUTH_URL || "http://localhost:3000";
  const url = `${base}/invite?token=${encodeURIComponent(rawToken)}`;
  if (sendTo) await sendInviteEmail(sendTo, url, actor.name || actor.email || "Aydus", INVITE_DAYS);

  await audit({ actorId: actor.id, actorEmail: actor.email, action: "user.invite", target: email, meta: { sentTo: sendTo } });
  revalidatePath("/admin/employees");
  return {
    ok: true,
    url,
    emailed: !!sendTo,
    message: sendTo ? `Invite emailed to ${sendTo}.` : "Invite link created.",
  };
}

export async function revokeInviteAction(id: string): Promise<Result> {
  const actor = await requireUser();
  if (!can(actor, "users.manage")) return { ok: false, message: "You can't manage employees." };
  const res = await prisma.employeeInvite.updateMany({
    where: { id, usedAt: null, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (res.count === 0) return { ok: false, message: "That invite was already used or revoked." };
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "user.invite_revoke", target: id });
  revalidatePath("/admin/employees");
  return { ok: true };
}

const acceptSchema = z.object({
  name: z.string().trim().min(1, "Enter your full name.").max(120),
  personalEmail: z.string().trim().email("Enter a valid personal email.").refine(notWorkEmail, WORK_EMAIL_MSG),
  dateOfBirth: z.string().trim().regex(ISO_DATE, "Enter your date of birth."),
  gender: z.enum(["FEMALE", "MALE"], { message: "Choose your gender." }),
  joinDate: z.string().trim().regex(ISO_DATE, "Enter your joining date."),
  password: z.string().min(8, "Password must be at least 8 characters.").max(200),
});

export type AcceptInviteInput = z.infer<typeof acceptSchema>;

/**
 * Public: the invited person submits their details and chooses a password.
 * Creates an active employee they can sign in as straight away.
 */
export async function acceptInviteAction(rawToken: string, input: AcceptInviteInput): Promise<Result> {
  const parsed = acceptSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  if (!validDob(d.dateOfBirth)) return { ok: false, message: "Enter a valid date of birth." };
  const joinDate = parseISODate(d.joinDate);
  if (!joinDate) return { ok: false, message: "Enter your joining date." };

  const invite = await findUsableInvite(rawToken);
  if (!invite) return { ok: false, message: "This invite link is invalid, expired or already used. Ask for a new one." };

  const role = await prisma.role.findUnique({ where: { name: "EMPLOYEE" } });
  if (!role) return { ok: false, message: "The portal isn't set up to add employees yet. Contact the admin." };

  const defaultPerms = await prisma.permission.findMany({
    // Everyone starts with the defaults (older invites made "as Admin" too:
    // the Admin preset is gone, extra switches are turned on per person).
    where: { key: { in: EMPLOYEE_DEFAULT_PERMISSIONS as unknown as string[] } },
    select: { id: true },
  });

  try {
    await prisma.$transaction(async (tx) => {
      // Claim the invite first. If two submissions race, only one sees count 1.
      const claim = await tx.employeeInvite.updateMany({
        where: { id: invite.id, usedAt: null, revokedAt: null },
        data: { usedAt: new Date() },
      });
      if (claim.count !== 1) throw new Error("INVITE_USED");

      const user = await tx.user.create({
        data: {
          name: d.name,
          email: invite.email,
          userType: "EMPLOYEE",
          status: "ACTIVE",
          joinDate,
          dateOfBirth: parseISODate(d.dateOfBirth),
          annualEntitlement: 18,
          roleId: role.id,
          employmentType: invite.employmentType,
          gender: d.gender,
          personalEmail: d.personalEmail.toLowerCase(),
          passwordHash: hashPassword(d.password),
          mustChangePassword: false,
        },
      });
      if (defaultPerms.length > 0) {
        await tx.userPermission.createMany({
          data: defaultPerms.map((p) => ({ userId: user.id, permissionId: p.id })),
          skipDuplicates: true,
        });
      }
    });
  } catch (e) {
    if (e instanceof Error && e.message === "INVITE_USED") {
      return { ok: false, message: "This invite link has already been used." };
    }
    console.error("[invite] accept failed:", e);
    return { ok: false, message: "Couldn't create your account. Try again, or ask for a new link." };
  }

  await audit({ actorId: null, actorEmail: invite.email, action: "user.invite_accept", target: invite.email,
    meta: { invitedBy: invite.createdByEmail } });
  revalidatePath("/admin/employees");
  return { ok: true, message: "Your account is ready. Sign in with your work email and the password you just chose." };
}

// ==========================================
// 2c. New-hire intake links (OnboardingInvite)
// ==========================================
// A lighter sibling of the invite links above: HR doesn't know the person's
// work email yet (there isn't one - no Google account exists), so the link
// only carries the employment type. The candidate submits their name,
// personal email, date of birth and joining date; the work email is
// generated from their name on submit, and no password is set here - the
// account stays without portal login until Access provisioning creates their
// Google Workspace account and emails them its credentials.

const ONBOARD_INVITE_DAYS = 14;

const onboardingInviteSchema = z.object({
  employmentType: z.enum(["FULL_TIME", "INTERNSHIP", "FREELANCE"], { message: "Choose an employment type." }),
  // Only a label for Pending invites; the person types their own name on the form.
  name: z.string().trim().min(1, "Enter the person's name.").max(120, "That name is too long."),
  designation: z.string().trim().min(1, "Choose a role.").max(80, "Keep the role under 80 characters."),
  // The agreement format they sign; "" for none.
  agreementTemplateId: z.string().max(40),
  // Whose saved signature goes on the Aydus side (a user id); the sender's own if left out.
  signerUserId: z.string().max(40).optional(),
  // The agreement template's custom fields (stipend, notice period...), when it has any.
  agreementValues: z.record(z.string(), z.string().max(500)).optional(),
  // Sent from Administration › Joining: the Ashby offer it's for. The link is
  // then emailed to the personal email Ashby gave, and the card moves on.
  ashbyHireId: z.string().max(40).optional(),
});

export type OnboardingInviteInput = z.infer<typeof onboardingInviteSchema>;
export type OnboardingInviteResult = { ok: boolean; message?: string; url?: string };

export async function createOnboardingInviteAction(input: OnboardingInviteInput): Promise<OnboardingInviteResult> {
  const actor = await requireUser();
  if (!can(actor, "users.manage")) return { ok: false, message: "You can't manage employees." };

  const parsed = onboardingInviteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid input." };

  // Every custom field the chosen agreement asks for must be filled here, or
  // the new joiner would hit a blank they can't fill themselves.
  const template = parsed.data.agreementTemplateId
    ? await prisma.agreementTemplate.findFirst({ where: { id: parsed.data.agreementTemplateId, archived: false }, select: { customFields: true } })
    : null;
  if (parsed.data.agreementTemplateId && !template) return { ok: false, message: "That agreement format was just deleted. Choose another." };
  // Aydus signs when the link is sent: a copy of the chosen saved signature,
  // stamped with now, goes on the link.
  let companySignature: string | null = null;
  if (template) {
    const signerId = parsed.data.signerUserId || actor.id;
    const sig = await prisma.agreementSignature.findUnique({ where: { userId: signerId } });
    if (parsed.data.signerUserId && !sig) return { ok: false, message: "That person has no saved signature any more. Choose another." };
    if (sig) {
      const who = await prisma.user.findUnique({ where: { id: signerId }, select: { email: true } });
      companySignature = JSON.stringify({ name: sig.name, title: sig.title, email: who?.email ?? "", method: sig.method, image: sig.image, signedAt: new Date().toISOString() });
    }
  }
  const agreementValues: Record<string, string> = {};
  for (const f of template ? parseCustomFields(template.customFields) : []) {
    const v = (parsed.data.agreementValues?.[f.key] ?? "").trim();
    if (!v) return { ok: false, message: `Fill in "${f.label}": it goes into their agreement.` };
    if (f.kind === "amount" && parseAmount(v) === null) return { ok: false, message: `"${f.label}" must be an amount in rupees, like 600000.` };
    agreementValues[f.key] = v;
  }

  const hire = parsed.data.ashbyHireId
    ? await prisma.ashbyHire.findUnique({ where: { id: parsed.data.ashbyHireId } })
    : null;
  if (parsed.data.ashbyHireId) {
    if (!hire) return { ok: false, message: "That joiner wasn't found. Reload the page." };
    if (hire.status === "CANCELLED") return { ok: false, message: "Their offer was declined or withdrawn in Ashby." };
    if (!hire.email) return { ok: false, message: "Ashby didn't send their email, so the link can't be emailed. Use Add a person under Employees instead." };
  }

  const rawToken = randomBytes(32).toString("base64url");
  const madeInvite = await prisma.onboardingInvite.create({
    data: {
      tokenHash: hashInviteToken(rawToken),
      employmentType: parsed.data.employmentType,
      inviteName: parsed.data.name,
      designation: parsed.data.designation,
      agreementTemplateId: parsed.data.agreementTemplateId,
      companySignature,
      agreementValues: JSON.stringify(agreementValues),
      // (the role is added under Apps and roles below, so it can be given apps right away)
      createdById: actor.id,
      createdByEmail: actor.email,
      expiresAt: new Date(Date.now() + ONBOARD_INVITE_DAYS * 24 * 3600 * 1000),
    },
  });
  await ensureJobRole(parsed.data.designation);

  const base = process.env.AUTH_URL || "http://localhost:3000";
  const url = `${base}/join?token=${encodeURIComponent(rawToken)}`;
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "user.onboarding_invite", target: url });
  revalidatePath("/admin/employees");
  if (hire?.email) {
    // A link sent again replaces the earlier one.
    if (hire.inviteId) await prisma.onboardingInvite.updateMany({ where: { id: hire.inviteId, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
    await prisma.ashbyHire.update({ where: { id: hire.id }, data: { inviteId: madeInvite.id, status: "LINK_SENT", linkSentAt: new Date(), note: null } });
    let mailed = true;
    try { await sendJoiningLinkEmail(hire.email, hire.name, url, ONBOARD_INVITE_DAYS, hire.startDate); } catch (err) { mailed = false; console.error("[joining] link email failed:", err); }
    await audit({ actorId: actor.id, actorEmail: actor.email, action: "ashby.link_sent", target: hire.name, meta: { to: hire.email, mailed } });
    revalidatePath("/admin/joining");
    return { ok: true, url, message: mailed ? `Sent to ${hire.email}.` : `The link was made, but the email didn't go out. Copy the link and send it to ${hire.email} yourself.` };
  }
  return { ok: true, url, message: "Intake link created." };
}

export async function revokeOnboardingInviteAction(id: string): Promise<Result> {
  const actor = await requireUser();
  if (!can(actor, "users.manage")) return { ok: false, message: "You can't manage employees." };
  const res = await prisma.onboardingInvite.updateMany({
    where: { id, usedAt: null, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (res.count === 0) return { ok: false, message: "That link was already used or revoked." };
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "user.onboarding_invite_revoke", target: id });
  revalidatePath("/admin/employees");
  return { ok: true };
}

function slugifyNamePart(s: string): string {
  return s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** "Anuj Gambhir" -> "anuj.gambhir"; a single name falls back to just that word. */
function workEmailBase(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean).map(slugifyNamePart).filter(Boolean);
  if (parts.length === 0) return "user";
  if (parts.length === 1) return parts[0];
  return `${parts[0]}.${parts[parts.length - 1]}`;
}

/** Picks the first unused `base[@domain]`, trying base2, base3, ... on a clash. */
const workEmailCandidate = (base: string, n: number) => `${n === 1 ? base : `${base}${n}`}@${process.env.ALLOWED_EMAIL_DOMAIN || "aydus.co"}`;

/**
 * Addresses already held in Google Workspace by someone outside the portal (an
 * alias, a shared inbox like talent@, a suspended ex-employee). Checked before
 * the database transaction, which must stay short.
 */
async function googleTakenWorkEmails(fullName: string): Promise<Set<string>> {
  const taken = new Set<string>();
  const base = workEmailBase(fullName);
  for (let n = 1; n <= 10; n++) {
    const email = workEmailCandidate(base, n);
    const inUse = await googleAddressInUse(email);
    if (inUse !== true) break; // free, or can't tell: stop asking
    taken.add(email);
  }
  return taken;
}

async function generateUniqueWorkEmail(tx: Prisma.TransactionClient, fullName: string, googleTaken: Set<string> = new Set()): Promise<string> {
  const base = workEmailBase(fullName);
  for (let n = 1; n <= 50; n++) {
    const email = workEmailCandidate(base, n);
    if (googleTaken.has(email)) continue;
    if (await tx.user.findUnique({ where: { email }, select: { id: true } })) continue;
    return email;
  }
  throw new Error("Couldn't generate a unique work email for that name.");
}

const onboardingIntakeSchema = z.object({
  name: z.string().trim().min(2, "Enter your full name.").max(120)
    .regex(/^[A-Za-z][A-Za-z .'-]*$/, "Names can only have letters, spaces, dots and hyphens."),
  personalEmail: z.string().trim().email("Enter a valid personal email.").refine(notWorkEmail, WORK_EMAIL_MSG),
  dateOfBirth: z.string().trim().regex(ISO_DATE, "Enter your date of birth."),
  gender: z.enum(["FEMALE", "MALE"], { message: "Choose your gender." }),
  joinDate: z.string().trim().regex(ISO_DATE, "Enter your joining date."),
  permanentAddress: z.string().trim().min(10, "Enter your full permanent address.").max(400, "Keep the address under 400 characters."),
});

export type OnboardingIntakeInput = z.infer<typeof onboardingIntakeSchema>;

const KYC_FILES: KycKind[] = ["aadhaar", "pan", "photo"];
const formText = (f: FormData, k: string) => { const v = f.get(k); return typeof v === "string" ? v : ""; };
const formFile = (f: FormData, k: string) => { const v = f.get(k); return v instanceof File ? v : null; };

type SigningResult =
  | { ok: false; message: string }
  | { ok: true; method: "DRAWN" | "TYPED" | "UPLOADED"; text: string; bytes: Uint8Array; contentType: string; originalName: string; ip: string | null; userAgent: string | null; certificate: [string, string][]; fingerprint: string };

/** Who and when, for the signing certificate. */
type SigningContext = {
  formatLabel: string;
  company: CompanySignature | null;
  sentAt: Date; sentTo: string; openedAt: Date | null; viewedAt: Date | null;
};

/**
 * The joining agreement step: checks what they signed against the current
 * template (filled with what they typed), and turns an on-screen signature
 * into the signed PDF. An uploaded scan is kept as they sent it.
 */
async function readAgreementSigning(
  form: FormData,
  template: { version: number; title: string; body: string; signatoryName: string; signatoryTitle: string; customFields: string },
  p: { name: string; personalEmail: string; dateOfBirth: string; joinDate: string; pan: string; designation: string | null; employmentType: string; custom: Record<string, string>; aadhaar: string; permanentAddress: string; workEmail: string },
  ctx: SigningContext,
): Promise<SigningResult> {
  if (formText(form, "agreementVersion") !== String(template.version)) {
    return { ok: false, message: "The agreement was updated while you were filling this in. Reload the page to read the new version (your details need filling in again)." };
  }
  const values = joinValuesFor(template, p);
  const blocks = agreementBlocks(template.title, template.body, values);
  const missing = missingFields(blocks);
  if (missing.length) return { ok: false, message: "Your agreement is missing some details. Ask whoever sent you this link for a new one." };

  const h = await headers();
  const ip = (h.get("x-forwarded-for") || "").split(",")[0].trim() || null;
  const userAgent = h.get("user-agent")?.slice(0, 400) ?? null;
  const method = formText(form, "agreementMethod");
  const text = filledText(blocks);
  const fingerprint = createHash("sha256").update(text, "utf8").digest("hex");
  const signedAt = new Date();
  const companyName = ctx.company?.name || template.signatoryName;
  const certificate = (how: string): [string, string][] => [
    ["Agreement", ctx.formatLabel],
    ["Signed for Aydus by", ctx.company ? `${ctx.company.name}${ctx.company.email ? ` (${ctx.company.email})` : ""}` : `${companyName} (name printed)`],
    ["Aydus signed", ctx.company ? istLabel(ctx.company.signedAt) : "-"],
    ["Link sent for", ctx.sentTo || "-"],
    ["Link sent", istLabel(ctx.sentAt)],
    ["Link opened", istLabel(ctx.openedAt)],
    ["Agreement first viewed", istLabel(ctx.viewedAt)],
    ["Signed by", `${p.name} (${p.personalEmail})`],
    ["Signed", istLabel(signedAt)],
    ["Signature", how],
    ["Consent", how === "Uploaded signed copy" ? "Signed on paper and uploaded" : "Ticked: \u201cI have read this agreement and agree to it\u201d"],
    ["IP address", ip ?? "-"],
    ["Device", deviceOf(userAgent)],
    ["Fingerprint (SHA-256)", fingerprint],
  ];

  if (method === "UPLOADED") {
    const file = formFile(form, "agreementFile");
    const problem = agreementScanProblem(file);
    if (problem || !file) return { ok: false, message: problem ?? "Upload the signed agreement." };
    return { ok: true, method, text, bytes: new Uint8Array(await file.arrayBuffer()), contentType: file.type, originalName: file.name, ip, userAgent, certificate: certificate("Uploaded signed copy"), fingerprint };
  }
  if (method !== "DRAWN" && method !== "TYPED") return { ok: false, message: "Sign the agreement to continue." };
  if (formText(form, "agreementAccepted") !== "yes") return { ok: false, message: "Tick the box to confirm you agree to the agreement." };

  let png: Uint8Array | null = null;
  if (method === "DRAWN") {
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(formText(form, "signatureImage"));
    png = m ? new Uint8Array(Buffer.from(m[1], "base64")) : null;
    const isPng = !!png && png.length > 8 && png[0] === 0x89 && png[1] === 0x50 && png[2] === 0x4e && png[3] === 0x47;
    if (!png || !isPng || png.length < 200 || png.length > 400_000) return { ok: false, message: "Draw your signature in the box, then submit again." };
  } else {
    const typed = formText(form, "signatureTyped").trim().replace(/\s+/g, " ").toLowerCase();
    if (typed !== p.name.trim().replace(/\s+/g, " ").toLowerCase()) return { ok: false, message: "Type your full name exactly as you entered it above to sign." };
  }

  const cert = certificate(method === "DRAWN" ? "Drawn on screen" : "Typed");
  try {
    const pdf = await agreementPdf({
      title: template.title, blocks,
      employee: method === "DRAWN" ? { method, png: png!, name: p.name } : { method, name: p.name },
      employeeSignedAt: `Signed ${istLabel(signedAt)}`,
      company: {
        name: COMPANY_LEGAL_NAME,
        signatory: ctx.company?.name || template.signatoryName,
        title: ctx.company ? ctx.company.title : template.signatoryTitle,
        mark: ctx.company ? { png: pngBytes(ctx.company.image), typedName: ctx.company.name } : null,
        signedAt: ctx.company ? `Signed ${istLabel(ctx.company.signedAt)}` : undefined,
      },
      certificate: cert,
      reference: `v${template.version}-${fingerprint.slice(0, 8)}`,
    });
    return { ok: true, method, text, bytes: pdf, contentType: "application/pdf", originalName: "agreement.pdf", ip, userAgent, certificate: cert, fingerprint };
  } catch (e) {
    console.error("[agreement] pdf failed:", e);
    return { ok: false, message: "Couldn't prepare your signed agreement. Try again, or sign on paper and upload it instead." };
  }
}

function joinValuesFor(
  template: { signatoryName: string; signatoryTitle: string; customFields: string },
  p: { name: string; personalEmail: string; dateOfBirth: string; joinDate: string; pan: string; designation: string | null; employmentType: string; custom: Record<string, string>; aadhaar: string; permanentAddress: string; workEmail: string },
) {
  return joinValues({ ...p, signatoryName: template.signatoryName, signatoryTitle: template.signatoryTitle, customFields: parseCustomFields(template.customFields) });
}

/**
 * Public: the candidate submits their own details. Creates a person with no
 * portal login yet (no password set) and a work email generated from their
 * name - HR picks up from here in Access: set a job role, tick the checks,
 * then Onboard creates their Google account at that address and emails the
 * credentials to the personal email given here.
 */
export async function submitOnboardingIntakeAction(rawToken: string, form: FormData): Promise<Result & { workEmail?: string }> {
  const parsed = onboardingIntakeSchema.safeParse({
    name: formText(form, "name"), personalEmail: formText(form, "personalEmail"), dateOfBirth: formText(form, "dateOfBirth"),
    gender: formText(form, "gender"), joinDate: formText(form, "joinDate"), permanentAddress: formText(form, "permanentAddress"),
  });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  const kycParsed = kycSchema.safeParse(Object.fromEntries(
    ["aadhaarNumber", "panNumber", "uan", "bankName", "accountNumber", "accountNumberConfirm", "ifsc", "branchName",
      "emergency1Name", "emergency1Relation", "emergency1Phone", "emergency2Name", "emergency2Relation", "emergency2Phone"]
      .map((k) => [k, formText(form, k)]),
  ));
  if (!kycParsed.success) return { ok: false, message: kycParsed.error.issues[0]?.message ?? "Check your KYC details." };
  const kyc = kycParsed.data;
  for (const kind of KYC_FILES) {
    const problem = kycFileProblem(kind, formFile(form, kind));
    if (problem) return { ok: false, message: problem };
  }
  if (!validDob(d.dateOfBirth)) return { ok: false, message: "Enter a valid date of birth." };
  const joinDate = parseISODate(d.joinDate);
  if (!joinDate) return { ok: false, message: "Enter your joining date." };

  // Everything that only reads runs at once (the IFSC register and Google are
  // the slow ones), instead of one after another.
  const [ifsc, invite, role, defaultPerms, googleTaken] = await Promise.all([
    // The IFSC must be a real branch (checked against the public register; skipped if it can't be reached).
    lookupIfsc(kyc.ifsc),
    findUsableOnboardingInvite(rawToken),
    prisma.role.findUnique({ where: { name: "EMPLOYEE" } }),
    prisma.permission.findMany({
      where: { key: { in: EMPLOYEE_DEFAULT_PERMISSIONS as unknown as string[] } },
      select: { id: true },
    }),
    googleTakenWorkEmails(d.name),
  ]);
  if (ifsc.status === "notfound") {
    return { ok: false, message: "That IFSC doesn't match any bank branch. Check it on your cheque book or bank app." };
  }
  if (!invite) return { ok: false, message: "This link is invalid, expired or already used. Ask for a new one." };
  if (!role) return { ok: false, message: "The portal isn't set up to add employees yet. Contact the admin." };

  // The agreement this link asks them to sign, if any: checked before
  // anything is uploaded, so a bad signature costs nothing.
  const template = await templateForInvite(invite);
  // The agreement prints their new work email, so it is worked out before signing
  // and then used as-is (or the submit is refused if someone took it meanwhile).
  const plannedEmail = template ? await generateUniqueWorkEmail(prisma as unknown as Prisma.TransactionClient, d.name, googleTaken) : null;
  const signing = template ? await readAgreementSigning(form, template, {
    name: d.name, personalEmail: d.personalEmail, dateOfBirth: d.dateOfBirth, joinDate: d.joinDate, pan: kyc.panNumber,
    designation: invite.designation, employmentType: invite.employmentType, custom: parseValues(invite.agreementValues),
    aadhaar: kyc.aadhaarNumber, permanentAddress: d.permanentAddress, workEmail: plannedEmail ?? "",
  }, {
    formatLabel: `${formatName(template)} v${template.version}`,
    company: parseCompanySignature(invite.companySignature),
    sentAt: invite.createdAt, sentTo: invite.inviteName ?? "", openedAt: invite.openedAt, viewedAt: invite.agreementViewedAt,
  }) : null;
  if (signing && !signing.ok) return { ok: false, message: signing.message };

  // Documents go to S3 first, under a folder of their own; if saving the person
  // then fails, they're deleted again so nothing is left orphaned.
  const folder = randomBytes(12).toString("base64url");
  const stored: Partial<Record<KycKind, { key: string; fileName: string }>> = {};
  let agreementFile: { key: string; fileName: string } | null = null;
  const discardUploads = () => Promise.all([...Object.values(stored), ...(agreementFile ? [agreementFile] : [])].map((f) => deleteKycFile(f!.key)));
  // The three documents upload side by side.
  const puts = await Promise.all(KYC_FILES.map(async (kind) => {
    const file = formFile(form, kind)!;
    const put = await putKycFile({
      folder, kind, bytes: new Uint8Array(await file.arrayBuffer()), contentType: file.type, originalName: file.name, personName: d.name,
    });
    if (put.ok) stored[kind] = { key: put.key, fileName: put.fileName };
    return put;
  }));
  const failedPut = puts.find((x) => !x.ok);
  if (failedPut && !failedPut.ok) { await discardUploads(); return { ok: false, message: failedPut.message }; }
  if (signing?.ok) {
    const put = await putAgreementFile({ folder, bytes: signing.bytes, contentType: signing.contentType, originalName: signing.originalName, personName: d.name });
    if (!put.ok) { await discardUploads(); return { ok: false, message: put.message }; }
    agreementFile = { key: put.key, fileName: put.fileName };
  }
  let workEmail: string;
  try {
    workEmail = await prisma.$transaction(async (tx) => {
      const claim = await tx.onboardingInvite.updateMany({
        where: { id: invite.id, usedAt: null, revokedAt: null },
        data: { usedAt: new Date() },
      });
      if (claim.count !== 1) throw new Error("INVITE_USED");

      let email: string;
      if (plannedEmail) {
        if (await tx.user.findUnique({ where: { email: plannedEmail }, select: { id: true } })) throw new Error("EMAIL_TAKEN");
        email = plannedEmail;
      } else {
        email = await generateUniqueWorkEmail(tx, d.name, googleTaken);
      }
      const user = await tx.user.create({
        data: {
          name: d.name,
          email,
          userType: "EMPLOYEE",
          // A request, not an employee yet: it waits under Administration ›
          // Requests until an admin presses Onboard (acceptJoiningRequestAction).
          status: "REQUESTED",
          joinDate,
          dateOfBirth: parseISODate(d.dateOfBirth),
          annualEntitlement: 18,
          roleId: role.id,
          employmentType: invite.employmentType,
          // From "Add a person"; an admin can still change it later. (The
          // invite's name is only a label: their name is what they typed.)
          designation: invite.designation?.trim() || null,
          gender: d.gender,
          personalEmail: d.personalEmail.toLowerCase(),
          // No password: this account isn't for portal login yet. It gets its
          // real credentials (a Google Workspace account at this address)
          // once HR onboards them from Access.
          passwordHash: null,
          mustChangePassword: true,
        },
      });
      await tx.ashbyHire.updateMany({ where: { inviteId: invite.id }, data: { userId: user.id, status: "SUBMITTED", note: null } });
      if (defaultPerms.length > 0) {
        await tx.userPermission.createMany({
          data: defaultPerms.map((p) => ({ userId: user.id, permissionId: p.id })),
          skipDuplicates: true,
        });
      }
      await tx.employeeKyc.create({
        data: {
          userId: user.id,
          aadhaarNumber: encryptKyc(kyc.aadhaarNumber),
          panNumber: encryptKyc(kyc.panNumber),
          uan: kyc.uan ? encryptKyc(kyc.uan) : null,
          bankName: kyc.bankName,
          accountNumber: encryptKyc(kyc.accountNumber),
          ifsc: kyc.ifsc,
          branchName: kyc.branchName,
          permanentAddress: d.permanentAddress,
          emergency1Name: kyc.emergency1Name, emergency1Relation: kyc.emergency1Relation, emergency1Phone: kyc.emergency1Phone,
          emergency2Name: kyc.emergency2Name, emergency2Relation: kyc.emergency2Relation, emergency2Phone: kyc.emergency2Phone,
          aadhaarFileKey: stored.aadhaar!.key, aadhaarFileName: stored.aadhaar!.fileName,
          panFileKey: stored.pan!.key, panFileName: stored.pan!.fileName,
          photoFileKey: stored.photo!.key, photoFileName: stored.photo!.fileName,
        },
      });
      if (signing?.ok && agreementFile && template) {
        await tx.signedAgreement.create({
          data: {
            userId: user.id, employmentType: invite.employmentType, templateId: template.id, templateVersion: template.version, title: template.title,
            body: signing.text, method: signing.method, signedName: d.name, fileKey: agreementFile.key, fileName: agreementFile.fileName,
            ip: signing.ip, userAgent: signing.userAgent, certificate: JSON.stringify(signing.certificate), fingerprint: signing.fingerprint,
          },
        });
        await tx.user.update({ where: { id: user.id }, data: { agreementSignedAt: new Date() } });
      }
      return email;
    });
  } catch (e) {
    await discardUploads();
    if (e instanceof Error && e.message === "INVITE_USED") {
      return { ok: false, message: "This link has already been used." };
    }
    if (e instanceof Error && e.message === "EMAIL_TAKEN") {
      return { ok: false, message: "Someone with the same name joined at the same moment. Press Sign and submit again." };
    }
    console.error("[onboarding-intake] submit failed:", e);
    return { ok: false, message: "Couldn't submit your details. Try again, or ask for a new link." };
  }

  // The rest (bell, HR email, audit) happens after the answer goes back, so the
  // new hire isn't kept waiting on email. Their leave account is set up when an
  // admin accepts the request (acceptJoiningRequestAction).
  const employmentType = invite.employmentType, invitedBy = invite.createdByEmail;
  after(async () => {
    const created = await prisma.user.findUnique({ where: { email: workEmail }, select: { id: true } });
    if (!created) return;
    // Bell notification to the admins: a new joining request is waiting.
    await notifyIntakeSubmitted({ id: created.id, name: d.name, email: workEmail }).catch((e) => console.error("notifyIntakeSubmitted failed:", e));
    // Email HR (talent@aydus.co) that the form is in. No KYC numbers in the email:
    // those stay in the portal, behind the admin-only KYC card.
    await sendIntakeSubmittedEmail({
      userId: created.id, name: d.name, workEmail, personalEmail: d.personalEmail.toLowerCase(),
      joinDate: d.joinDate, employmentType,
    }).catch((e) => console.error("sendIntakeSubmittedEmail failed:", e));
    await audit({ actorId: null, actorEmail: workEmail, action: "user.onboarding_intake", target: workEmail,
      meta: { personalEmail: d.personalEmail.toLowerCase(), invitedBy } }).catch((e) => console.error("intake audit failed:", e));
  });
  // No revalidatePath here: it makes Next re-render the /join page the new hire
  // is on, and with the link now used that swaps their thank-you message for
  // "This link doesn't work". The People page is dynamic, so it's fresh anyway.
  return {
    ok: true,
    workEmail,
    message: `Thanks - we've got your details. Your work email will be ${workEmail}. We'll share your login details once your account is ready.`,
  };
}

/**
 * Administration › Requests › Onboard: a joining request becomes an employee.
 * Their leave account starts now (full-time only), and the admin goes on to
 * pick their tools on the person's page.
 */
export async function acceptJoiningRequestAction(userId: string): Promise<Result> {
  const actor = await requireUser();
  if (!can(actor, "users.manage")) return { ok: false, message: "You can’t manage employees." };
  const claim = await prisma.user.updateMany({ where: { id: userId, status: "REQUESTED" }, data: { status: "ACTIVE" } });
  if (claim.count !== 1) return { ok: false, message: "This request was already handled." };
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true } });
  await applyJoiningCredit(userId).catch((e) => console.error("applyJoiningCredit failed:", e));
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "user.joining_request_accepted", target: u?.email ?? userId });
  revalidatePath("/admin", "layout");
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

/** Hidden toggles now covered by a visible one: switching that off clears them too. */
const FOLDED_INTO: Record<string, string[]> = {
  "kanban.view_team": ["weeklygoals.manage", "dashboard.alerts"],
};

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
  // Only the Super Admin may grant permissions to external logins.
  if (targetUser.userType === "EXTERNAL" && actor.role !== "SUPER_ADMIN") {
    return { ok: false, message: "Only an admin can manage external logins." };
  }
  if (enabled) {
    // Only the switches on the screen can be turned on. The hidden ones (the
    // older Administration switches, Approve / deny leave, Approve
    // reimbursements and the rest) can still be turned off.
    if (!VISIBLE_PERMISSIONS.some((p) => p.key === permissionKey)) {
      return { ok: false, message: "That permission can't be turned on any more." };
    }
    if (permissionKey === "timeoff.request") {
      if (!needsLeaveGrant(targetUser.employmentType)) {
        return { ok: false, message: "Full-time people can always request leave." };
      }
      // Their requests go to their manager, so they need one first.
      const managers = await prisma.user.count({ where: { id: targetUser.id, OR: [{ managerId: { not: null } }, { managers: { some: {} } }] } });
      if (managers === 0) {
        return { ok: false, message: "Assign a manager first: leave requests go to their manager, and they have none yet." };
      }
    }
    if (permissionKey === "admin.access" && targetUser.status === "REQUESTED") {
      return { ok: false, message: "Onboard them first, then turn on Administration." };
    }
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
    // "Team boards" took over Team Weekly Goals, and "Employees" took over
    // the view-only list: switching one off takes the hidden one away too.
    const folded = FOLDED_INTO[permissionKey];
    if (folded) {
      await prisma.userPermission.deleteMany({
        where: { userId: targetUser.id, permission: { key: { in: folded } } },
      });
    }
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
// 4. Campaigns & Sheets
// ==========================================

// A user can access/manage a campaign if they're a Super Admin OR a member.
// (Every member has full access: view + manage sheets + manage members.)
async function isCampaignManager(userId: string, role: string, campaignId: string): Promise<boolean> {
  if (role === "SUPER_ADMIN") return true;
  const m = await prisma.campaignMember.findUnique({
    where: { campaignId_userId: { campaignId, userId } },
  });
  return !!m;
}

// -- Campaigns --

type CampaignResult = { ok: false; message: string } | { ok: true; id: string; href: string };

export async function createCampaignAction(
  name: string,
  kind: "DIVISION" | "CAMPAIGN" = "DIVISION"
): Promise<CampaignResult> {
  const actor = await requireUser();
  if (!canCreateSpaces(actor)) return { ok: false, message: "You can’t create spaces." };
  const n = (name || "").trim();
  if (!n) return { ok: false, message: "Enter a space name." };
  if (n.length > 80) return { ok: false, message: "Space name is too long." };
  const k: "DIVISION" | "CAMPAIGN" = kind === "CAMPAIGN" ? "CAMPAIGN" : "DIVISION";

  const clash = await prisma.campaign.findFirst({ where: { name: { equals: n, mode: "insensitive" } } });
  if (clash) return { ok: false, message: "A space with that name already exists." };

  // Creator is auto-added as the first member.
  const slug = await uniqueCampaignSlug(n);
  const campaign = await prisma.campaign.create({
    data: { name: n, kind: k, slug, createdById: actor.id, members: { create: { userId: actor.id } } },
  });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "campaign.create", target: n });
  revalidatePath("/sheets");
  return { ok: true, id: campaign.id, href: spaceHref(campaign) };
}

export async function deleteCampaignAction(campaignId: string): Promise<Result> {
  const actor = await requireUser();
  // Deleting a campaign requires the "create campaigns" permission (not just membership).
  if (!canCreateSpaces(actor)) {
    return { ok: false, message: "Only people who can create spaces may delete them." };
  }
  if (!(await isCampaignManager(actor.id, actor.role, campaignId))) {
    return { ok: false, message: "You don’t have access to this space." };
  }
  const existing = await prisma.campaign.findUnique({ where: { id: campaignId } });
  if (!existing) return { ok: false, message: "Space not found." };
  await prisma.campaign.delete({ where: { id: campaignId } }); // cascades sheets + members
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "campaign.delete", target: existing.name });
  revalidatePath("/sheets");
  return { ok: true };
}

export async function renameCampaignAction(campaignId: string, name: string): Promise<Result> {
  const actor = await requireUser();
  if (!(await isCampaignManager(actor.id, actor.role, campaignId))) {
    return { ok: false, message: "You don’t have access to this space." };
  }
  const n = (name || "").trim();
  if (!n) return { ok: false, message: "Enter a space name." };
  if (n.length > 80) return { ok: false, message: "Space name is too long." };
  const clash = await prisma.campaign.findFirst({
    where: { name: { equals: n, mode: "insensitive" }, id: { not: campaignId } },
  });
  if (clash) return { ok: false, message: "A space with that name already exists." };
  await prisma.campaign.update({ where: { id: campaignId }, data: { name: n } });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "campaign.rename", target: n });
  revalidatePath("/sheets");
  return { ok: true };
}

/** Persist a new sidebar order for spaces (by id sequence). Manage-permission only. */
export async function reorderCampaignsAction(orderedIds: string[]): Promise<Result> {
  const actor = await requireUser();
  if (!canCreateSpaces(actor)) {
    return { ok: false, message: "You can’t reorder spaces." };
  }
  const existing = await prisma.campaign.findMany({ select: { id: true } });
  const valid = new Set(existing.map((c) => c.id));
  const ids = orderedIds.filter((id) => valid.has(id));
  if (ids.length === 0) return { ok: true };
  await prisma.$transaction(ids.map((id, i) => prisma.campaign.update({ where: { id }, data: { order: i } })));
  revalidatePath("/sheets");
  return { ok: true };
}

const SIDEBAR_LINK_KEYS = ["timeoff", "tickets", "escalation", "docs"] as const;

/**
 * Save the drag order of the sidebar's standalone links (Time Off, Raise
 * ticket, Slack escalation, Knowledge Base). Per-user and server-saved, not
 * per-browser - this is who you are, not which laptop you're on. No
 * permission check beyond being signed in: everyone can rearrange their own
 * sidebar, whether or not they see all four links.
 */
export async function setSidebarOrderAction(order: string[]): Promise<Result> {
  const actor = await requireUser();
  const valid = new Set<string>(SIDEBAR_LINK_KEYS);
  // Must be exactly the four known keys, each once - anything else and the
  // sidebar would rather fall back to its default than render a badly-shaped
  // list, so a malformed request is simply refused rather than half-applied.
  const clean = order.filter((k) => valid.has(k));
  if (clean.length !== SIDEBAR_LINK_KEYS.length || new Set(clean).size !== SIDEBAR_LINK_KEYS.length) {
    return { ok: false, message: "Couldn’t save that order." };
  }
  await prisma.user.update({ where: { id: actor.id }, data: { sidebarLinkOrder: clean.join(",") } });
  return { ok: true };
}

/**
 * Save the drag order of the menu's Team boards, as board ids. Per-user and
 * server-saved, like the standalone links. Only ids of real personal boards are
 * kept; anything else is dropped rather than stored.
 */
export async function setTeamBoardOrderAction(order: string[]): Promise<Result> {
  const actor = await requireUser();
  const ids = Array.from(new Set(order.filter((id) => typeof id === "string" && id.length > 0 && id.length <= 40))).slice(0, 500);
  const real = await prisma.board.findMany({ where: { id: { in: ids }, type: "DEFAULT" }, select: { id: true } });
  const valid = new Set(real.map((b) => b.id));
  await prisma.user.update({
    where: { id: actor.id },
    data: { teamBoardOrder: ids.filter((id) => valid.has(id)).join(",") || null },
  });
  return { ok: true };
}

/** Your own designation (job title), edited from the sidebar. Blank clears it. */
export async function setMyDesignationAction(designation: string): Promise<Result> {
  const actor = await requireUser();
  const clean = (designation || "").trim().replace(/\s+/g, " ");
  if (clean.length > 60) return { ok: false, message: "Keep it under 60 characters." };
  await prisma.user.update({ where: { id: actor.id }, data: { designation: clean || null } });
  return { ok: true };
}

// -- Campaign members --

export async function listCampaignPeopleAction(
  campaignId: string
): Promise<
  | { ok: false; message: string }
  | { ok: true; people: { id: string; name: string | null; email: string; isMember: boolean }[] }
> {
  const actor = await requireUser();
  if (actor.userType === "EXTERNAL") return { ok: false, message: "Guests can’t manage who's in here." };
  if (!(await isCampaignManager(actor.id, actor.role, campaignId))) {
    return { ok: false, message: "You don’t have access to this space." };
  }
  const [users, members] = await Promise.all([
    // Super Admin is omitted (has all access). External logins are hidden from
    // everyone except the Super Admin - only the admin can add them anywhere.
    prisma.user.findMany({ where: { status: "ACTIVE", role: { name: { not: "SUPER_ADMIN" } }, ...(actor.role === "SUPER_ADMIN" ? {} : { userType: { not: "EXTERNAL" } }) }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true } }),
    prisma.campaignMember.findMany({ where: { campaignId }, select: { userId: true } }),
  ]);
  const memberSet = new Set(members.map((m) => m.userId));
  return { ok: true, people: users.map((u) => ({ id: u.id, name: u.name, email: u.email, isMember: memberSet.has(u.id) })) };
}

export async function setCampaignMemberAction(campaignId: string, userId: string, add: boolean): Promise<Result> {
  const actor = await requireUser();
  if (actor.userType === "EXTERNAL") return { ok: false, message: "Guests can’t manage who's in here." };
  if (!(await isCampaignManager(actor.id, actor.role, campaignId))) {
    return { ok: false, message: "You don’t have access to this space." };
  }
  if (actor.role !== "SUPER_ADMIN") {
    const target = await prisma.user.findUnique({ where: { id: userId }, select: { userType: true } });
    if (target?.userType === "EXTERNAL") return { ok: false, message: "Only an admin can manage external logins." };
  }
  if (add) {
    await prisma.campaignMember.upsert({
      where: { campaignId_userId: { campaignId, userId } },
      update: {},
      create: { campaignId, userId },
    });
  } else {
    await prisma.campaignMember.deleteMany({ where: { campaignId, userId } });
  }
  await audit({ actorId: actor.id, actorEmail: actor.email, action: add ? "campaign.member_add" : "campaign.member_remove", target: `${campaignId}:${userId}` });
  revalidatePath("/sheets");
  return { ok: true };
}

// -- Links (within a campaign) - a plain Link Name / Link table, no format
// checked beyond a length cap: it's whatever URL (or anything else) is
// useful to keep beside this space, not specifically a Google Sheet anymore.

/** A blank row - filled in place, like a new creator. */
export async function addLinkAction(campaignId: string): Promise<{ ok: false; message: string } | { ok: true; id: string }> {
  const actor = await requireUser();
  if (!(await isCampaignManager(actor.id, actor.role, campaignId))) {
    return { ok: false, message: "You don’t have access to this space." };
  }
  const last = await prisma.sheet.findFirst({ where: { campaignId }, orderBy: { order: "desc" }, select: { order: true } });
  const link = await prisma.sheet.create({
    data: { campaignId, title: "", url: "", order: (last?.order ?? 0) + 1, addedById: actor.id },
  });
  revalidatePath("/sheets");
  return { ok: true, id: link.id };
}

const LINK_TEXT_FIELDS = ["title", "url"] as const;
type LinkTextField = (typeof LINK_TEXT_FIELDS)[number];

/** One cell - the link's name, or the link itself. */
export async function updateLinkFieldAction(id: string, field: string, value: string): Promise<Result> {
  const actor = await requireUser();
  const link = await prisma.sheet.findUnique({ where: { id }, select: { campaignId: true } });
  if (!link) return { ok: false, message: "Link not found." };
  if (!link.campaignId || !(await isCampaignManager(actor.id, actor.role, link.campaignId))) {
    return { ok: false, message: "You don’t have access to this space." };
  }
  if (!(LINK_TEXT_FIELDS as readonly string[]).includes(field)) return { ok: false, message: "Unknown field." };
  const text = (value ?? "").slice(0, 2000);
  await prisma.sheet.update({ where: { id }, data: { [field as LinkTextField]: text } });
  revalidatePath("/sheets");
  return { ok: true };
}

export async function deleteSheetAction(id: string): Promise<Result> {
  const actor = await requireUser();
  const sheet = await prisma.sheet.findUnique({ where: { id } });
  if (!sheet) return { ok: false, message: "Link not found." };
  if (!sheet.campaignId || !(await isCampaignManager(actor.id, actor.role, sheet.campaignId))) {
    return { ok: false, message: "You don’t have access to this space." };
  }
  await prisma.sheet.delete({ where: { id } });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "sheet.delete", target: sheet.title || sheet.url });
  revalidatePath("/sheets");
  return { ok: true };
}

// -- Creators (a space's "Creators" tab) --

// "POSTING" retired - split into three narrower stages (TEST, TRIAL, CORE) so
// where a creator actually stands in the posting funnel is visible, not just
// "posting or not." Existing POSTING rows are remapped to CORE once in the
// seed script; the value itself is deliberately left out of new writes.
const CREATOR_CONTENT_STATUS = ["TO_START", "WARMUP", "TEST", "TRIAL", "CORE", "MIA", "DROPPED_OUT", "TERMINATED"] as const;
const CREATOR_CONTRACT = ["TO_SEND", "SIGNED", "NOT_SIGNED"] as const;
const CREATOR_TRACKER = ["ADDED", "NOT_ADDED"] as const;
const CREATOR_AUTODM = ["ENABLED", "NOT_ENABLED"] as const;
const CREATOR_FOLLOWUPS = ["1", "2", "3"] as const;

// Free text vs. one of a fixed set - every column on the table maps to
// exactly one of these two shapes, so one action can cover all nine rather
// than a near-duplicate per column.
const CREATOR_TEXT_FIELDS = ["name", "handleLinks", "remarks", "payoutStructure", "credentials"] as const;
const CREATOR_ENUM_FIELDS: Record<string, readonly string[]> = {
  contentStatus: CREATOR_CONTENT_STATUS,
  contract: CREATOR_CONTRACT,
  trackerTool: CREATOR_TRACKER,
  autoDm: CREATOR_AUTODM,
  followups: CREATOR_FOLLOWUPS,
};
type CreatorTextField = (typeof CREATOR_TEXT_FIELDS)[number];

/** A blank row on the Creators table - filled in place, like a new goal or sheet. */
export async function createCreatorAction(campaignId: string): Promise<{ ok: false; message: string } | { ok: true; id: string }> {
  const actor = await requireUser();
  if (!(await isCampaignManager(actor.id, actor.role, campaignId))) {
    return { ok: false, message: "You don’t have access to this space." };
  }
  const last = await prisma.creator.findFirst({ where: { campaignId }, orderBy: { order: "desc" }, select: { order: true } });
  const c = await prisma.creator.create({ data: { campaignId, order: (last?.order ?? 0) + 1 } });
  revalidatePath("/sheets");
  return { ok: true, id: c.id };
}

/** One cell, of either shape - the client sends the field name, this checks it's really one of ours. */
export async function updateCreatorFieldAction(id: string, field: string, value: string): Promise<Result> {
  const actor = await requireUser();
  const creator = await prisma.creator.findUnique({ where: { id }, select: { campaignId: true } });
  if (!creator) return { ok: false, message: "Creator not found." };
  if (!(await isCampaignManager(actor.id, actor.role, creator.campaignId))) {
    return { ok: false, message: "You don’t have access to this space." };
  }

  if ((CREATOR_TEXT_FIELDS as readonly string[]).includes(field)) {
    let text = (value ?? "").slice(0, 4000);
    // Account logins are stored encrypted; the Spaces page decrypts for members.
    if (field === "credentials") text = encryptField(text);
    await prisma.creator.update({ where: { id }, data: { [field as CreatorTextField]: text } });
  } else if (field in CREATOR_ENUM_FIELDS) {
    if (!CREATOR_ENUM_FIELDS[field].includes(value)) return { ok: false, message: "Unknown value." };
    await prisma.creator.update({ where: { id }, data: { [field]: value } });
  } else {
    return { ok: false, message: "Unknown field." };
  }
  revalidatePath("/sheets");
  return { ok: true };
}

export async function deleteCreatorAction(id: string): Promise<Result> {
  const actor = await requireUser();
  const creator = await prisma.creator.findUnique({ where: { id }, select: { campaignId: true, name: true } });
  if (!creator) return { ok: false, message: "Creator not found." };
  if (!(await isCampaignManager(actor.id, actor.role, creator.campaignId))) {
    return { ok: false, message: "You don’t have access to this space." };
  }
  await prisma.creator.delete({ where: { id } });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "creator.delete", target: creator.name || id });
  revalidatePath("/sheets");
  return { ok: true };
}

// -- Interviews (a Campaign-kind space's "Calls" tab) --

const INTERVIEW_STATUS = [
  "CALL_SCHEDULED", "NO_SHOW", "INTERVIEWER_SHORTLISTED", "STRATEGIST_MANAGER_FINALISED",
  "AWAITING_CONFIRMATION", "FOLLOWUP_CALL", "CREATOR_NOT_INTERESTED", "REJECTED", "MIA", "ONBOARDED",
] as const;

const INTERVIEW_TEXT_FIELDS = ["name", "profileLinks", "rating", "notes", "contact"] as const;
type InterviewTextField = (typeof INTERVIEW_TEXT_FIELDS)[number];

/** A blank row - filled in place, like a new creator. */
export async function createInterviewAction(campaignId: string): Promise<{ ok: false; message: string } | { ok: true; id: string }> {
  const actor = await requireUser();
  if (!(await isCampaignManager(actor.id, actor.role, campaignId))) {
    return { ok: false, message: "You don’t have access to this space." };
  }
  const last = await prisma.interview.findFirst({ where: { campaignId }, orderBy: { order: "desc" }, select: { order: true } });
  const row = await prisma.interview.create({ data: { campaignId, order: (last?.order ?? 0) + 1 } });
  revalidatePath("/sheets");
  return { ok: true, id: row.id };
}

/** One cell, of either shape - the client sends the field name, this checks it's really one of ours. */
export async function updateInterviewFieldAction(id: string, field: string, value: string): Promise<Result> {
  const actor = await requireUser();
  const interview = await prisma.interview.findUnique({ where: { id }, select: { campaignId: true } });
  if (!interview) return { ok: false, message: "Row not found." };
  if (!(await isCampaignManager(actor.id, actor.role, interview.campaignId))) {
    return { ok: false, message: "You don’t have access to this space." };
  }

  if ((INTERVIEW_TEXT_FIELDS as readonly string[]).includes(field)) {
    const text = (value ?? "").slice(0, 4000);
    await prisma.interview.update({ where: { id }, data: { [field as InterviewTextField]: text } });
  } else if (field === "status") {
    if (!(INTERVIEW_STATUS as readonly string[]).includes(value)) return { ok: false, message: "Unknown value." };
    await prisma.interview.update({ where: { id }, data: { status: value } });
  } else {
    return { ok: false, message: "Unknown field." };
  }
  revalidatePath("/sheets");
  return { ok: true };
}

/** "Call on" - a date, not free text, so it gets its own action rather than
 *  overloading updateInterviewFieldAction's plain-string cases. */
export async function updateInterviewCallOnAction(id: string, date: string): Promise<Result> {
  const actor = await requireUser();
  const interview = await prisma.interview.findUnique({ where: { id }, select: { campaignId: true } });
  if (!interview) return { ok: false, message: "Row not found." };
  if (!(await isCampaignManager(actor.id, actor.role, interview.campaignId))) {
    return { ok: false, message: "You don’t have access to this space." };
  }
  const raw = (date || "").trim();
  const parsed = raw ? parseISODate(raw) : null;
  await prisma.interview.update({ where: { id }, data: { callOn: parsed } });

  // The Applications tab's Call Scheduled count is read live off Interview
  // rows, but it can only show up against a date that has a row to show it
  // on - so scheduling a call on a date nobody's logged yet creates that
  // row (zeroed counts, just the date) instead of the call silently having
  // nowhere to appear until someone remembers to add one by hand.
  if (parsed) {
    const existing = await prisma.application.findFirst({
      where: { campaignId: interview.campaignId, date: parsed },
      select: { id: true },
    });
    if (!existing) {
      const last = await prisma.application.findFirst({
        where: { campaignId: interview.campaignId },
        orderBy: { order: "desc" },
        select: { order: true },
      });
      await prisma.application.create({
        data: { campaignId: interview.campaignId, date: parsed, order: (last?.order ?? 0) + 1 },
      });
    }
  }

  revalidatePath("/sheets");
  return { ok: true };
}

export async function deleteInterviewAction(id: string): Promise<Result> {
  const actor = await requireUser();
  const interview = await prisma.interview.findUnique({ where: { id }, select: { campaignId: true, name: true } });
  if (!interview) return { ok: false, message: "Row not found." };
  if (!(await isCampaignManager(actor.id, actor.role, interview.campaignId))) {
    return { ok: false, message: "You don’t have access to this space." };
  }
  await prisma.interview.delete({ where: { id } });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "interview.delete", target: interview.name || id });
  revalidatePath("/sheets");
  return { ok: true };
}

// -- Applications (the Applicants tab's "Applications" view - a daily funnel log) --

/** A blank row - filled in place, like a new interview. */
export async function createApplicationRowAction(campaignId: string): Promise<{ ok: false; message: string } | { ok: true; id: string }> {
  const actor = await requireUser();
  if (!(await isCampaignManager(actor.id, actor.role, campaignId))) {
    return { ok: false, message: "You don’t have access to this space." };
  }
  const last = await prisma.application.findFirst({ where: { campaignId }, orderBy: { order: "desc" }, select: { order: true } });
  const row = await prisma.application.create({ data: { campaignId, order: (last?.order ?? 0) + 1 } });
  revalidatePath("/sheets");
  return { ok: true, id: row.id };
}

export async function updateApplicationDateAction(id: string, date: string): Promise<Result> {
  const actor = await requireUser();
  const row = await prisma.application.findUnique({ where: { id }, select: { campaignId: true } });
  if (!row) return { ok: false, message: "Row not found." };
  if (!(await isCampaignManager(actor.id, actor.role, row.campaignId))) {
    return { ok: false, message: "You don’t have access to this space." };
  }
  const raw = (date || "").trim();
  await prisma.application.update({ where: { id }, data: { date: raw ? parseISODate(raw) : null } });
  revalidatePath("/sheets");
  return { ok: true };
}

const APPLICATION_COUNT_FIELDS = ["newApplicants", "reviewed", "rejected", "messaged"] as const;
type ApplicationCountField = (typeof APPLICATION_COUNT_FIELDS)[number];

/** New Applicants / Reviewed / Rejected / Messaged - the client computes the
 *  next number (already clamped at 0) and sends the absolute value, same as
 *  every other counter in the app; Call Scheduled isn't here at all, since
 *  it's never stored - always counted live from the Interviews tab. */
export async function updateApplicationCountAction(id: string, field: string, value: number): Promise<Result> {
  const actor = await requireUser();
  const row = await prisma.application.findUnique({ where: { id }, select: { campaignId: true } });
  if (!row) return { ok: false, message: "Row not found." };
  if (!(await isCampaignManager(actor.id, actor.role, row.campaignId))) {
    return { ok: false, message: "You don’t have access to this space." };
  }
  if (!(APPLICATION_COUNT_FIELDS as readonly string[]).includes(field)) return { ok: false, message: "Unknown field." };
  const n = Math.max(0, Math.round(value));
  await prisma.application.update({ where: { id }, data: { [field as ApplicationCountField]: n } });
  revalidatePath("/sheets");
  return { ok: true };
}

export async function deleteApplicationRowAction(id: string): Promise<Result> {
  const actor = await requireUser();
  const row = await prisma.application.findUnique({ where: { id }, select: { campaignId: true } });
  if (!row) return { ok: false, message: "Row not found." };
  if (!(await isCampaignManager(actor.id, actor.role, row.campaignId))) {
    return { ok: false, message: "You don’t have access to this space." };
  }
  await prisma.application.delete({ where: { id } });
  revalidatePath("/sheets");
  return { ok: true };
}

// ==========================================
// 5. Kanban boards & tasks
// ==========================================

const TASK_STATUSES = ["NOT_STARTED", "IN_PROGRESS", "PARTLY_DONE", "COMPLETE"] as const;
type TaskStatus = (typeof TASK_STATUSES)[number];

// Resolve what an actor may do with a board.
//  - view  : DEFAULT → owner or "view all"; CUSTOM → member or "view all".
//  - edit  : whoever can view a board can add/remove/move its tasks
//            (per product decision: permission-holders manage others' boards too).
//  - manage: only CUSTOM boards, and only with the "Manage boards" permission
//            (add/remove members, delete). Personal boards are never manageable.
async function getBoardAccess(actor: { id: string; role: string; permissions: string[] }, boardId: string) {
  const board = await prisma.board.findUnique({
    where: { id: boardId },
    include: {
      members: { select: { userId: true, level: true } },
      owner: { select: { userType: true, role: { select: { name: true } } } },
    },
  });
  if (!board) return null;
  // Boards are private: a personal board is its owner's, and a shared board is
  // visible only to its members. The Super Admin oversees everything.
  const isSuper = actor.role === "SUPER_ADMIN";
  const isOwner = board.ownerId === actor.id;
  // A space's board belongs to the space: its members are its people.
  const isMember = board.type === "SPACE" && board.campaignId
    ? !!(await prisma.campaignMember.findFirst({ where: { campaignId: board.campaignId, userId: actor.id }, select: { userId: true } }))
    : board.members.some((m) => m.userId === actor.id);
  const own = board.type === "DEFAULT" ? isOwner : isMember;
  // Someone else's personal board: the owner's managers and "All team boards"
  // edit it (staff boards only, not private ones); people the owner gave access
  // view or edit it at the level given (personalBoardLevel).
  let level: "EDIT" | "VIEW" | null = null;
  if (board.type === "DEFAULT" && !isOwner && !isSuper) {
    const staffOwner = !!board.owner && board.owner.role.name !== "SUPER_ADMIN" && board.owner.userType === "EMPLOYEE";
    const grant = board.members.find((m) => m.userId === actor.id)?.level ?? null;
    const allTeamBoards = actor.permissions.includes("kanban.view_team");
    const isManager = staffOwner && !board.isPrivate && !allTeamBoards && !!board.ownerId && (await isManagerOf(actor.id, board.ownerId));
    level = personalBoardLevel({ isSuper, isOwner, staffOwner, isPrivate: board.isPrivate, allTeamBoards, isManager, grant });
  }
  const canView = isSuper || own || level !== null;
  // Shared boards work like Spaces: every member has full access - view it, edit
  // its tasks, rename it, and add or remove people. Whoever you trust with the
  // board you trust with its guest list. Deleting is the exception and also
  // needs the create permission (see deleteBoardAction). Personal boards are
  // never "managed" - they have no member list to begin with.
  const canManage = board.type === "CUSTOM" && (isSuper || isMember);
  // View-only access opens the board and changes nothing on it.
  const viewOnly = !isSuper && !own && level === "VIEW";
  return { board, canView, canEdit: isSuper || own || level === "EDIT", canManage, viewOnly };
}

/** "Weekly Goals access": weekly goals on any staff member's personal board, nothing else. */
function canManageWeeklyGoals(actor: { role: string; permissions: string[] }): boolean {
  return actor.role === "SUPER_ADMIN" || actor.permissions.includes("weeklygoals.manage");
}
function isStaffPersonalBoard(board: { type: string; owner: { userType: string; role: { name: string } } | null }): boolean {
  return board.type === "DEFAULT" && !!board.owner && board.owner.role.name !== "SUPER_ADMIN" && board.owner.userType === "EMPLOYEE";
}

const WEEKLY_GOAL_DIGEST_DELAY_MS = 5 * 60 * 1000;

/**
 * Someone other than the board's owner changed its weekly goals: (re)start the
 * five-minute wait before the owner is told about the goals added. Each further
 * change pushes it out again, so a run of edits becomes one email.
 */
async function touchWeeklyGoalDigest(boardId: string, actorId: string): Promise<void> {
  const board = await prisma.board.findUnique({ where: { id: boardId }, select: { type: true, ownerId: true } });
  if (!board || board.type !== "DEFAULT" || !board.ownerId || board.ownerId === actorId) return;
  const now = new Date();
  const dueAt = new Date(now.getTime() + WEEKLY_GOAL_DIGEST_DELAY_MS);
  await prisma.weeklyGoalDigest.upsert({
    where: { boardId },
    create: { boardId, since: now, dueAt },
    update: { dueAt },
  });
}

/** Save the Weekly Goals notepad for one person. */
export async function saveWeeklyGoalNoteAction(personId: string, content: string): Promise<Result> {
  const actor = await requireUser();
  if (!canManageWeeklyGoals(actor)) return { ok: false, message: "You don't have Weekly Goals access." };
  const person = await prisma.user.findUnique({ where: { id: personId }, select: { id: true } });
  if (!person) return { ok: false, message: "Person not found." };
  const text = (content || "").slice(0, 20000);
  const by = actor.name?.trim() || actor.email || null;
  await prisma.weeklyGoalNote.upsert({
    where: { userId: personId },
    create: { userId: personId, content: text, updatedByName: by },
    update: { content: text, updatedByName: by },
  });
  return { ok: true };
}

/**
 * The one check for changing a single task: anyone who can edit its board,
 * whoever put it there, or - for a weekly goal on a staff board - anyone with
 * Weekly Goals access.
 */
/** One line in a Board's Logs. Never blocks the change it records. */
async function logBoard(
  boardId: string,
  actor: { id: string; name?: string | null; email?: string | null },
  text: string,
  taskId?: string | null,
) {
  try {
    await prisma.boardLog.create({ data: { boardId, taskId: taskId ?? null, actorId: actor.id, actorName: actor.name?.trim() || actor.email || null, text: text.slice(0, 1000) } });
  } catch (e) {
    console.error("[board log] write failed", e);
  }
}
const kindWord = (isGoal: boolean) => (isGoal ? "goal" : "task");
const q = (t: string) => `“${t}”`;
const LOG_STATE: Record<string, string> = { NOT_STARTED: "To do", IN_PROGRESS: "In progress", PARTLY_DONE: "Partly done", COMPLETE: "Completed" };

/** A Board's Logs, newest first. Anyone who can open the Board can read them. */
export async function listBoardLogsAction(boardId: string): Promise<{ ok: true; logs: { id: string; text: string; actorName: string | null; actorId: string | null; at: string }[] } | { ok: false; message: string }> {
  const actor = await requireUser();
  const access = await getBoardAccess(actor, boardId);
  // Knowing a board's id isn't enough: the board itself has to be open to you.
  if (!access || !(access.canView || (canManageWeeklyGoals(actor) && isStaffPersonalBoard(access.board)))) {
    return { ok: false, message: "You can’t see this board." };
  }
  const rows = await prisma.boardLog.findMany({ where: { boardId }, orderBy: { createdAt: "desc" }, take: 300 });
  return { ok: true, logs: rows.map((r) => ({ id: r.id, text: r.text, actorName: r.actorName, actorId: r.actorId, at: r.createdAt.toISOString() })) };
}

async function taskEditAccess(actor: { id: string; role: string; permissions: string[] }, taskId: string) {
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    select: { boardId: true, createdById: true, isWeeklyGoal: true, ticketId: true, title: true, deletedAt: true },
  });
  if (!task || task.deletedAt) return { ok: false as const, message: "Task not found." };
  // A ticket's card mirrors the ticket: resolve or reopen it on the Tickets page.
  if (task.ticketId) return { ok: false as const, message: "This is a ticket - change it from the Tickets page." };
  const access = await getBoardAccess(actor, task.boardId);
  const allowed =
    !!access &&
    (access.canEdit ||
      // Whoever raised a task may still change it, unless they only have view access here.
      (task.createdById === actor.id && !access.viewOnly) ||
      (task.isWeeklyGoal && canManageWeeklyGoals(actor) && isStaffPersonalBoard(access.board)));
  if (!allowed) return { ok: false as const, message: "You can’t change this board." };
  return { ok: true as const, task };
}

export async function deleteBoardAction(boardId: string): Promise<Result> {
  const actor = await requireUser();
  const board = await prisma.board.findUnique({ where: { id: boardId } });
  if (!board) return { ok: false, message: "Board not found." };
  if (board.type === "DEFAULT") {
    return { ok: false, message: "Personal boards can’t be deleted." };
  }
  // New shared boards can't be made any more; removing one that exists is the
  // Super Admin's call alone.
  if (actor.role !== "SUPER_ADMIN") {
    return { ok: false, message: "Only the admin can delete shared boards." };
  }
  const access = await getBoardAccess(actor, boardId);
  if (!access || !access.canManage) {
    return { ok: false, message: "You don’t have access to this board." };
  }
  await prisma.board.delete({ where: { id: boardId } }); // cascades members + tasks
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "board.delete", target: board.name });
  revalidatePath("/kanban");
  return { ok: true };
}

export async function renameBoardAction(boardId: string, name: string): Promise<Result> {
  const actor = await requireUser();
  const board = await prisma.board.findUnique({ where: { id: boardId } });
  if (!board) return { ok: false, message: "Board not found." };
  if (board.type === "DEFAULT") return { ok: false, message: "Personal boards can’t be renamed." };
  // Any member can rename, as with Spaces.
  const access = await getBoardAccess(actor, boardId);
  if (!access || !access.canManage) return { ok: false, message: "You don’t have access to this board." };
  const n = (name || "").trim();
  if (!n) return { ok: false, message: "Enter a board name." };
  if (n.length > 80) return { ok: false, message: "Board name is too long." };
  const clash = await prisma.board.findFirst({
    where: { type: "CUSTOM", name: { equals: n, mode: "insensitive" }, id: { not: boardId } },
  });
  if (clash) return { ok: false, message: "A board with that name already exists." };
  await prisma.board.update({ where: { id: boardId }, data: { name: n } });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "board.rename", target: n });
  revalidatePath("/kanban");
  return { ok: true };
}

// -- Board members (CUSTOM boards only) --

export async function listBoardPeopleAction(
  boardId: string
): Promise<
  | { ok: false; message: string }
  | { ok: true; people: { id: string; name: string | null; email: string; isMember: boolean }[] }
> {
  const actor = await requireUser();
  if (actor.userType === "EXTERNAL") return { ok: false, message: "Guests can’t manage who's in here." };
  const access = await getBoardAccess(actor, boardId);
  if (!access || !access.canManage) {
    return { ok: false, message: "You can’t manage this board." };
  }
  const [users, members] = await Promise.all([
    // Super Admin is omitted (has all access). External logins are hidden from
    // everyone except the Super Admin - only the admin can add them anywhere.
    prisma.user.findMany({ where: { status: "ACTIVE", role: { name: { not: "SUPER_ADMIN" } }, ...(actor.role === "SUPER_ADMIN" ? {} : { userType: { not: "EXTERNAL" } }) }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true } }),
    prisma.boardMember.findMany({ where: { boardId }, select: { userId: true } }),
  ]);
  const memberSet = new Set(members.map((m) => m.userId));
  return { ok: true, people: users.map((u) => ({ id: u.id, name: u.name, email: u.email, isMember: memberSet.has(u.id) })) };
}

export async function setBoardMemberAction(boardId: string, userId: string, add: boolean): Promise<Result> {
  const actor = await requireUser();
  if (actor.userType === "EXTERNAL") return { ok: false, message: "Guests can’t manage who's in here." };
  const access = await getBoardAccess(actor, boardId);
  if (!access || !access.canManage) {
    return { ok: false, message: "You can’t manage this board." };
  }
  if (actor.role !== "SUPER_ADMIN") {
    const target = await prisma.user.findUnique({ where: { id: userId }, select: { userType: true } });
    if (target?.userType === "EXTERNAL") return { ok: false, message: "Only an admin can manage external logins." };
  }
  if (add) {
    await prisma.boardMember.upsert({
      where: { boardId_userId: { boardId, userId } },
      update: {},
      create: { boardId, userId },
    });
  } else {
    await prisma.boardMember.deleteMany({ where: { boardId, userId } });
  }
  await audit({ actorId: actor.id, actorEmail: actor.email, action: add ? "board.member_add" : "board.member_remove", target: `${boardId}:${userId}` });
  revalidatePath("/kanban");
  return { ok: true };
}

// -- Tasks --

function normalizeStatus(s: string): TaskStatus | null {
  return (TASK_STATUSES as readonly string[]).includes(s) ? (s as TaskStatus) : null;
}

export async function addTaskAction(
  boardId: string,
  title: string,
  status: string,
  deadline?: string,
  opts?: { startDate?: string; statusId?: string; priorityId?: string; probability?: number; description?: string }
): Promise<Result> {
  const actor = await requireUser();
  const access = await getBoardAccess(actor, boardId);
  if (!access || !access.canEdit) return { ok: false, message: "You can’t add tasks to this board." };
  // A status from the shared task list decides the state it counts as.
  const [picked, priorityId] = await Promise.all([
    opts?.statusId ? prisma.goalStatus.findFirst({ where: { id: opts.statusId, scope: "TASK" } }) : null,
    priorityOrNull(opts?.priorityId),
  ]);

  const t = (title || "").trim();
  if (!t) return { ok: false, message: "Enter a task." };
  if (t.length > 300) return { ok: false, message: "That task is too long." };
  const st = (picked ? normalizeStatus(picked.category) : null) ?? normalizeStatus(status) ?? "NOT_STARTED";
  const due = deadline?.trim() ? parseISODate(deadline.trim()) : null;
  const start = opts?.startDate?.trim() ? parseISODate(opts.startDate.trim()) : null;

  const last = await prisma.task.findFirst({
    where: { boardId, status: st },
    orderBy: { order: "desc" },
    select: { order: true },
  });
  await prisma.task.create({
    data: {
      boardId, title: t, status: st, goalStatusId: picked?.id ?? null, priorityId,
      deadline: due, startDate: start, order: (last?.order ?? 0) + 1, createdById: actor.id,
      description: opts?.description?.trim().slice(0, 5000) || null,
      ...(opts?.probability ? { probability: clampProbability(opts.probability) } : {}),
    },
  });
  // The log, the owner's notification and the email go out after the reply,
  // so adding doesn't wait on them.
  const ownerId = access.board.type === "DEFAULT" && access.board.ownerId && access.board.ownerId !== actor.id ? access.board.ownerId : null;
  after(async () => {
    await logBoard(boardId, actor, `added task ${q(t)}${due ? `, due ${fmtDate(due)}` : ""}`);

    // Added to someone else's personal board: tell them, as Add task on the Dashboard does.
    if (ownerId) {
      const owner = await prisma.user.findUnique({
        where: { id: ownerId },
        select: { id: true, name: true, email: true, status: true },
      });
      if (owner && owner.status === "ACTIVE") {
        await notify([owner.id], `${actorLabel(actor)} assigned a task to you: “${t}”`, { href: "/kanban", exceptUserId: actor.id });
        try {
          await sendTaskAssignedEmail({
            to: owner.email,
            recipientName: owner.name,
            actorName: actorLabel(actor),
            title: t,
            description: null,
            deadline: due ? fmtDate(due) : null,
          });
        } catch (err) {
          console.error("[tasks] assigned email failed", err);
        }
      }
    }
  });

  revalidatePath("/kanban");
  revalidatePath("/dashboard");
  return { ok: true };
}

/** A goal or task's probability: 0 to 1 in tenths. */
function clampProbability(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.min(1, Math.max(0, Math.round(v * 10) / 10));
}

/** A priority id that exists, or null (shows as Normal). */
async function priorityOrNull(id?: string): Promise<string | null> {
  if (!id) return null;
  const p = await prisma.goalStatus.findFirst({ where: { id, scope: "PRIORITY" }, select: { id: true } });
  return p?.id ?? null;
}

function _weekMonday(isoDate: string): string {
  const d = new Date(isoDate + "T00:00:00Z");
  const dow = d.getUTCDay();
  const offset = dow === 0 ? -6 : 1 - dow;
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

/** Add a weekly goal to a board. Its week comes from the deadline, or from `weekOf` when there's none. */
export async function addWeeklyGoalAction(
  boardId: string,
  title: string,
  opts?: { deadline?: string; startDate?: string; weekOf?: string; description?: string; probability?: number; campaignId?: string; status?: string; statusId?: string; priorityId?: string }
): Promise<Result> {
  const actor = await requireUser();
  const access = await getBoardAccess(actor, boardId);
  const allowed = !!access && (access.canEdit || (canManageWeeklyGoals(actor) && isStaffPersonalBoard(access.board)));
  if (!allowed) return { ok: false, message: "You can't add weekly goals to this board." };
  const t = (title || "").trim();
  if (!t) return { ok: false, message: "Enter a task name." };
  if (t.length > 300) return { ok: false, message: "That task is too long." };

  const deadline = opts?.deadline ? parseISODate(opts.deadline) : null;
  // The deadline decides the week; without one, the week it was added to does.
  const weekOf = opts?.deadline
    ? _weekMonday(opts.deadline)
    : opts?.weekOf && /^\d{4}-\d{2}-\d{2}$/.test(opts.weekOf) ? _weekMonday(opts.weekOf) : null;
  if (!weekOf) return { ok: false, message: "Pick a week or a deadline." };
  const probability = clampProbability(opts?.probability ?? 0);

  // Independent lookups run together; the digest is touched before the create,
  // so its `since` can't land after the new goal.
  const [last, picked, priorityId] = await Promise.all([
    prisma.task.findFirst({
      where: { boardId, isWeeklyGoal: true },
      orderBy: { order: "desc" },
      select: { order: true },
    }),
    // A status from the shared list decides the state it counts as.
    opts?.statusId ? prisma.goalStatus.findFirst({ where: { id: opts.statusId, scope: "GOAL" } }) : null,
    priorityOrNull(opts?.priorityId),
    touchWeeklyGoalDigest(boardId, actor.id),
  ]);
  await prisma.task.create({
    data: {
      boardId, title: t,
      status: (picked ? normalizeStatus(picked.category) : null) ?? normalizeStatus(opts?.status ?? "") ?? "NOT_STARTED",
      goalStatusId: picked?.id ?? null,
      priorityId,
      isWeeklyGoal: true, weekOf,
      description: opts?.description?.trim() || null,
      deadline,
      startDate: opts?.startDate ? parseISODate(opts.startDate) : null,
      probability,
      weeklyGoalCampaignId: opts?.campaignId || null,
      order: (last?.order ?? 0) + 1,
      createdById: actor.id,
    },
  });
  // The activity log is written after the reply, so adding doesn't wait on it.
  after(() => logBoard(boardId, actor, `added task ${q(t)}${deadline ? `, due ${fmtDate(deadline)}` : ""}`));
  revalidatePath("/kanban");
  revalidatePath("/weekly-goals");
  return { ok: true };
}

export async function setWeeklyGoalCampaignAction(taskId: string, campaignId: string | null): Promise<Result> {
  const actor = await requireUser();
  const gate = await taskEditAccess(actor, taskId);
  if (!gate.ok) return gate;
  if (gate.task.isWeeklyGoal) await touchWeeklyGoalDigest(gate.task.boardId, actor.id);
  await prisma.task.update({ where: { id: taskId }, data: { weeklyGoalCampaignId: campaignId } });
  revalidatePath("/kanban");
  return { ok: true };
}

/** Set or clear a task's deadline. "" clears it - a deadline is always optional. */
export async function setTaskDeadlineAction(taskId: string, deadline: string): Promise<Result> {
  const actor = await requireUser();
  // Whoever put the task on this board keeps the right to change it, even on
  // a board they otherwise can't touch (see taskEditAccess).
  const gate = await taskEditAccess(actor, taskId);
  if (!gate.ok) return gate;
  if (gate.task.isWeeklyGoal) await touchWeeklyGoalDigest(gate.task.boardId, actor.id);
  const task = gate.task;

  const raw = (deadline || "").trim();
  await prisma.task.update({
    where: { id: taskId },
    data: {
      deadline: raw ? parseISODate(raw) : null,
      // A weekly goal's week follows its deadline.
      ...(task.isWeeklyGoal && raw ? { weekOf: _weekMonday(raw) } : {}),
    },
  });
  await logBoard(task.boardId, actor, raw ? `set the deadline of ${q(task.title)} to ${fmtDate(parseISODate(raw)!)}` : `cleared the deadline of ${q(task.title)}`, taskId);
  revalidatePath("/kanban");
  revalidatePath("/dashboard");
  return { ok: true };
}

/** Set or clear a goal's or task's start date. Unlike the deadline, it leaves a goal's week alone. */
export async function setTaskStartDateAction(taskId: string, startDate: string): Promise<Result> {
  const actor = await requireUser();
  const gate = await taskEditAccess(actor, taskId);
  if (!gate.ok) return gate;
  const raw = (startDate || "").trim();
  await prisma.task.update({ where: { id: taskId }, data: { startDate: raw ? parseISODate(raw) : null } });
  await logBoard(gate.task.boardId, actor, raw ? `set the start date of ${q(gate.task.title)} to ${fmtDate(parseISODate(raw)!)}` : `cleared the start date of ${q(gate.task.title)}`, taskId);
  revalidatePath("/kanban");
  return { ok: true };
}

/**
 * Star or unstar a task. Personal, like a goal's star, and gated on being able
 * to see the board it lives on.
 */
export async function toggleTaskStarAction(taskId: string): Promise<Result> {
  const actor = await requireUser();
  const task = await prisma.task.findUnique({ where: { id: taskId }, select: { boardId: true, deletedAt: true } });
  if (!task || task.deletedAt) return { ok: false, message: "Task not found." };
  const access = await getBoardAccess(actor, task.boardId);
  if (!access || !access.canView) return { ok: false, message: "You can’t see this board." };

  const existing = await prisma.taskStar.findUnique({
    where: { taskId_userId: { taskId, userId: actor.id } },
  });
  if (existing) {
    await prisma.taskStar.delete({ where: { taskId_userId: { taskId, userId: actor.id } } });
  } else {
    await prisma.taskStar.create({ data: { taskId, userId: actor.id } });
  }

  revalidatePath("/kanban");
  revalidatePath("/dashboard");
  return { ok: true };
}

export async function setTaskDescriptionAction(taskId: string, description: string): Promise<Result> {
  const actor = await requireUser();
  const gate = await taskEditAccess(actor, taskId);
  if (!gate.ok) return gate;
  if (gate.task.isWeeklyGoal) await touchWeeklyGoalDigest(gate.task.boardId, actor.id);
  const text = (description || "").slice(0, 2000).trim();
  await prisma.task.update({ where: { id: taskId }, data: { description: text || null } });
  await logBoard(gate.task.boardId, actor, `${text ? "updated" : "cleared"} the description of ${q(gate.task.title)}`, taskId);
  revalidatePath("/kanban");
  return { ok: true };
}

export async function renameTaskAction(taskId: string, title: string): Promise<Result> {
  const actor = await requireUser();
  const gate = await taskEditAccess(actor, taskId);
  if (!gate.ok) return gate;
  if (gate.task.isWeeklyGoal) await touchWeeklyGoalDigest(gate.task.boardId, actor.id);
  const t = (title || "").trim();
  if (!t) return { ok: false, message: "A task needs a name." };
  await prisma.task.update({ where: { id: taskId }, data: { title: t.slice(0, 300) } });
  if (t !== gate.task.title) await logBoard(gate.task.boardId, actor, `renamed ${q(gate.task.title)} to ${q(t.slice(0, 300))}`, taskId);
  revalidatePath("/kanban");
  return { ok: true };
}

export async function deleteTaskAction(taskId: string): Promise<Result> {
  const actor = await requireUser();
  const gate = await taskEditAccess(actor, taskId);
  if (!gate.ok) return gate;
  if (gate.task.isWeeklyGoal) await touchWeeklyGoalDigest(gate.task.boardId, actor.id);
  // A carried-forward copy going away puts its original back in play.
  await prisma.task.updateMany({ where: { carriedToId: taskId }, data: { carriedToId: null, carriedToWeek: null } });
  // Soft delete: the row stays (with who and when), hidden from every view.
  await prisma.task.update({ where: { id: taskId }, data: { deletedAt: new Date(), deletedById: actor.id } });
  await logBoard(gate.task.boardId, actor, `deleted ${kindWord(gate.task.isWeeklyGoal)} ${q(gate.task.title)}`, taskId);
  revalidatePath("/kanban");
  return { ok: true };
}

/** The week a Board shows an item under (its Monday), or null for "No date". */
function itemWeek(t: { deadline: Date | null; startDate: Date | null; isWeeklyGoal: boolean; weekOf: string | null }): string | null {
  if (t.deadline) return _weekMonday(t.deadline.toISOString().slice(0, 10));
  if (t.isWeeklyGoal && t.weekOf) return t.weekOf;
  return t.startDate ? _weekMonday(t.startDate.toISOString().slice(0, 10)) : null;
}

/**
 * Carry unfinished goals and tasks from a past week into this one. Each gets a
 * copy in this week (start today, due the end of this week, same status and
 * details); the original stays on its week, greyed out, pointing at the copy.
 * Nothing is deleted.
 */
export async function carryForwardAction(taskIds: string[]): Promise<Result & { carried?: number }> {
  const actor = await requireUser();
  const ids = Array.from(new Set(taskIds)).slice(0, 200);
  if (ids.length === 0) return { ok: false, message: "Pick something to carry forward." };

  const todayIST = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  const thisWeek = _weekMonday(todayIST);
  const sat = new Date(thisWeek + "T00:00:00Z");
  sat.setUTCDate(sat.getUTCDate() + 5);
  const endISO = sat.toISOString().slice(0, 10) < todayIST ? todayIST : sat.toISOString().slice(0, 10);

  let carried = 0;
  for (const id of ids) {
    const gate = await taskEditAccess(actor, id);
    if (!gate.ok) continue;
    const t = await prisma.task.findUnique({ where: { id } });
    if (!t || t.status === "COMPLETE" || t.carriedToId || t.ticketId) continue;
    const from = itemWeek(t);
    if (!from || from >= thisWeek) continue;

    const last = await prisma.task.findFirst({ where: { boardId: t.boardId, isWeeklyGoal: t.isWeeklyGoal }, orderBy: { order: "desc" }, select: { order: true } });
    await prisma.$transaction(async (tx) => {
      const copy = await tx.task.create({
        data: {
          boardId: t.boardId,
          title: t.title,
          description: t.description,
          status: t.status,
          order: (last?.order ?? 0) + 1,
          probability: t.probability,
          isWeeklyGoal: t.isWeeklyGoal,
          weekOf: t.isWeeklyGoal ? thisWeek : t.weekOf,
          weeklyGoalCampaignId: t.weeklyGoalCampaignId,
          deadline: new Date(endISO + "T00:00:00Z"),
          startDate: new Date(todayIST + "T00:00:00Z"),
          goalStatusId: t.goalStatusId,
          priorityId: t.priorityId,
          createdById: t.createdById,
          carriedFromId: t.id,
          carriedFromWeek: from,
        },
      });
      await tx.task.update({ where: { id: t.id }, data: { carriedToId: copy.id, carriedToWeek: thisWeek } });
    });
    await logBoard(t.boardId, actor, `carried ${kindWord(t.isWeeklyGoal)} ${q(t.title)} forward to this week`, t.id);
    carried++;
  }
  if (carried === 0) return { ok: false, message: "Nothing left to carry forward there." };
  revalidatePath("/kanban");
  revalidatePath("/dashboard");
  return { ok: true, carried };
}

/** Undo a carry forward: remove the copy, and the original is live again. */
export async function undoCarryForwardAction(copyId: string): Promise<Result> {
  const actor = await requireUser();
  const gate = await taskEditAccess(actor, copyId);
  if (!gate.ok) return gate;
  const copy = await prisma.task.findUnique({ where: { id: copyId }, select: { carriedFromId: true } });
  if (!copy?.carriedFromId) return { ok: false, message: "This wasn't carried forward." };
  await prisma.$transaction([
    prisma.task.updateMany({ where: { id: copy.carriedFromId, carriedToId: copyId }, data: { carriedToId: null, carriedToWeek: null } }),
    prisma.task.update({ where: { id: copyId }, data: { deletedAt: new Date(), deletedById: actor.id } }),
  ]);
  await logBoard(gate.task.boardId, actor, `undid carrying ${q(gate.task.title)} forward`, copy.carriedFromId);
  revalidatePath("/kanban");
  revalidatePath("/dashboard");
  return { ok: true };
}

/** On a space's board: who a goal or task is assigned to (members of the space only). */
export async function setTaskAssigneesAction(taskId: string, userIds: string[]): Promise<Result> {
  const actor = await requireUser();
  const gate = await taskEditAccess(actor, taskId);
  if (!gate.ok) return gate;
  const board = await prisma.board.findUnique({ where: { id: gate.task.boardId }, select: { type: true, campaignId: true } });
  const isSpace = board?.type === "SPACE" && !!board.campaignId;
  // A shared board assigns to its own members.
  if (!board || (!isSpace && board.type !== "CUSTOM")) return { ok: false, message: "Assigning is for shared boards and spaces." };
  const members = isSpace
    ? await prisma.campaignMember.findMany({ where: { campaignId: board.campaignId!, userId: { in: userIds } }, select: { userId: true } })
    : await prisma.boardMember.findMany({ where: { boardId: gate.task.boardId, userId: { in: userIds } }, select: { userId: true } });
  const ok = new Set(members.map((m) => m.userId));
  const ids = Array.from(new Set(userIds)).filter((id) => ok.has(id)).slice(0, 20);
  // Empty, not null, once someone has cleared it: null means never set.
  await prisma.task.update({ where: { id: taskId }, data: { assignedTo: ids.join(",") } });
  const names = await namesByIds(ids);
  await logBoard(gate.task.boardId, actor, ids.length
    ? `assigned ${q(gate.task.title)} to ${ids.map((id) => names.get(id)).filter(Boolean).join(", ")}`
    : `cleared who ${q(gate.task.title)} is assigned to`, taskId);
  revalidatePath("/sheets");
  revalidatePath("/kanban");
  return { ok: true };
}

/** Add task, aimed at a space: onto that space's Board, as a weekly goal or a task. */
export async function addToSpaceAction(campaignId: string, input: { title: string; description?: string; start?: string; end?: string; kind: "TASK" | "GOAL" }): Promise<Result> {
  const actor = await requireUser();
  if (!(await isCampaignManager(actor.id, actor.role, campaignId))) return { ok: false, message: "You don’t have access to this space." };
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { id: true, name: true } });
  if (!campaign) return { ok: false, message: "Space not found." };
  const board = await ensureSpaceBoard(campaign);
  const t = (input.title || "").trim();
  if (!t) return { ok: false, message: "Enter a name." };
  if (t.length > 300) return { ok: false, message: "That name is too long." };
  const start = input.start && /^\d{4}-\d{2}-\d{2}$/.test(input.start) ? input.start : "";
  const end = input.end && /^\d{4}-\d{2}-\d{2}$/.test(input.end) ? input.end : "";
  if (!start && !end) return { ok: false, message: "Pick a start date or an end date." };
  const description = input.description?.trim().slice(0, 2000) || undefined;
  if (input.kind === "GOAL") {
    return addWeeklyGoalAction(board.id, t, { deadline: end || undefined, startDate: start || undefined, weekOf: end || start, description, campaignId, priorityId: "prio-normal" });
  }
  const last = await prisma.task.findFirst({ where: { boardId: board.id, status: "NOT_STARTED" }, orderBy: { order: "desc" }, select: { order: true } });
  const deadline = end ? parseISODate(end) : null;
  await prisma.task.create({
    data: {
      boardId: board.id, title: t, description: description ?? null, status: "NOT_STARTED",
      priorityId: await priorityOrNull("prio-normal"), deadline, startDate: start ? parseISODate(start) : null,
      order: (last?.order ?? 0) + 1, createdById: actor.id,
    },
  });
  await logBoard(board.id, actor, `added task ${q(t)}${deadline ? `, due ${fmtDate(deadline)}` : ""}`);
  revalidatePath("/sheets");
  return { ok: true };
}

export async function moveTaskAction(taskId: string, status: string): Promise<Result> {
  const actor = await requireUser();
  const st = normalizeStatus(status);
  if (!st) return { ok: false, message: "Unknown column." };
  const gate = await taskEditAccess(actor, taskId);
  if (!gate.ok) return gate;
  if (gate.task.isWeeklyGoal) await touchWeeklyGoalDigest(gate.task.boardId, actor.id);

  const last = await prisma.task.findFirst({
    where: { boardId: gate.task.boardId, status: st },
    orderBy: { order: "desc" },
    select: { order: true },
  });
  await prisma.task.update({
    where: { id: taskId },
    // A plain state change drops any custom weekly-goal status.
    data: { status: st, order: (last?.order ?? 0) + 1, goalStatusId: null },
  });
  await logBoard(gate.task.boardId, actor, `moved ${q(gate.task.title)} to ${LOG_STATE[st] ?? st}`, taskId);
  revalidatePath("/kanban");
  return { ok: true };
}

/** Set a goal's or task's status from its shared list; its state follows the status. */
export async function setGoalStatusAction(taskId: string, statusId: string): Promise<Result> {
  const actor = await requireUser();
  const gate = await taskEditAccess(actor, taskId);
  if (!gate.ok) return gate;
  const s = await prisma.goalStatus.findUnique({ where: { id: statusId } });
  const st = s ? normalizeStatus(s.category) : null;
  if (!s || !st) return { ok: false, message: "That status no longer exists." };
  // Goals pick from the goal list, tasks from the task list.
  if (s.scope !== (gate.task.isWeeklyGoal ? "GOAL" : "TASK")) return { ok: false, message: "That status belongs to the other list." };
  if (gate.task.isWeeklyGoal) await touchWeeklyGoalDigest(gate.task.boardId, actor.id);
  await prisma.task.update({ where: { id: taskId }, data: { status: st, goalStatusId: s.id } });
  await logBoard(gate.task.boardId, actor, `set ${q(gate.task.title)} to ${s.label}`, taskId);
  revalidatePath("/kanban");
  return { ok: true };
}

/**
 * Save one shared status list (weekly goals or tasks) in one go: renames,
 * colours, what each counts as, new ones (no id) and removals. Changes show on
 * every Board. Built-in statuses can be renamed and recoloured, never removed or re-counted.
 */
export async function saveStatusListAction(
  scope: "GOAL" | "TASK" | "PRIORITY",
  list: { id?: string; label: string; tone: string; category: string; deleted?: boolean }[]
): Promise<Result> {
  const actor = await requireUser();
  if (scope !== "GOAL" && scope !== "TASK" && scope !== "PRIORITY") return { ok: false, message: "Unknown list." };
  // Priorities don't count towards anything; they all sit under one state.
  if (scope === "PRIORITY") list = list.map((i) => ({ ...i, category: "NOT_STARTED" }));
  if (!canEditStatusList(actor, scope)) return { ok: false, message: "You can't edit these statuses." };
  const TONES = ["green", "red", "amber", "orange", "blue", "teal", "purple", "grey"];

  for (const item of list) {
    if (item.deleted) continue;
    const label = (item.label || "").trim();
    if (!label) return { ok: false, message: "Every status needs a name." };
    if (label.length > 40) return { ok: false, message: "Keep status names under 40 characters." };
    if (!normalizeStatus(item.category)) return { ok: false, message: "Pick what each status counts as." };
    if (!TONES.includes(item.tone)) return { ok: false, message: "Pick a colour for each status." };
  }
  // First edit before the seed ran: lay down the built-ins so ids line up.
  if ((await prisma.goalStatus.count({ where: { scope } })) === 0) {
    await prisma.goalStatus.createMany({
      data: GOAL_STATUS_BUILTINS.filter((b) => b.scope === scope).map((b) => ({ ...b, builtIn: true })),
      skipDuplicates: true,
    });
  }
  const byId = new Map((await prisma.goalStatus.findMany({ where: { scope } })).map((st) => [st.id, st]));

  let order = 0;
  for (const item of list) {
    const row = item.id ? byId.get(item.id) : undefined;
    if (item.id && !row) continue; // not in this list
    if (item.deleted) {
      // Items on a removed status fall back to the built-in for their state
      // (a removed priority to Normal). Built-ins stay, but for priorities only Normal does.
      const keep = scope === "PRIORITY" ? row?.id === "prio-normal" : row?.builtIn;
      if (row && !keep) await prisma.goalStatus.delete({ where: { id: row.id } });
      continue;
    }
    const label = item.label.trim();
    if (row) {
      const category = row.builtIn ? row.category : item.category;
      await prisma.goalStatus.update({ where: { id: row.id }, data: { label, tone: item.tone, category, order } });
      // Re-counting a custom status moves its items with it.
      if (category !== row.category) await prisma.task.updateMany({ where: { goalStatusId: row.id }, data: { status: category } });
    } else {
      await prisma.goalStatus.create({ data: { scope, label, tone: item.tone, category: item.category, order } });
    }
    order += 1;
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Goal statuses: Team Weekly Goals access. Task statuses and priorities: that or "View team boards". */
function canEditStatusList(actor: { role: string; permissions: string[] }, scope: "GOAL" | "TASK" | "PRIORITY"): boolean {
  if (canManageWeeklyGoals(actor)) return true;
  return scope !== "GOAL" && actor.permissions.includes("kanban.view_team");
}

/** Set a goal's or task's priority from the shared list. */
export async function setTaskPriorityAction(taskId: string, priorityId: string): Promise<Result> {
  const actor = await requireUser();
  const gate = await taskEditAccess(actor, taskId);
  if (!gate.ok) return gate;
  const p = await prisma.goalStatus.findFirst({ where: { id: priorityId, scope: "PRIORITY" } });
  if (!p) return { ok: false, message: "That priority no longer exists." };
  await prisma.task.update({ where: { id: taskId }, data: { priorityId: p.id } });
  await logBoard(gate.task.boardId, actor, `set the priority of ${q(gate.task.title)} to ${p.label}`, taskId);
  revalidatePath("/kanban");
  return { ok: true };
}

/** Turn a task into a weekly goal on the same Board, or a weekly goal back into a task. */
export async function setTaskIsGoalAction(taskId: string, toGoal: boolean): Promise<Result> {
  const actor = await requireUser();
  const gate = await taskEditAccess(actor, taskId);
  if (!gate.ok) return gate;
  const task = await prisma.task.findUnique({ where: { id: taskId }, select: { boardId: true, deadline: true, isWeeklyGoal: true, board: { select: { type: true } } } });
  if (!task) return { ok: false, message: "Task not found." };
  // Only a person's own Board has a Weekly goals half.
  if (toGoal && task.board.type !== "DEFAULT") return { ok: false, message: "Only tasks on a person's Board can become weekly goals." };
  if (task.isWeeklyGoal === toGoal) return { ok: true };

  const last = await prisma.task.findFirst({
    where: { boardId: task.boardId, isWeeklyGoal: toGoal },
    orderBy: { order: "desc" },
    select: { order: true },
  });
  // A goal needs a week: its deadline's, or this week (India time) without one.
  const todayIST = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  const weekOf = _weekMonday(task.deadline ? task.deadline.toISOString().slice(0, 10) : todayIST);
  await touchWeeklyGoalDigest(task.boardId, actor.id);
  await prisma.task.update({
    where: { id: taskId },
    data: {
      isWeeklyGoal: toGoal,
      goalStatusId: null,
      order: (last?.order ?? 0) + 1,
      ...(toGoal ? { weekOf } : {}),
    },
  });
  await logBoard(task.boardId, actor, `made ${q(gate.task.title)} a ${toGoal ? "weekly goal" : "task"}`, taskId);
  revalidatePath("/kanban");
  revalidatePath("/dashboard");
  return { ok: true };
}

// ==========================================
// 5a-extra. Reorder tasks within a status group
// ==========================================

export async function reorderTasksAction(boardId: string, orderedIds: string[]): Promise<Result> {
  const actor = await requireUser();
  const access = await getBoardAccess(actor, boardId);
  if (!access) return { ok: false, message: "You can't edit this board." };
  // Weekly Goals access may only reorder weekly goals, and only on staff boards.
  const weeklyOnly = !access.canEdit && canManageWeeklyGoals(actor) && isStaffPersonalBoard(access.board);
  if (!access.canEdit && !weeklyOnly) return { ok: false, message: "You can't edit this board." };

  // Scoped to this board, so ids from elsewhere can't be reordered through it.
  await prisma.$transaction(
    orderedIds.map((id, i) =>
      prisma.task.updateMany({ where: { id, boardId, ...(weeklyOnly ? { isWeeklyGoal: true } : {}) }, data: { order: i } })
    )
  );
  revalidatePath("/kanban");
  return { ok: true };
}

export async function setTaskProbabilityAction(taskId: string, probability: number): Promise<Result> {
  const actor = await requireUser();
  const gate = await taskEditAccess(actor, taskId);
  if (!gate.ok) return gate;
  if (gate.task.isWeeklyGoal) await touchWeeklyGoalDigest(gate.task.boardId, actor.id);

  const p = clampProbability(probability);
  await prisma.task.update({ where: { id: taskId }, data: { probability: p } });
  await logBoard(gate.task.boardId, actor, `set the probability of ${q(gate.task.title)} to ${p}`, taskId);
  revalidatePath("/kanban");
  return { ok: true };
}

// ==========================================
// 5b. Dashboard - assign a task to people's boards
// ==========================================

/** How an actor reads in a notification someone else will see. */
const actorLabel = (a: { name?: string | null; email?: string | null }) =>
  a.name?.trim() || a.email || "Someone";

const assignTaskSchema = z.object({
  title: z.string().trim().min(1, "Give the task a name.").max(300),
  description: z.string().trim().max(2000).optional(),
  deadline: z.string().trim().optional(), // "YYYY-MM-DD" or ""
  startDate: z.string().trim().optional(), // "YYYY-MM-DD" or ""
  ownerIds: z.array(z.string()).default([]),
  // Required: a plain task, or a weekly goal for this week (or the deadline's).
  kind: z.enum(["TASK", "GOAL"], { message: "Choose Task or Weekly goal." }),
});
export type AssignTaskInput = z.infer<typeof assignTaskSchema>;

/**
 * One task, dropped onto every selected person's personal Kanban board.
 *
 * Tasks and goals are deliberately separate on the Dashboard: this only ever
 * touches boards. Filing work into a space is "Add Goal", which goes through
 * createGoalAction so a goal raised here is identical to one raised in the
 * space itself.
 */
export async function assignTaskAction(
  input: AssignTaskInput
): Promise<{ ok: false; message: string } | { ok: true; message: string }> {
  const actor = await requireUser();
  if (actor.userType === "EXTERNAL") {
    return { ok: false, message: "External logins don’t have a dashboard." };
  }

  const parsed = assignTaskSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;

  const ownerIds = Array.from(new Set(d.ownerIds.filter(Boolean)));
  if (ownerIds.length === 0) {
    return { ok: false, message: "Choose at least one owner - otherwise the task has nowhere to go." };
  }

  const deadline = d.deadline ? parseISODate(d.deadline) : null;
  const startDate = d.startDate ? parseISODate(d.startDate) : null;
  const description = d.description?.trim() || null;

  // Owners must be real, active staff. External logins have no personal board,
  // and the Super Admin isn't an assignee - matching the dropdown, so a crafted
  // request can't reach further than the form offers.
  const owners = await prisma.user.findMany({
    where: {
      id: { in: ownerIds },
      status: "ACTIVE",
      userType: "EMPLOYEE",
      role: { name: { not: "SUPER_ADMIN" } },
    },
    select: { id: true, name: true, email: true },
  });
  if (owners.length !== ownerIds.length) {
    return { ok: false, message: "One of those people can’t be given a task." };
  }
  const isGoal = d.kind === "GOAL";
  // Weekly goals for other people need the same access as on their Board.
  // Managers can add them for the people they manage.
  if (isGoal && !canManageWeeklyGoals(actor) && !actor.permissions.includes("kanban.view_team")) {
    for (const o of owners) {
      if (o.id === actor.id) continue;
      const ok = await isManagerOf(actor.id, o.id);
      if (!ok) return { ok: false, message: "You can add weekly goals only for yourself and the people you manage." };
    }
  }
  // A goal's week: its deadline's, or this week (India time).
  const todayIST = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  const weekOf = isGoal ? _weekMonday(d.deadline || todayIST) : null;

  for (const owner of owners) {
    const board = await ensureDefaultBoard(owner);
    const last = await prisma.task.findFirst({
      where: isGoal ? { boardId: board.id, isWeeklyGoal: true } : { boardId: board.id, status: "NOT_STARTED" },
      orderBy: { order: "desc" },
      select: { order: true },
    });
    // Goals for someone else go out in the 5-minute weekly-goal digest.
    if (isGoal) await touchWeeklyGoalDigest(board.id, actor.id);
    await prisma.task.create({
      data: {
        boardId: board.id,
        title: d.title,
        description,
        deadline,
        status: "NOT_STARTED",
        order: (last?.order ?? 0) + 1,
        createdById: actor.id,
        ...(isGoal ? { isWeeklyGoal: true, weekOf } : {}),
        ...(startDate ? { startDate } : {}),
      },
    });
    await logBoard(board.id, actor, `added ${isGoal ? "weekly goal" : "task"} ${q(d.title)}${deadline ? `, due ${fmtDate(deadline)}` : ""}`);
  }

  if (isGoal) {
    await audit({
      actorId: actor.id, actorEmail: actor.email, action: "dashboard.goal_assign", target: d.title,
      meta: { owners: owners.length },
    });
    revalidatePath("/kanban");
    revalidatePath("/dashboard");
    return { ok: true, message: `Weekly goal added to ${owners.length} board(s).` };
  }

  const told = owners.filter((o) => o.id !== actor.id);
  await notify(
    told.map((o) => o.id),
    `${actorLabel(actor)} assigned a task to you: “${d.title}”`,
    { href: "/kanban", exceptUserId: actor.id }
  );
  await Promise.all(
    told.map((o) =>
      sendTaskAssignedEmail({
        to: o.email,
        recipientName: o.name,
        actorName: actorLabel(actor),
        title: d.title,
        description,
        deadline: deadline ? fmtDate(deadline) : null,
      })
    )
  );

  await audit({
    actorId: actor.id, actorEmail: actor.email, action: "dashboard.task_assign", target: d.title,
    meta: { owners: owners.length },
  });
  revalidatePath("/kanban");
  revalidatePath("/dashboard");

  return { ok: true, message: `Task added to ${owners.length} board(s).` };
}


// ==========================================
// 5c. Tickets
// ==========================================

const TICKET_STATUSES = ["UNRESOLVED", "RESOLVED"] as const;

const ticketSchema = z.object({
  title: z.string().trim().min(1, "Give the ticket a name.").max(300),
  description: z.string().trim().max(2000).optional(),
  deadline: z.string().trim().optional(), // "YYYY-MM-DD" or ""
  // Required: a ticket nobody is on goes nowhere.
  assigneeIds: z.array(z.string()).min(1, "Pick at least one person."),
});
export type TicketInput = z.infer<typeof ticketSchema>;

/**
 * Who can see and work on a ticket: whoever raised it and whoever it's assigned
 * to - nobody else, Super Admins included. Every ticket action checks this.
 */
async function visibleTicket<S extends Prisma.TicketSelect>(id: string, actorId: string, select: S) {
  return prisma.ticket.findFirst({ where: { id, ...ticketVisibleWhere(actorId) }, select });
}

/** Active internal staff a ticket can be given to - the same people "Add task" offers. */
const assignableWhere = { status: "ACTIVE", userType: "EMPLOYEE", role: { name: { not: "SUPER_ADMIN" } } } as const;

/**
 * Put people on a ticket: a TicketAssignee row each, a card on their personal
 * board (mirroring the ticket's status), a notification and an email. The audit
 * entry records who added whom, which the ticket's history reads back.
 * Returns how many were actually added (people already on it are skipped).
 */
async function addPeopleToTicket(
  ticket: { id: string; title: string; description: string | null; deadline: Date | null; status: string; raisedById: string },
  userIds: string[],
  actor: { id: string; name?: string | null; email?: string | null }
): Promise<number> {
  const wanted = [...new Set(userIds)].filter(Boolean).slice(0, 50);
  if (wanted.length === 0) return 0;
  const already = await prisma.ticketAssignee.findMany({ where: { ticketId: ticket.id, userId: { in: wanted } }, select: { userId: true } });
  const skip = new Set(already.map((a) => a.userId));
  const people = await prisma.user.findMany({
    where: { id: { in: wanted.filter((u) => !skip.has(u)) }, ...assignableWhere },
    select: { id: true, name: true, email: true },
  });
  if (people.length === 0) return 0;

  await prisma.ticketAssignee.createMany({ data: people.map((p) => ({ ticketId: ticket.id, userId: p.id })), skipDuplicates: true });

  // One card per person on their own board, as the ticket backfill does.
  for (const p of people) {
    const board = await ensureDefaultBoard(p);
    if (await prisma.task.findFirst({ where: { boardId: board.id, ticketId: ticket.id }, select: { id: true } })) continue;
    const last = await prisma.task.findFirst({ where: { boardId: board.id, status: "NOT_STARTED" }, orderBy: { order: "desc" }, select: { order: true } });
    await prisma.task.create({
      data: {
        boardId: board.id, ticketId: ticket.id, title: ticket.title, description: ticket.description, deadline: ticket.deadline,
        status: ticket.status === "RESOLVED" ? "COMPLETE" : "NOT_STARTED", createdById: ticket.raisedById, order: (last?.order ?? 0) + 1,
      },
    });
  }

  const label = (u: { name: string | null; email: string }) => u.name?.trim() || u.email;
  await audit({
    actorId: actor.id, actorEmail: actor.email ?? null, action: "ticket.assign", target: ticket.id,
    meta: { title: ticket.title, userIds: people.map((p) => p.id), names: people.map(label), by: actorLabel(actor) },
  });

  const everyone = (await prisma.ticketAssignee.findMany({ where: { ticketId: ticket.id }, select: { user: { select: { name: true, email: true } } } }))
    .map((a) => label(a.user)).join(", ");
  after(async () => {
    await notify(people.map((p) => p.id), `${actorLabel(actor)} assigned a ticket to you: “${ticket.title}”`, { href: "/tickets", exceptUserId: actor.id });
    for (const p of people) {
      if (p.id === actor.id) continue;
      try {
        await sendTicketAssignedEmail({
          to: p.email, recipientName: p.name, actorName: actorLabel(actor), title: ticket.title, assignees: everyone,
          description: ticket.description, deadline: ticket.deadline ? fmtDate(ticket.deadline) : null,
        });
      } catch (err) {
        console.error("[tickets] assigned email failed", err);
      }
    }
  });
  revalidatePath("/kanban");
  return people.length;
}

export async function createTicketAction(input: TicketInput): Promise<Result> {
  // Anyone on staff can raise a ticket, and give it to one or more people. Only
  // they and the raiser see it.
  const actor = await requireUser();
  if (actor.userType === "EXTERNAL") return { ok: false, message: "External logins can’t raise tickets." };
  const parsed = ticketSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;

  const deadline = d.deadline ? parseISODate(d.deadline) : null;
  const description = d.description?.trim() || null;

  // At least one of the picked people must be someone a ticket can go to.
  const assignable = await prisma.user.count({ where: { id: { in: d.assigneeIds }, ...assignableWhere } });
  if (assignable === 0) return { ok: false, message: "Pick at least one person." };

  const ticket = await prisma.ticket.create({
    data: { title: d.title, description, deadline, raisedById: actor.id },
    select: { id: true, title: true, description: true, deadline: true, status: true, raisedById: true },
  });
  await addPeopleToTicket(ticket, d.assigneeIds, actor);

  await audit({ actorId: actor.id, actorEmail: actor.email, action: "ticket.create", target: d.title });
  revalidatePath("/tickets");
  return { ok: true };
}

/** Add people to a ticket later - anyone who can see it. They see its whole history. */
export async function addTicketAssigneesAction(ticketId: string, userIds: string[]): Promise<Result> {
  const actor = await requireUser();
  if (actor.userType === "EXTERNAL") return { ok: false, message: "External logins can’t change tickets." };
  if (!Array.isArray(userIds) || userIds.some((u) => typeof u !== "string")) return { ok: false, message: "Pick people to add." };
  const ticket = await visibleTicket(ticketId, actor.id, { id: true, title: true, description: true, deadline: true, status: true, raisedById: true });
  if (!ticket) return { ok: false, message: "Ticket not found." };
  const added = await addPeopleToTicket(ticket, userIds, actor);
  if (added === 0) return { ok: false, message: "Those people are already on this ticket." };
  revalidatePath("/tickets");
  return { ok: true };
}

/**
 * Resolve or reopen a ticket - whoever raised it, or whoever it's assigned to.
 * Both sides are told either way; only closing carries a resolution note.
 */
export async function setTicketStatusAction(
  id: string,
  status: string,
  resolution?: string
): Promise<Result> {
  const actor = await requireUser();
  if (!(TICKET_STATUSES as readonly string[]).includes(status)) {
    return { ok: false, message: "Unknown status." };
  }
  const ticket = await visibleTicket(id, actor.id, {
    raisedById: true,
    title: true,
    status: true,
    raisedBy: { select: { name: true, email: true } },
    assignees: { select: { userId: true, user: { select: { name: true, email: true } } } },
  });
  if (!ticket) return { ok: false, message: "Ticket not found." };

  const closing = status === "RESOLVED" && ticket.status !== "RESOLVED";
  const reopening = status === "UNRESOLVED" && ticket.status === "RESOLVED";

  // Closing a ticket without saying what was done leaves nothing behind for
  // whoever raised it, so the note is required rather than offered.
  const note = (resolution || "").trim().slice(0, 2000);
  if (closing && !note) {
    return { ok: false, message: "Say how the ticket was resolved before closing it." };
  }

  await prisma.ticket.update({
    where: { id },
    data: {
      status,
      // A resolution for a ticket that's open again isn't one.
      ...(closing ? { resolution: note } : reopening ? { resolution: null } : {}),
    },
  });
  // Keep the assignees' board cards in step with the ticket.
  if (closing || reopening) {
    await prisma.task.updateMany({ where: { ticketId: id }, data: { status: closing ? "COMPLETE" : "NOT_STARTED" } });
    revalidatePath("/kanban");
  }

  if (closing || reopening) {
    const label = (u: { name: string | null; email: string }) => u.name?.trim() || u.email;
    const assigneeNames = ticket.assignees.map((a) => label(a.user)).join(", ");

    // The raiser and everyone it's on - deduplicated, and never the person who
    // just did it.
    const seen = new Set<string>();
    const recipients = [
      { id: ticket.raisedById, ...ticket.raisedBy },
      ...ticket.assignees.map((a) => ({ id: a.userId, ...a.user })),
    ].filter((r) => r.id !== actor.id && !seen.has(r.id) && seen.add(r.id));

    await notify(
      recipients.map((r) => r.id),
      `${actorLabel(actor)} ${closing ? "closed" : "reopened"} a ticket: “${ticket.title}”`,
      { href: "/tickets", exceptUserId: actor.id }
    );
    await Promise.all(
      recipients.map((r) =>
        closing
          ? sendTicketClosedEmail({
              to: r.email,
              recipientName: r.name,
              actorName: actorLabel(actor),
              title: ticket.title,
              raisedBy: label(ticket.raisedBy),
              assignees: assigneeNames,
              resolution: note,
            })
          : sendTicketReopenedEmail({
              to: r.email,
              recipientName: r.name,
              actorName: actorLabel(actor),
              title: ticket.title,
              raisedBy: label(ticket.raisedBy),
              assignees: assigneeNames,
            })
      )
    );
  }

  await audit({ actorId: actor.id, actorEmail: actor.email, action: "ticket.status", target: id, meta: { status } });
  revalidatePath("/tickets");
  return { ok: true };
}

export type TicketCommentResult =
  | { ok: true }
  | { ok: false; message?: string; /** Mentioned people not on the ticket: ask before adding them. */ needsAdd?: { id: string; name: string }[] };

/**
 * Comment on a ticket - its raiser or anyone it's assigned to. The others are
 * notified. `mentionIds` are the people @mentioned in the body; anyone among
 * them not on the ticket yet is only added when `addMentioned` is set (the
 * poster confirmed it), otherwise nothing is posted and they're returned.
 */
export async function addTicketCommentAction(
  ticketId: string,
  body: string,
  mentionIds: string[] = [],
  addMentioned = false
): Promise<TicketCommentResult> {
  const actor = await requireUser();
  if (actor.userType === "EXTERNAL") return { ok: false, message: "External logins can’t change tickets." };
  const text = (body || "").trim().slice(0, 4000);
  if (!text) return { ok: false, message: "Write something first." };
  const ticket = await visibleTicket(ticketId, actor.id, {
    id: true, title: true, description: true, deadline: true, status: true, raisedById: true, assignedToId: true,
    raisedBy: { select: { name: true, email: true } },
    assignees: { select: { userId: true, user: { select: { name: true, email: true } } } },
  });
  if (!ticket) return { ok: false, message: "Ticket not found." };

  const label = (u: { name: string | null; email: string }) => u.name?.trim() || u.email;
  // Who's on it already, by id -> the name a mention of them reads as.
  const onTicket = new Map<string, string>([[ticket.raisedById, label(ticket.raisedBy)]]);
  for (const a of ticket.assignees) onTicket.set(a.userId, label(a.user));
  const ids = [...new Set((Array.isArray(mentionIds) ? mentionIds : []).filter((x) => typeof x === "string" && x))].slice(0, 30);
  const outside = ids.filter((id) => !onTicket.has(id) && id !== ticket.assignedToId);
  const outsiders = outside.length
    ? await prisma.user.findMany({ where: { id: { in: outside }, ...assignableWhere }, select: { id: true, name: true, email: true } })
    : [];
  // A mention only counts when "@Name" is really in the text.
  const named = (name: string) => text.includes(`@${name}`);
  const newcomers = outsiders.map((u) => ({ id: u.id, name: label(u) })).filter((u) => named(u.name));
  if (newcomers.length && !addMentioned) return { ok: false, needsAdd: newcomers };

  if (newcomers.length) {
    await addPeopleToTicket(ticket, newcomers.map((u) => u.id), actor);
    for (const u of newcomers) onTicket.set(u.id, u.name);
  }
  const mentions = ids
    .filter((id) => onTicket.has(id) && id !== actor.id && named(onTicket.get(id)!))
    .map((id) => ({ id, name: onTicket.get(id)! }));

  await prisma.ticketComment.create({
    data: { ticketId, authorId: actor.id, authorName: actorLabel(actor), body: text, mentions: mentions.length ? mentions : undefined },
  });
  const mentioned = new Set(mentions.map((m) => m.id));
  const href = `/tickets?focus=${ticketId}`;
  if (mentions.length) {
    await notify([...mentioned], `${actorLabel(actor)} mentioned you on a ticket: “${ticket.title}”`, { href, exceptUserId: actor.id });
  }
  // Everyone else on the ticket hears about it - the raiser and its assignees.
  await notify(
    [ticket.raisedById, ...ticket.assignees.map((a) => a.userId)].filter((id) => !mentioned.has(id)),
    `${actorLabel(actor)} commented on a ticket: “${ticket.title}”`,
    { href: "/tickets", exceptUserId: actor.id }
  );
  revalidatePath("/tickets");
  return { ok: true };
}

/** Remove a ticket - only whoever raised it. Assignees can see and resolve, not delete. */
export async function deleteTicketAction(id: string): Promise<Result> {
  const actor = await requireUser();
  const ticket = await visibleTicket(id, actor.id, { raisedById: true, title: true });
  if (!ticket) return { ok: false, message: "Ticket not found." };

  if (ticket.raisedById !== actor.id) {
    return { ok: false, message: "Only whoever raised this ticket can delete it." };
  }

  // Soft delete: hidden everywhere (ticketVisibleWhere), kept in the database.
  await prisma.ticket.update({ where: { id }, data: { deletedAt: new Date(), deletedById: actor.id } });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "ticket.delete", target: ticket.title, meta: { ticketId: id } });
  revalidatePath("/tickets");
  return { ok: true };
}


// ==========================================
// 6. Campaign Goals & External notes
// ==========================================

const goalSchema = z.object({
  title: z.string().trim().min(1, "Give the goal a title.").max(120),
  description: z.string().trim().max(600).optional(),
  owner: z.string().trim().max(80).optional(),
  format: z.enum(["NUMBER", "PERCENT", "CHECK"]),
  unit: z.string().trim().max(24).optional(),
  target: z.coerce.number().positive("Target must be greater than 0.").max(2_000_000_000),
  deadline: z.string().trim().optional(), // "YYYY-MM-DD" or ""
});
export type GoalInput = z.infer<typeof goalSchema>;

// PERCENT goals always run 0–100; CHECK goals are 0/1. NUMBER uses the given target.
function targetFor(format: string, given: number): number {
  if (format === "PERCENT") return 100;
  if (format === "CHECK") return 1;
  return Math.max(1, given);
}

export async function createGoalAction(campaignId: string, input: GoalInput): Promise<Result> {
  const actor = await requireUser();
  if (!(await isCampaignManager(actor.id, actor.role, campaignId))) {
    return { ok: false, message: "You don’t have access to this space." };
  }
  const parsed = goalSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  const deadline = d.deadline ? parseISODate(d.deadline) : null;

  const last = await prisma.goal.findFirst({ where: { campaignId }, orderBy: { order: "desc" }, select: { order: true } });
  await prisma.goal.create({
    data: {
      campaignId,
      title: d.title,
      description: d.description?.trim() || null,
      owner: d.owner?.trim() || null,
      format: d.format,
      unit: d.format === "NUMBER" ? d.unit?.trim() || null : null,
      target: targetFor(d.format, d.target),
      current: 0,
      deadline: deadline ?? undefined,
      order: (last?.order ?? 0) + 1,
      createdById: actor.id,
    },
  });
  await notifyGoalOwner(actor, campaignId, d.owner, d.title, { description: d.description?.trim() || null, deadline });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "goal.create", target: d.title });
  revalidatePath("/sheets");
  revalidatePath("/dashboard");
  return { ok: true };
}

/**
 * Tell whoever a goal was put in the name of. Goal.owner is one free-text
 * label, so several owners arrive as "Ann, Ben" - each is looked up and told
 * separately. Labels that match no account are skipped rather than guessed at.
 */
async function notifyGoalOwner(
  actor: { id: string; name?: string | null; email?: string | null },
  campaignId: string,
  ownerLabel: string | undefined,
  title: string,
  extra: { description?: string | null; deadline?: Date | null } = {}
): Promise<void> {
  const labels = splitOwners(ownerLabel);
  if (labels.length === 0) return;
  const owners = (await usersByLabels(labels)).filter((o) => o.id !== actor.id);
  if (owners.length === 0) return;

  const space = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { name: true } });
  const spaceName = space?.name ?? "a space";

  await notify(
    owners.map((o) => o.id),
    `${actorLabel(actor)} added a goal in ${spaceName} to you: “${title}”`,
    { href: `/sheets?c=${campaignId}`, exceptUserId: actor.id }
  );
  await Promise.all(
    owners.map((o) =>
      sendGoalAssignedEmail({
        to: o.email,
        recipientName: o.name,
        actorName: actorLabel(actor),
        title,
        spaceName,
        campaignId,
        description: extra.description ?? null,
        deadline: extra.deadline ? fmtDate(extra.deadline) : null,
      })
    )
  );
}

export async function updateGoalAction(goalId: string, input: GoalInput): Promise<Result> {
  const actor = await requireUser();
  const goal = await prisma.goal.findUnique({ where: { id: goalId } });
  if (!goal) return { ok: false, message: "Goal not found." };
  if (!(await isCampaignManager(actor.id, actor.role, goal.campaignId))) {
    return { ok: false, message: "You don’t have access to this space." };
  }
  const parsed = goalSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  const deadline = d.deadline ? parseISODate(d.deadline) : null;
  const newTarget = targetFor(d.format, d.target);

  await prisma.goal.update({
    where: { id: goalId },
    data: {
      title: d.title,
      description: d.description?.trim() || null,
      owner: d.owner?.trim() || null,
      format: d.format,
      unit: d.format === "NUMBER" ? d.unit?.trim() || null : null,
      target: newTarget,
      // Keep progress sane if the format/target changed (e.g. switched to CHECK).
      current: Math.min(goal.current, newTarget),
      deadline: deadline,
    },
  });
  // Handing an existing goal to someone new is an assignment too - otherwise
  // they'd only find out by stumbling across it.
  if ((d.owner?.trim() || null) !== goal.owner) {
    await notifyGoalOwner(actor, goal.campaignId, d.owner, d.title, { description: d.description?.trim() || null, deadline });
  }
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "goal.update", target: d.title });
  revalidatePath("/sheets");
  revalidatePath("/dashboard");
  return { ok: true };
}

export async function deleteGoalAction(goalId: string): Promise<Result> {
  const actor = await requireUser();
  const goal = await prisma.goal.findUnique({ where: { id: goalId } });
  if (!goal) return { ok: false, message: "Goal not found." };
  if (!(await isCampaignManager(actor.id, actor.role, goal.campaignId))) {
    return { ok: false, message: "You don’t have access to this space." };
  }
  await prisma.goal.delete({ where: { id: goalId } }); // cascades updates
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "goal.delete", target: goal.title });
  revalidatePath("/sheets");
  revalidatePath("/dashboard");
  return { ok: true };
}

/**
 * Star or unstar a goal. Shared: the star belongs to the goal, so everyone with
 * access to the space sees it, and anyone in that space can set or clear it.
 */
export async function toggleGoalStarAction(goalId: string): Promise<Result> {
  const actor = await requireUser();
  const goal = await prisma.goal.findUnique({ where: { id: goalId }, select: { campaignId: true, starred: true } });
  if (!goal) return { ok: false, message: "Goal not found." };
  if (!(await isCampaignManager(actor.id, actor.role, goal.campaignId))) {
    return { ok: false, message: "You don’t have access to this space." };
  }

  await prisma.goal.update({ where: { id: goalId }, data: { starred: !goal.starred } });
  await audit({
    actorId: actor.id, actorEmail: actor.email,
    action: goal.starred ? "goal.unstar" : "goal.star", target: goalId,
  });

  revalidatePath("/sheets");
  revalidatePath("/sheets/goals");
  revalidatePath("/dashboard");
  return { ok: true };
}

/**
 * Edit one goal from the list: which space it belongs to, who owns it, when
 * it's due. Each field is optional so a single cell can be changed without the
 * others being sent and silently overwritten.
 *
 * Moving a goal needs access to BOTH spaces - the one it's leaving and the one
 * it's joining. Otherwise a member of one space could push work into another
 * they can't see.
 */
/**
 * Create a goal from the blank row in the table.
 *
 * Done/not-done unless told otherwise, since most things jotted down are simply
 * finished or not.
 */
export async function createGoalInlineAction(input: {
  campaignId: string;
  title: string;
  description?: string;
  owner?: string;
  deadline?: string;
  commitment?: string;
  starred?: boolean;
  format?: string;
  target?: number;
}): Promise<{ ok: false; message: string } | { ok: true }> {
  const actor = await requireUser();
  if (!input.campaignId) return { ok: false, message: "Choose a space." };
  if (!(await isCampaignManager(actor.id, actor.role, input.campaignId))) {
    return { ok: false, message: "You don’t have access to that space." };
  }

  const title = (input.title || "").trim();
  if (!title) return { ok: false, message: "Give the goal a title." };

  const commitment =
    input.commitment && (GOAL_COMMITMENTS as readonly string[]).includes(input.commitment)
      ? input.commitment
      : "COMMITTED";

  const format = ["NUMBER", "PERCENT", "CHECK"].includes(input.format ?? "") ? input.format! : "CHECK";
  const deadline = input.deadline?.trim() ? parseISODate(input.deadline.trim()) : null;

  const last = await prisma.goal.findFirst({
    where: { campaignId: input.campaignId },
    orderBy: { order: "desc" },
    select: { order: true },
  });

  await prisma.goal.create({
    data: {
      campaignId: input.campaignId,
      title: title.slice(0, 120),
      description: input.description?.trim().slice(0, 600) || null,
      owner: input.owner?.trim() || null,
      format,
      target: targetFor(format, input.target ?? 1),
      current: 0,
      commitment,
      starred: !!input.starred,
      deadline,
      order: (last?.order ?? 0) + 1,
      createdById: actor.id,
    },
  });

  await notifyGoalOwner(actor, input.campaignId, input.owner, title);
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "goal.create", target: title });
  revalidatePath("/sheets");
  revalidatePath("/sheets/goals");
  revalidatePath("/dashboard");
  return { ok: true };
}

const GOAL_COMMITMENTS = ["COMMITTED", "NON_NEGOTIABLE"] as const;

export async function updateGoalRowAction(
  goalId: string,
  input: {
    campaignId?: string;
    owner?: string;
    deadline?: string;
    title?: string;
    description?: string;
    commitment?: string;
  }
): Promise<Result> {
  const actor = await requireUser();
  const goal = await prisma.goal.findUnique({
    where: { id: goalId },
    select: { campaignId: true, title: true, order: true },
  });
  if (!goal) return { ok: false, message: "Goal not found." };
  if (!(await isCampaignManager(actor.id, actor.role, goal.campaignId))) {
    return { ok: false, message: "You don’t have access to this space." };
  }

  const data: {
    campaignId?: string; owner?: string | null; deadline?: Date | null; order?: number;
    title?: string; description?: string | null; commitment?: string;
  } = {};

  if (input.campaignId && input.campaignId !== goal.campaignId) {
    if (!(await isCampaignManager(actor.id, actor.role, input.campaignId))) {
      return { ok: false, message: "You don’t have access to the space you’re moving it to." };
    }
    data.campaignId = input.campaignId;
    // Land it at the end of its new space rather than colliding with whatever
    // already holds its old position there.
    const last = await prisma.goal.findFirst({
      where: { campaignId: input.campaignId },
      orderBy: { order: "desc" },
      select: { order: true },
    });
    data.order = (last?.order ?? 0) + 1;
  }

  if (input.title !== undefined) {
    const t = input.title.trim();
    // A nameless goal is a row nobody can identify, so an empty title is
    // refused rather than saved.
    if (!t) return { ok: false, message: "Give the goal a title." };
    data.title = t.slice(0, 120);
  }
  if (input.description !== undefined) data.description = input.description.trim().slice(0, 600) || null;
  if (input.commitment !== undefined) {
    if (!(GOAL_COMMITMENTS as readonly string[]).includes(input.commitment)) {
      return { ok: false, message: "Unknown type." };
    }
    data.commitment = input.commitment;
  }
  if (input.owner !== undefined) data.owner = input.owner.trim() || null;
  if (input.deadline !== undefined) {
    data.deadline = input.deadline.trim() ? parseISODate(input.deadline.trim()) : null;
  }

  if (Object.keys(data).length === 0) return { ok: true };

  await prisma.goal.update({ where: { id: goalId }, data });

  // A goal handed to somebody new is an assignment, wherever it was done from.
  if (input.owner !== undefined) {
    await notifyGoalOwner(actor, data.campaignId ?? goal.campaignId, input.owner, goal.title);
  }

  await audit({
    actorId: actor.id, actorEmail: actor.email, action: "goal.row_update",
    target: data.title ?? goal.title,
  });
  revalidatePath("/sheets");
  revalidatePath("/sheets/goals");
  revalidatePath("/dashboard");
  return { ok: true };
}

/** The daily-progress action: set a goal's value and log who/when/from→to. */
export async function setGoalProgressAction(goalId: string, value: number, note?: string): Promise<Result> {
  const actor = await requireUser();
  const goal = await prisma.goal.findUnique({ where: { id: goalId } });
  if (!goal) return { ok: false, message: "Goal not found." };
  if (!(await isCampaignManager(actor.id, actor.role, goal.campaignId))) {
    return { ok: false, message: "You don’t have access to this space." };
  }
  let v = Number(value);
  if (!Number.isFinite(v)) return { ok: false, message: "Enter a valid number." };
  // Clamp: never below 0; CHECK/PERCENT have hard ceilings, NUMBER may overshoot.
  v = Math.max(0, v);
  if (goal.format === "CHECK") v = v >= 1 ? 1 : 0;
  if (goal.format === "PERCENT") v = Math.min(100, v);

  if (v === goal.current) return { ok: true }; // no-op

  const trimmedNote = (note || "").trim().slice(0, 300) || null;
  await prisma.$transaction([
    prisma.goal.update({ where: { id: goalId }, data: { current: v } }),
    prisma.goalUpdate.create({
      data: {
        goalId,
        actorId: actor.id,
        actorName: actor.name || actor.email || "Someone",
        fromValue: goal.current,
        toValue: v,
        note: trimmedNote,
      },
    }),
  ]);
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "goal.progress", target: goal.title, meta: { from: goal.current, to: v } });
  revalidatePath("/sheets");
  revalidatePath("/dashboard");
  return { ok: true };
}

/** Persist a new drag-and-drop order for a campaign's goals (by id sequence). */
export async function reorderGoalsAction(campaignId: string, orderedIds: string[]): Promise<Result> {
  const actor = await requireUser();
  if (!(await isCampaignManager(actor.id, actor.role, campaignId))) {
    return { ok: false, message: "You don’t have access to this space." };
  }
  const goals = await prisma.goal.findMany({ where: { campaignId }, select: { id: true } });
  // Only ids from this space - a crafted list can't reach further.
  const valid = new Set(goals.map((g) => g.id));
  const ids = orderedIds.filter((id) => valid.has(id));
  if (ids.length === 0) return { ok: true };
  await prisma.$transaction(ids.map((id, i) => prisma.goal.update({ where: { id }, data: { order: i } })));
  revalidatePath("/sheets");
  revalidatePath("/dashboard");
  return { ok: true };
}

export async function saveExternalNotesAction(campaignId: string, notes: string): Promise<Result> {
  const actor = await requireUser();
  if (!(await isCampaignManager(actor.id, actor.role, campaignId))) {
    return { ok: false, message: "You don’t have access to this space." };
  }
  // Stored as the rich editor's own JSON now, not plain text - the same
  // content reads far more characters per word of actual writing than plain
  // text did, so the cap moves with it (matching the Knowledge doc editor).
  const text = (notes || "").slice(0, 200_000);
  await prisma.campaign.update({
    where: { id: campaignId },
    data: {
      externalNotes: text,
      externalNotesUpdatedAt: new Date(),
      externalNotesByName: actor.name || actor.email || null,
    },
  });
  revalidatePath("/sheets");
  return { ok: true };
}

// ==========================================
// 9. Notifications
// ==========================================

/** Clear the unread badge. Only ever touches the caller's own notifications. */
export async function markNotificationsReadAction(): Promise<Result> {
  const actor = await requireUser();
  await prisma.notification.updateMany({
    where: { userId: actor.id, readAt: null },
    data: { readAt: new Date() },
  });
  return { ok: true };
}

/**
 * Dismiss one notification. Scoped to the caller in the same query as the id,
 * so someone else's notification can't be deleted by guessing at one.
 */
export async function deleteNotificationAction(id: string): Promise<Result> {
  const actor = await requireUser();
  await prisma.notification.deleteMany({ where: { id, userId: actor.id } });
  return { ok: true };
}

/** Empty the panel. Only the caller's own. */
export async function clearNotificationsAction(): Promise<Result> {
  const actor = await requireUser();
  await prisma.notification.deleteMany({ where: { userId: actor.id } });
  return { ok: true };
}

// ==========================================
// 10. Knowledge Base
// ==========================================

const DOC_ROLES = ["VIEW", "EDIT"] as const;
export type DocRole = (typeof DOC_ROLES)[number];
const DOC_ORG_LEVELS = ["NONE", "VIEW", "EDIT"] as const;
export type DocOrgAccess = (typeof DOC_ORG_LEVELS)[number];

const docSchema = z.object({
  title: z.string().trim().min(1, "Give the document a title.").max(200),
  content: z.string().max(400_000, "That document is too long to save."),
  excerpt: z.string().max(400).optional(),
});
export type DocInput = z.infer<typeof docSchema>;

export async function createDocAction(input: DocInput): Promise<{ ok: false; message: string } | { ok: true; id: string }> {
  const actor = await requireUser();
  if (!can(actor, "docs.manage")) return { ok: false, message: "You can’t create documents." };

  const parsed = docSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;

  const doc = await prisma.doc.create({
    data: {
      title: d.title,
      content: d.content,
      excerpt: d.excerpt?.trim() || null,
      createdById: actor.id,
      updatedById: actor.id,
    },
  });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "doc.create", target: d.title });
  revalidatePath("/knowledge");
  return { ok: true, id: doc.id };
}

export async function updateDocAction(id: string, input: DocInput): Promise<Result> {
  const actor = await requireUser();
  const access = await getDocAccess(actor, id);
  if (!access) return { ok: false, message: "Document not found." };
  if (!access.canEdit) return { ok: false, message: "You can’t edit this document." };

  const parsed = docSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;

  await prisma.doc.update({
    where: { id },
    data: {
      title: d.title,
      content: d.content,
      excerpt: d.excerpt?.trim() || null,
      updatedById: actor.id,
    },
  });
  revalidatePath("/knowledge");
  revalidatePath(`/knowledge/${id}`);
  return { ok: true };
}

/** Only the author or the Super Admin - an editor can change a doc, not remove it. */
export async function deleteDocAction(id: string): Promise<Result> {
  const actor = await requireUser();
  const access = await getDocAccess(actor, id);
  if (!access) return { ok: false, message: "Document not found." };
  if (!access.canManage) return { ok: false, message: "Only whoever wrote this can delete it." };

  await prisma.doc.delete({ where: { id } }); // cascades its reader list
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "doc.delete", target: access.doc.title });
  revalidatePath("/knowledge");
  return { ok: true };
}

/**
 * Replace who can reach a document - the team-wide level and the named people
 * together, since the dialog sets them in one go.
 *
 * Managing access is the author's job, not an editor's: someone trusted to
 * change the words isn't automatically trusted to decide who else sees them.
 */
export async function setDocAccessAction(
  id: string,
  input: { orgAccess: string; members: { userId: string; role: string }[] }
): Promise<Result> {
  const actor = await requireUser();
  const access = await getDocAccess(actor, id);
  if (!access) return { ok: false, message: "Document not found." };
  if (!access.canManage) return { ok: false, message: "You can’t change who sees this document." };

  const orgAccess = (DOC_ORG_LEVELS as readonly string[]).includes(input.orgAccess)
    ? input.orgAccess
    : "NONE";

  const clean = input.members
    .filter((m) => m.userId && (DOC_ROLES as readonly string[]).includes(m.role))
    // The author already has full control; a row for them would be noise.
    .filter((m) => m.userId !== access.doc.createdById);

  // Only real, active staff - hiding someone from the picker isn't the same as
  // refusing them, and an external login has no business in an internal doc.
  const valid = await prisma.user.findMany({
    where: { id: { in: clean.map((m) => m.userId) }, status: "ACTIVE", userType: "EMPLOYEE" },
    select: { id: true },
  });
  const allowed = new Set(valid.map((u) => u.id));
  const rows = clean.filter((m) => allowed.has(m.userId));

  await prisma.$transaction([
    prisma.doc.update({ where: { id }, data: { orgAccess } }),
    prisma.docMember.deleteMany({ where: { docId: id } }),
    ...(rows.length
      ? [prisma.docMember.createMany({ data: rows.map((m) => ({ docId: id, userId: m.userId, role: m.role })) })]
      : []),
  ]);

  await audit({
    actorId: actor.id, actorEmail: actor.email, action: "doc.access", target: access.doc.title,
    meta: { orgAccess, people: rows.length },
  });
  revalidatePath("/knowledge");
  revalidatePath(`/knowledge/${id}`);
  return { ok: true };
}

// ==========================================
// Slack escalation settings (proxied to the Mention Relay bot)
// ==========================================

/**
 * The channel list and stage config, fresh from the relay. A thin server-side
 * proxy: the relay's bearer token lives only in this process's env, never in
 * the browser, and the client fetches this action instead of the relay
 * directly. No caching - the relay polls Slack for channel membership every
 * ten minutes, and this is meant to show whatever it currently knows.
 */
export async function getEscalationChannelsAction(): Promise<
  { ok: true; data: EscalationSnapshot } | { ok: false; message: string }
> {
  const actor = await requireUser();
  if (!can(actor, "escalation.manage")) return { ok: false, message: "Not permitted." };
  return fetchEscalationChannels();
}

/**
 * Save a batch of per-channel edits in one call. The relay is the source of
 * truth for what actually got stored - an address outside @aydus.co comes
 * back in `rejected` rather than raising an error, so the caller can show
 * exactly which fields didn't save instead of losing the whole batch.
 */
export async function saveEscalationChannelsAction(
  channels: EscalationChannelUpdate[]
): Promise<{ ok: true; data: EscalationSaveResult } | { ok: false; message: string }> {
  const actor = await requireUser();
  if (!can(actor, "escalation.manage")) return { ok: false, message: "Not permitted." };
  if (channels.length === 0) return { ok: false, message: "Nothing to save." };

  const result = await saveEscalationChannels(channels);
  if (result.ok) {
    await audit({
      actorId: actor.id, actorEmail: actor.email, action: "escalation.save",
      meta: { channels: result.data.saved, rejected: result.data.rejected.length },
    });
  }
  return result;
}

/** Public (the joining form): is this IFSC a real branch? Returns the bank and branch to fill in. */
export async function checkIfscAction(ifsc: string): Promise<IfscResult> {
  return lookupIfsc(String(ifsc ?? "").slice(0, 20));
}

// ==========================================
// Admin KYC edit (Administration > employee > KYC)
// ==========================================
// Admins fill in or correct someone's KYC by hand. Additive: a field left
// blank keeps what's on file, documents are only replaced when a new file is
// attached (the old file stays in the bucket), and nothing is ever cleared.
// Each field given is checked with the same rules as the joining form.

const ADMIN_KYC_TEXT = ["aadhaarNumber", "panNumber", "uan", "bankName", "accountNumber", "ifsc", "branchName",
  "emergency1Name", "emergency1Relation", "emergency1Phone", "emergency2Name", "emergency2Relation", "emergency2Phone"] as const;
type AdminKycText = (typeof ADMIN_KYC_TEXT)[number];
const KYC_SECRET: readonly AdminKycText[] = ["aadhaarNumber", "panNumber", "uan", "accountNumber"];

export async function adminSaveKycAction(userId: string, form: FormData): Promise<Result> {
  const actor = await requireUser();
  if (!can(actor, "users.manage") || !isAdminAccess(actor)) return { ok: false, message: "You can't manage employees." };
  if (typeof userId !== "string" || !userId) return { ok: false, message: "Employee not found." };
  const target = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true, userType: true, deletedAt: true } });
  if (!target || target.deletedAt) return { ok: false, message: "Employee not found." };
  if (target.userType !== "EMPLOYEE") return { ok: false, message: "KYC is only kept for employees." };
  const blocked = await guardTargetAccount(actor, userId);
  if (blocked) return { ok: false, message: blocked };

  // Only the fields that were filled in; a blank one keeps what's on file.
  const given: Partial<Record<AdminKycText, string>> = {};
  for (const k of ADMIN_KYC_TEXT) {
    const raw = formText(form, k).trim();
    if (!raw) continue;
    const r = kycFields.shape[k].safeParse(raw);
    if (!r.success) return { ok: false, message: r.error.issues[0]?.message ?? "Check the KYC details." };
    given[k] = r.data;
  }
  if (given.accountNumber !== undefined) {
    const confirm = formText(form, "accountNumberConfirm").replace(/[\s-]/g, "");
    if (confirm !== given.accountNumber) return { ok: false, message: "The two account numbers don't match." };
  }
  const files = KYC_FILES.map((kind) => ({ kind, file: formFile(form, kind) })).filter((x) => x.file && x.file.size > 0);
  for (const { kind, file } of files) {
    const problem = kycFileProblem(kind, file);
    if (problem) return { ok: false, message: problem };
  }
  if (Object.keys(given).length === 0 && files.length === 0) return { ok: false, message: "Fill in at least one field to save." };

  const existing = await prisma.employeeKyc.findUnique({ where: { userId } });
  const plain = (v: string | null | undefined) => { if (!v) return ""; try { return decryptKyc(v); } catch { return v; } };
  const p1 = given.emergency1Phone ?? existing?.emergency1Phone ?? "";
  const p2 = given.emergency2Phone ?? existing?.emergency2Phone ?? "";
  if (p1 && p2 && p1 === p2) return { ok: false, message: "Give two different emergency contact numbers." };
  if (given.ifsc && given.ifsc !== existing?.ifsc) {
    const ifsc = await lookupIfsc(given.ifsc);
    if (ifsc.status === "notfound") return { ok: false, message: "That IFSC doesn't match any bank branch. Check it on the cheque book or bank app." };
  }

  // Documents go to the private bucket first; if saving the record fails they are removed again.
  const folder = randomBytes(12).toString("base64url");
  const stored: Partial<Record<KycKind, { key: string; fileName: string }>> = {};
  const discardUploads = () => Promise.all(Object.values(stored).map((f) => deleteKycFile(f!.key)));
  const puts = await Promise.all(files.map(async ({ kind, file }) => {
    const put = await putKycFile({
      folder, kind, bytes: new Uint8Array(await file!.arrayBuffer()), contentType: file!.type, originalName: file!.name,
      personName: target.name?.trim() || target.email,
    });
    if (put.ok) stored[kind] = { key: put.key, fileName: put.fileName };
    return put;
  }));
  const failedPut = puts.find((x) => !x.ok);
  if (failedPut && !failedPut.ok) {
    await discardUploads();
    const message = /whoever sent you this link/i.test(failedPut.message) ? "Document storage isn't set up yet, so files can't be uploaded. Save without them." : failedPut.message;
    return { ok: false, message };
  }

  const data: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(given) as [AdminKycText, string][]) {
    // Unchanged values aren't rewritten (an encrypted one would only get a new ciphertext).
    const before = existing ? (KYC_SECRET.includes(k) ? plain(existing[k]) : existing[k] ?? "") : "";
    if (existing && before === v) continue;
    data[k] = KYC_SECRET.includes(k) ? encryptKyc(v) : v;
  }
  for (const [kind, f] of Object.entries(stored) as [KycKind, { key: string; fileName: string }][]) {
    data[`${kind}FileKey`] = f.key;
    data[`${kind}FileName`] = f.fileName;
  }
  const changed = Object.keys(data).filter((k) => !k.endsWith("FileName"));
  if (existing && changed.length === 0) return { ok: true, message: "Nothing changed." };

  try {
    if (existing) {
      await prisma.employeeKyc.update({ where: { userId }, data });
    } else {
      // The record's columns are required, so anything not given yet starts empty (never null).
      const blank = {
        aadhaarNumber: "", panNumber: "", uan: null, bankName: "", accountNumber: "", ifsc: "", branchName: "",
        emergency1Name: "", emergency1Relation: "", emergency1Phone: "", emergency2Name: "", emergency2Relation: "", emergency2Phone: "",
        aadhaarFileKey: "", aadhaarFileName: "", panFileKey: "", panFileName: "", photoFileKey: "", photoFileName: "",
      };
      await prisma.employeeKyc.create({ data: { ...blank, ...data, userId } });
    }
  } catch (e) {
    await discardUploads();
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return { ok: false, message: "Someone else just saved this KYC. Reload the page and try again." };
    }
    console.error("[kyc] admin save failed:", e);
    return { ok: false, message: "Couldn't save the KYC. Please try again." };
  }

  // Which fields changed, never their values.
  await audit({ actorId: actor.id, actorEmail: actor.email, action: existing ? "user.kyc_admin_edit" : "user.kyc_admin_fill",
    target: target.email, meta: { fields: changed } }).catch(() => {});
  revalidatePath(`/admin/employees/${userId}`);
  revalidatePath("/dashboard");
  return { ok: true, message: "KYC saved." };
}

/** Public: the joiner reached the agreement step (for the signing certificate). Only the first time counts. */
export async function markAgreementViewedAction(rawToken: string): Promise<void> {
  const invite = await findUsableOnboardingInvite(rawToken);
  if (!invite || invite.agreementViewedAt) return;
  await prisma.onboardingInvite.updateMany({ where: { id: invite.id, agreementViewedAt: null }, data: { agreementViewedAt: new Date() } });
}

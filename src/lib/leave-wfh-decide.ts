// Approving or denying a Leave/WFH request, shared by the app (the manager's
// Approve / Deny buttons) and the one-click links in the manager's email, so
// both run exactly the same checks and effects.

import { createHmac, timingSafeEqual } from "crypto";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { prisma } from "@/lib/prisma";
import { audit, notify, sendLeaveWfhDecisionEmail, sendLeaveWfhRequestEmail } from "@/lib/core";
import { managerIdsOf, toISODate } from "@/lib/attendance-leave";
import { applyApprovalEffects, approvalBlockReason, type LeaveType } from "@/lib/leave-engine";

export const LEAVE_TYPE_LABEL: Record<LeaveType, string> = {
  EL: "Earned Leave", SL: "Sick Leave", ML: "Menstrual Leave", WFH: "Work from home", COMPOFF: "Comp off", LEAVE: "Leave",
};

/**
 * The email link's key: a signature over the request and the one manager it
 * was sent to, so a link only ever acts for that manager on that request,
 * and does nothing once the request has been decided.
 */
export function leaveDecisionToken(requestId: string, managerId: string): string {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || "";
  return createHmac("sha256", secret).update(`leavewfh:${requestId}:${managerId}`).digest("base64url");
}
export function checkLeaveDecisionToken(requestId: string, managerId: string, token: string): boolean {
  const want = Buffer.from(leaveDecisionToken(requestId, managerId));
  const got = Buffer.from(token);
  return want.length === got.length && timingSafeEqual(want, got);
}

/**
 * Email each of the requester's managers about one pending request, with
 * Approve / Deny that work from the email. Used when someone applies, and by
 * the admin's "Email managers" for requests already waiting. Returns how many
 * emails went out.
 */
export async function emailManagersAboutRequest(requestId: string): Promise<number> {
  const req = await prisma.leaveWfhRequest.findUnique({ where: { id: requestId }, include: { user: { select: { name: true, email: true } } } });
  if (!req || req.status !== "PENDING") return 0;
  const ids = await managerIdsOf(req.userId);
  if (ids.length === 0) return 0;
  const managers = await prisma.user.findMany({ where: { id: { in: ids }, status: "ACTIVE" }, select: { id: true, name: true, email: true } });
  await Promise.all(managers.map((m) => sendLeaveWfhRequestEmail({
    to: m.email, managerName: m.name, name: req.user.name?.trim() || req.user.email, email: req.user.email,
    type: LEAVE_TYPE_LABEL[req.type as LeaveType] ?? "Leave", startDate: toISODate(req.startDate), endDate: toISODate(req.endDate),
    reason: req.reason, requestId: req.id, managerId: m.id, token: leaveDecisionToken(req.id, m.id),
  })));
  return managers.length;
}

export type DecideResult = { ok: true; status: "APPROVED" | "DENIED"; who: string; type: string } | { ok: false; message: string };

export async function decideLeaveWfh(args: {
  requestId: string;
  action: "approve" | "deny";
  actor: { id: string; email: string; role: string };
  note?: string;
  via: "In-app" | "Email link";
}): Promise<DecideResult> {
  const { requestId, action, actor } = args;
  const req = await prisma.leaveWfhRequest.findUnique({ where: { id: requestId }, include: { user: { select: { name: true, email: true } } } });
  if (!req) return { ok: false, message: "That request no longer exists." };
  if (req.status !== "PENDING") return { ok: false, message: `That request was already ${req.status.toLowerCase()}.` };
  const isSuper = actor.role === "SUPER_ADMIN";
  if (req.userId === actor.id && !isSuper) return { ok: false, message: "You can't decide your own request." };
  // Their managers as they are now: someone removed as a manager no longer
  // decides, even from an email sent while they still were.
  if (!isSuper && !(await managerIdsOf(req.userId)).includes(actor.id)) {
    return { ok: false, message: "This request isn't yours to decide." };
  }

  if (action === "approve") {
    const blocked = await approvalBlockReason(req);
    if (blocked) return { ok: false, message: blocked };
  }

  const status = action === "approve" ? "APPROVED" : "DENIED";
  // Only a request that's still pending moves, so two managers deciding at once can't both act.
  const moved = await prisma.leaveWfhRequest.updateMany({
    where: { id: requestId, status: "PENDING" },
    data: { status, decidedAt: new Date(), decisionNote: args.note?.trim() || null, approverId: actor.id },
  });
  if (moved.count === 0) return { ok: false, message: "That request was just decided by someone else." };

  if (status === "APPROVED") {
    await applyApprovalEffects({ id: req.id, userId: req.userId, type: req.type, startDate: req.startDate, endDate: req.endDate });
  }

  await audit({ actorId: actor.id, actorEmail: actor.email, action: `leavewfh.${action}`, target: req.id, meta: { via: args.via } });

  const label = LEAVE_TYPE_LABEL[req.type as LeaveType] ?? "Leave";
  const dates = `${toISODate(req.startDate)} – ${toISODate(req.endDate)}`;
  // The bell notification and the email to the requester go out after the
  // answer is sent, so Approve / Deny returns at once instead of waiting on
  // the mail relay. Same messages as before; a failure is logged, never lost silently.
  after(async () => {
    await notify([req.userId], `Your ${label} request (${dates}) was ${status === "APPROVED" ? "approved" : "denied"}.`, { href: "/attendance?tab=apply" })
      .catch((e) => console.error("leave decision notify failed:", e));
    try {
      const decider = await prisma.user.findUnique({ where: { id: actor.id }, select: { name: true, email: true } });
      await sendLeaveWfhDecisionEmail({
        to: req.user.email,
        name: req.user.name,
        type: label,
        startDate: toISODate(req.startDate),
        endDate: toISODate(req.endDate),
        approved: status === "APPROVED",
        decidedBy: decider?.name?.trim() || decider?.email || "Your manager",
        note: args.note?.trim() || null,
      });
    } catch (e) {
      console.error("leave decision email failed:", e);
    }
  });

  // In the app the Attendance page updates itself (optimistically, then a quiet
  // reload), so no route re-render is needed there; it would only slow the reply.
  if (args.via === "Email link") revalidatePath("/attendance");
  return { ok: true, status, who: req.user.name?.trim() || req.user.email, type: label };
}

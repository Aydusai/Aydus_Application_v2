"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser, can, audit, isAdminAccess, parseISODate } from "@/lib/core";

type Result = { ok: boolean; message?: string };

async function joiningAdmin() {
  const user = await requireUser();
  return can(user, "users.manage") && isAdminAccess(user) ? user : null;
}

/** Not joining (or back again): hides the card's Send button. Revokes an unused joining link. */
export async function setNotJoiningAction(id: string, notJoining: boolean): Promise<Result> {
  const actor = await joiningAdmin();
  if (!actor) return { ok: false, message: "You can't manage new joiners." };
  const hire = await prisma.ashbyHire.findUnique({ where: { id } });
  if (!hire) return { ok: false, message: "That joiner wasn't found. Reload the page." };
  if (hire.status === "SUBMITTED" && notJoining) return { ok: false, message: "They've already filled in their joining form. Handle them under Employees." };
  if (notJoining) {
    if (hire.inviteId) await prisma.onboardingInvite.updateMany({ where: { id: hire.inviteId, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
    await prisma.ashbyHire.update({ where: { id }, data: { status: "CANCELLED", inviteId: null, note: `Marked not joining by ${actor.name || actor.email}` } });
  } else {
    await prisma.ashbyHire.update({ where: { id }, data: { status: "OFFER_ACCEPTED", note: null } });
  }
  await audit({ actorId: actor.id, actorEmail: actor.email, action: notJoining ? "ashby.not_joining" : "ashby.joining_again", target: hire.name, meta: { applicationId: hire.applicationId } });
  revalidatePath("/admin/joining");
  return { ok: true };
}

/** Change the start date here (for when Ashby is out of date). A later change in Ashby still wins. */
export async function setJoinerStartAction(id: string, date: string): Promise<Result> {
  const actor = await joiningAdmin();
  if (!actor) return { ok: false, message: "You can't manage new joiners." };
  const d = parseISODate(date);
  if (!d) return { ok: false, message: "Pick a date." };
  const hire = await prisma.ashbyHire.findUnique({ where: { id }, select: { name: true, startDate: true } });
  if (!hire) return { ok: false, message: "That joiner wasn't found. Reload the page." };
  await prisma.ashbyHire.update({ where: { id }, data: { startDate: d, note: `Start date changed by ${actor.name || actor.email}` } });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "ashby.start_date", target: hire.name, meta: { from: hire.startDate?.toISOString().slice(0, 10) ?? null, to: date } });
  revalidatePath("/admin/joining");
  return { ok: true };
}

"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser, can, isAdminAccess, audit } from "@/lib/core";
import { EMPLOYMENT_TYPES, parseCustomFields, fieldKey, type EmploymentType, type CustomField } from "@/lib/agreements";

type Result = { ok: boolean; message?: string };

async function requireAgreementsAdmin() {
  const user = await requireUser();
  if (!can(user, "users.manage") || !isAdminAccess(user)) return null;
  return user;
}

/**
 * Save (and publish) one employment type's agreement. A change to the title
 * or text is a new version; people who already signed keep the text they
 * signed. Everyone sent a joining link of this type from now on signs it.
 */
export async function saveAgreementTemplateAction(input: {
  employmentType: EmploymentType; title: string; body: string; customFields: CustomField[]; signatoryName: string; signatoryTitle: string;
}): Promise<Result & { version?: number }> {
  const actor = await requireAgreementsAdmin();
  if (!actor) return { ok: false, message: "Only admins who manage employees can edit agreements." };
  if (!EMPLOYMENT_TYPES.includes(input.employmentType)) return { ok: false, message: "Unknown employment type." };
  const title = input.title.trim().slice(0, 120);
  const body = input.body.replace(/\r\n/g, "\n").trim().slice(0, 200_000);
  if (title.length < 3) return { ok: false, message: "Give the agreement a title." };
  if (body.length < 40) return { ok: false, message: "The agreement text is too short." };
  const customFields = parseCustomFields(JSON.stringify(input.customFields.map((f) => ({ key: f.key || fieldKey(f.label), label: f.label, kind: f.kind }))));
  const signatoryName = input.signatoryName.trim().slice(0, 80);
  const signatoryTitle = input.signatoryTitle.trim().slice(0, 80);
  if (!signatoryName) return { ok: false, message: "Enter who signs for Aydus." };

  const existing = await prisma.agreementTemplate.findUnique({ where: { employmentType: input.employmentType } });
  const changed = !existing || existing.title !== title || existing.body !== body;
  const version = existing ? existing.version + (changed ? 1 : 0) : 1;
  const data = {
    title, body, version, customFields: JSON.stringify(customFields), signatoryName, signatoryTitle, updatedById: actor.id,
  };
  await prisma.agreementTemplate.upsert({
    where: { employmentType: input.employmentType },
    create: { employmentType: input.employmentType, ...data },
    update: data,
  });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "agreement.template_saved", target: input.employmentType, meta: { version } });
  revalidatePath("/admin/agreements");
  return { ok: true, version, message: existing ? (changed ? `Saved as version ${version}.` : "Saved.") : "Saved. New joiners of this type will sign it." };
}

/** Stop asking this employment type to sign anything. Signed copies are kept. */
export async function turnOffAgreementAction(employmentType: EmploymentType): Promise<Result> {
  const actor = await requireAgreementsAdmin();
  if (!actor) return { ok: false, message: "Only admins who manage employees can edit agreements." };
  await prisma.agreementTemplate.deleteMany({ where: { employmentType } });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "agreement.template_off", target: employmentType });
  revalidatePath("/admin/agreements");
  return { ok: true };
}

/** The custom fields to ask for when sending a joining link of this type. */
export async function agreementFieldsForInviteAction(employmentType: string): Promise<CustomField[]> {
  const actor = await requireAgreementsAdmin();
  if (!actor || !EMPLOYMENT_TYPES.includes(employmentType as EmploymentType)) return [];
  const t = await prisma.agreementTemplate.findUnique({ where: { employmentType }, select: { customFields: true } });
  return t ? parseCustomFields(t.customFields) : [];
}

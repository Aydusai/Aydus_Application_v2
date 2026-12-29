"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser, can, isAdminAccess, audit } from "@/lib/core";
import { parseCustomFields, fieldKey, type CustomField } from "@/lib/agreements";
import { formatName } from "@/lib/agreement-formats";

type Result = { ok: boolean; message?: string };

async function requireAgreementsAdmin() {
  const user = await requireUser();
  if (!can(user, "users.manage") || !isAdminAccess(user)) return null;
  return user;
}

/**
 * Save an agreement format, or create one (no id). A change to the title or
 * text is a new version; people who already signed keep the text they signed.
 * Joining links sent with this format from now on sign the new version.
 */
export async function saveAgreementTemplateAction(input: {
  id?: string; name: string; title: string; body: string; customFields: CustomField[]; signatoryName: string; signatoryTitle: string;
}): Promise<Result & { version?: number; id?: string }> {
  const actor = await requireAgreementsAdmin();
  if (!actor) return { ok: false, message: "Only admins who manage employees can edit agreements." };
  const name = input.name.trim().replace(/\s+/g, " ").slice(0, 80);
  const title = input.title.trim().slice(0, 120);
  const body = input.body.replace(/\r\n/g, "\n").trim().slice(0, 200_000);
  if (!name) return { ok: false, message: "Name the format, e.g. Full time - sales." };
  if (title.length < 3) return { ok: false, message: "Give the agreement a title." };
  if (body.length < 40) return { ok: false, message: "The agreement text is too short." };
  const customFields = parseCustomFields(JSON.stringify(input.customFields.map((f) => ({ key: f.key || fieldKey(f.label), label: f.label, kind: f.kind }))));
  const signatoryName = input.signatoryName.trim().slice(0, 80);
  const signatoryTitle = input.signatoryTitle.trim().slice(0, 80);
  if (!signatoryName) return { ok: false, message: "Enter who signs for Aydus." };

  const others = await prisma.agreementTemplate.findMany({ where: { archived: false, ...(input.id ? { id: { not: input.id } } : {}) }, select: { name: true, title: true } });
  if (others.some((o) => formatName(o).toLowerCase() === name.toLowerCase())) return { ok: false, message: `There's already a format called ${name}.` };

  const existing = input.id ? await prisma.agreementTemplate.findFirst({ where: { id: input.id, archived: false } }) : null;
  if (input.id && !existing) return { ok: false, message: "This format was deleted. Reload the page." };
  const changed = !existing || existing.title !== title || existing.body !== body;
  const version = existing ? existing.version + (changed ? 1 : 0) : 1;
  const data = { name, title, body, version, customFields: JSON.stringify(customFields), signatoryName, signatoryTitle, updatedById: actor.id };
  const row = existing
    ? await prisma.agreementTemplate.update({ where: { id: existing.id }, data })
    : await prisma.agreementTemplate.create({ data });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: existing ? "agreement.template_saved" : "agreement.template_created", target: name, meta: { id: row.id, version } });
  revalidatePath("/admin/agreements");
  return {
    ok: true, version, id: row.id,
    message: existing ? (changed ? `Saved as version ${version}.` : "Saved.") : `Saved. Pick ${name} when you send a joining link.`,
  };
}

/** Delete a format: it's no longer offered for new links. Signed copies, and links already sent with it, are kept. */
export async function deleteAgreementTemplateAction(id: string): Promise<Result> {
  const actor = await requireAgreementsAdmin();
  if (!actor) return { ok: false, message: "Only admins who manage employees can edit agreements." };
  const t = await prisma.agreementTemplate.findFirst({ where: { id, archived: false } });
  if (!t) return { ok: false, message: "It was already deleted." };
  await prisma.agreementTemplate.update({ where: { id }, data: { archived: true } });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "agreement.template_deleted", target: formatName(t), meta: { id } });
  revalidatePath("/admin/agreements");
  return { ok: true, message: `Deleted ${formatName(t)}.` };
}

/** The formats to choose from when sending a joining link, with the fields each asks the sender for. */
export async function agreementFormatsForInviteAction(): Promise<{ id: string; name: string; customFields: CustomField[] }[]> {
  const actor = await requireAgreementsAdmin();
  if (!actor) return [];
  const rows = await prisma.agreementTemplate.findMany({ where: { archived: false }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, title: true, customFields: true } });
  return rows.map((r) => ({ id: r.id, name: formatName(r), customFields: parseCustomFields(r.customFields) }));
}

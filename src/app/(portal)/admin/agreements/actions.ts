"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser, can, isAdminAccess, audit } from "@/lib/core";
import { parseCustomFields, fieldKey, EMPLOYMENT_TYPES, type CustomField, type EmploymentType } from "@/lib/agreements";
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
  /** Full time / Internship / Freelance, for the Formats list. Left out keeps the saved one. */
  type?: EmploymentType | null;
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
  if (input.type != null && !EMPLOYMENT_TYPES.includes(input.type)) return { ok: false, message: "Choose Full time, Internship or Freelance." };

  const others = await prisma.agreementTemplate.findMany({ where: { archived: false, ...(input.id ? { id: { not: input.id } } : {}) }, select: { name: true, title: true } });
  if (others.some((o) => formatName(o).toLowerCase() === name.toLowerCase())) return { ok: false, message: `There's already a format called ${name}.` };

  const existing = input.id ? await prisma.agreementTemplate.findFirst({ where: { id: input.id, archived: false } }) : null;
  if (input.id && !existing) return { ok: false, message: "This format was deleted. Reload the page." };
  const changed = !existing || existing.title !== title || existing.body !== body;
  const version = existing ? existing.version + (changed ? 1 : 0) : 1;
  const data = {
    name, title, body, version, customFields: JSON.stringify(customFields), signatoryName, signatoryTitle, updatedById: actor.id,
    ...(input.type !== undefined ? { formatType: input.type } : {}),
  };
  const row = existing
    ? await prisma.agreementTemplate.update({ where: { id: existing.id }, data })
    : await prisma.agreementTemplate.create({ data });
  // History: every saved version. The first edit of a format saved before
  // History existed also keeps what it replaced.
  if (changed) {
    if (existing && (await prisma.agreementTemplateVersion.count({ where: { templateId: existing.id } })) === 0) {
      await prisma.agreementTemplateVersion.create({ data: {
        templateId: existing.id, version: existing.version, title: existing.title, body: existing.body, customFields: existing.customFields,
        signatoryName: existing.signatoryName, signatoryTitle: existing.signatoryTitle, createdAt: existing.updatedAt,
      } });
    }
    await prisma.agreementTemplateVersion.create({ data: {
      templateId: row.id, version, title, body, customFields: data.customFields, signatoryName, signatoryTitle, savedByName: actor.name || actor.email,
    } });
  }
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

/** Save (or replace) your own signature: put on the Aydus side of agreements you send. */
export async function saveMySignatureAction(input: { name: string; title: string; method: "DRAWN" | "TYPED" | "UPLOADED"; image: string | null }): Promise<Result> {
  const actor = await requireAgreementsAdmin();
  if (!actor) return { ok: false, message: "Only admins who manage employees can sign agreements." };
  const name = input.name.trim().replace(/\s+/g, " ").slice(0, 80);
  const title = input.title.trim().slice(0, 80);
  if (!name) return { ok: false, message: "Enter your name as signed." };
  if (!["DRAWN", "TYPED", "UPLOADED"].includes(input.method)) return { ok: false, message: "Draw, type or upload your signature." };
  let image: string | null = null;
  if (input.method !== "TYPED") {
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(input.image ?? "");
    const bytes = m ? Buffer.from(m[1], "base64") : null;
    if (!bytes || bytes.length < 200 || bytes[0] !== 0x89 || bytes[1] !== 0x50) return { ok: false, message: input.method === "DRAWN" ? "Draw your signature in the box." : "Upload a picture of your signature." };
    if (bytes.length > 400_000) return { ok: false, message: "That signature picture is too large. Try a smaller one." };
    image = input.image;
  }
  await prisma.agreementSignature.upsert({
    where: { userId: actor.id },
    create: { userId: actor.id, name, title, method: input.method, image },
    update: { name, title, method: input.method, image },
  });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "agreement.signature_saved", target: actor.email, meta: { method: input.method } });
  revalidatePath("/admin/agreements");
  return { ok: true, message: "Saved. It goes on agreements you send from now on." };
}

/** Remove your saved signature. Links already sent keep the one they were signed with. */
export async function removeMySignatureAction(): Promise<Result> {
  const actor = await requireAgreementsAdmin();
  if (!actor) return { ok: false, message: "Only admins who manage employees can sign agreements." };
  await prisma.agreementSignature.deleteMany({ where: { userId: actor.id } });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "agreement.signature_removed", target: actor.email });
  revalidatePath("/admin/agreements");
  return { ok: true, message: "Removed." };
}

/** Who can sign for Aydus when a link is sent: everyone with a saved signature, you first. */
export async function agreementSignersAction(): Promise<{ userId: string; name: string; title: string; mine: boolean }[]> {
  const actor = await requireAgreementsAdmin();
  if (!actor) return [];
  const rows = await prisma.agreementSignature.findMany({ orderBy: { name: "asc" }, select: { userId: true, name: true, title: true } });
  return rows.map((r) => ({ ...r, mine: r.userId === actor.id })).sort((a, b) => Number(b.mine) - Number(a.mine));
}

/** A format's saved versions, newest first, for History. */
export async function agreementHistoryAction(templateId: string): Promise<{ version: number; title: string; body: string; customFields: CustomField[]; signatoryName: string; signatoryTitle: string; savedByName: string | null; savedAt: string }[]> {
  const actor = await requireAgreementsAdmin();
  if (!actor) return [];
  const rows = await prisma.agreementTemplateVersion.findMany({ where: { templateId }, orderBy: { version: "desc" }, take: 50 });
  return rows.map((r) => ({
    version: r.version, title: r.title, body: r.body, customFields: parseCustomFields(r.customFields),
    signatoryName: r.signatoryName, signatoryTitle: r.signatoryTitle, savedByName: r.savedByName, savedAt: r.createdAt.toISOString(),
  }));
}

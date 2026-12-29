import { prisma } from "@/lib/prisma";

/** What a format is called in lists: its own name, else its document title. */
export const formatName = (t: { name: string; title: string }) => t.name.trim() || t.title;

/**
 * The agreement a joining link asks them to sign. Links carry the format the
 * sender picked ("" = none). Links sent before formats existed carry nothing
 * and use their employment type's agreement, as they did then. A format
 * deleted after the link went out still applies to that link.
 */
export async function templateForInvite(invite: { agreementTemplateId: string | null; employmentType: string }) {
  if (invite.agreementTemplateId === "") return null;
  if (invite.agreementTemplateId) return prisma.agreementTemplate.findUnique({ where: { id: invite.agreementTemplateId } });
  return prisma.agreementTemplate.findFirst({ where: { employmentType: invite.employmentType, archived: false }, orderBy: { createdAt: "asc" } });
}

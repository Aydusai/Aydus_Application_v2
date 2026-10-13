import { prisma } from "@/lib/prisma";
import { canUseKnowledgeBase } from "@/lib/core";

// Lives here, not in app/actions.ts: every export of a "use server" file is
// callable from the browser, and this one trusts the `actor` it's handed.
// Server code passes the signed-in user; a browser must never get to.

export type DocAccess = { canView: boolean; canEdit: boolean; canManage: boolean };

/**
 * What someone may do with a document.
 *
 * The person who wrote it keeps full control, and the Super Admin oversees
 * everything as it does with Spaces and boards. Everyone else gets exactly what
 * the document's own reader list gives them - nothing is visible by default,
 * because a document nobody was shown isn't one anybody should stumble into.
 */
export async function getDocAccess(
  actor: { id: string; role: string; userType?: string; permissions?: string[] },
  docId: string
): Promise<
  | (DocAccess & {
      doc: { id: string; title: string; content: string; createdById: string | null; orgAccess: string };
    })
  | null
> {
  // Without Knowledge Base access, every document reads as not found.
  if (!canUseKnowledgeBase(actor)) return null;
  const doc = await prisma.doc.findUnique({
    where: { id: docId },
    select: {
      id: true, title: true, content: true, createdById: true, orgAccess: true,
      members: { select: { userId: true, role: true } },
    },
  });
  if (!doc) return null;

  const isSuper = actor.role === "SUPER_ADMIN";
  const isAuthor = doc.createdById === actor.id;
  const membership = doc.members.find((m) => m.userId === actor.id);

  // "Anyone in Aydus" means the team, not client and contractor logins - the
  // Knowledge Base is internal, and external accounts can't reach it at all.
  const inTeam = actor.userType !== "EXTERNAL";
  const orgView = inTeam && (doc.orgAccess === "VIEW" || doc.orgAccess === "EDIT");
  const orgEdit = inTeam && doc.orgAccess === "EDIT";

  const canManage = isSuper || isAuthor;
  // Named access and team-wide access both grant; whichever gives more wins, so
  // naming someone can only ever add to what they already had.
  const canEdit = canManage || membership?.role === "EDIT" || orgEdit;
  const canView = canEdit || !!membership || orgView;

  return { doc, canView, canEdit, canManage };
}

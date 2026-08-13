import { redirect } from "next/navigation";
import { requireUser } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { getDocAccess } from "@/app/actions";
import { DocView, type DocMemberRow, type OrgAccess } from "../knowledge-client";

export default async function DocPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;

  const access = await getDocAccess(user, id);
  // Not found and not allowed are answered the same way: telling someone a
  // document exists is itself something they weren't given.
  if (!access || !access.canView) redirect("/knowledge?denied=1");

  const [members, people] = await Promise.all([
    prisma.docMember.findMany({ where: { docId: id }, select: { userId: true, role: true } }),
    // Only the author picks readers, so the list is only fetched for them.
    access.canManage
      ? prisma.user.findMany({
          where: {
            status: "ACTIVE",
            id: { not: user.id },
            userType: "EMPLOYEE",
            role: { name: { not: "SUPER_ADMIN" } },
          },
          orderBy: { name: "asc" },
          select: { id: true, name: true, email: true },
        })
      : Promise.resolve([]),
  ]);

  return (
    <DocView
      id={access.doc.id}
      initialTitle={access.doc.title}
      initialContent={access.doc.content}
      canEdit={access.canEdit}
      canManage={access.canManage}
      people={people.map((p) => ({ id: p.id, label: p.name?.trim() || p.email }))}
      members={members.map((m) => ({ userId: m.userId, role: m.role as DocMemberRow["role"] }))}
      orgAccess={access.doc.orgAccess as OrgAccess}
    />
  );
}

import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, can, canUseKnowledgeBase } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { NewDocButton } from "./knowledge-client";

/**
 * Every document you can open: the ones you wrote, and the ones you've been
 * given. Nothing is visible by default — a document nobody was shown isn't one
 * anybody should stumble into. The Super Admin sees all of them, as it does
 * with Spaces and boards.
 */
export default async function KnowledgePage() {
  const user = await requireUser();
  if (user.userType === "EXTERNAL") redirect("/kanban");
  if (!canUseKnowledgeBase(user)) redirect("/?denied=1");
  const isSuper = user.role === "SUPER_ADMIN";
  const canCreate = can(user, "docs.manage");

  const docs = await prisma.doc.findMany({
    where: isSuper
      ? {}
      : {
          OR: [
            { createdById: user.id },
            { members: { some: { userId: user.id } } },
            // Shared with the whole team, so it needs no row per person.
            { orgAccess: { not: "NONE" } },
          ],
        },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true, title: true, orgAccess: true,
      _count: { select: { members: true } },
    },
    take: 300,
  });

  return (
    <div style={{ maxWidth: 900 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap", marginBottom: 30 }}>
        <h1 style={{ fontSize: "clamp(30px,5vw,42px)", margin: 0 }}>Knowledge base.</h1>
        {canCreate && <NewDocButton />}
      </div>

      {docs.length === 0 ? (
        <div className="card" style={{ padding: "40px 26px", textAlign: "center" }}>
          <p className="serif muted" style={{ fontSize: 17, margin: 0, maxWidth: "46ch", marginInline: "auto" }}>
            {canCreate
              ? "Nothing written yet. Start one with + New document."
              : "No documents have been shared with you yet."}
          </p>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {docs.map((d) => (
            <Link key={d.id} href={`/knowledge/${d.id}`} style={{ textDecoration: "none", color: "inherit" }}>
              <div className="card" style={{ padding: "16px 20px", display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 14, flexWrap: "wrap" }}>
                <span className="serif" style={{ fontSize: 19 }}>{d.title}</span>
                <span className="faint" style={{ fontSize: 12 }}>
                  {d.orgAccess !== "NONE"
                    ? "Everyone in Aydus"
                    : d._count.members === 0
                      ? "Private"
                      : `Shared with ${d._count.members}`}
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

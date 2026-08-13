import Link from "next/link";
import { requireUser, can, fmtDate, namesByIds } from "@/lib/core";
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
  const isSuper = user.role === "SUPER_ADMIN";
  const canCreate = can(user, "docs.manage");

  const docs = await prisma.doc.findMany({
    where: isSuper
      ? {}
      : { OR: [{ createdById: user.id }, { members: { some: { userId: user.id } } }] },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true, title: true, excerpt: true, updatedAt: true,
      createdById: true, updatedById: true,
      _count: { select: { members: true } },
    },
    take: 300,
  });

  const names = await namesByIds(docs.flatMap((d) => [d.createdById, d.updatedById]));

  return (
    <div style={{ maxWidth: 900 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap", marginBottom: 10 }}>
        <h1 style={{ fontSize: "clamp(30px,5vw,42px)", margin: 0 }}>Knowledge base.</h1>
        {canCreate && <NewDocButton />}
      </div>
      <p className="serif muted" style={{ fontSize: 18, margin: "0 0 30px" }}>
        Notes, processes and how-tos. Each document is shared with the people you choose.
      </p>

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
          {docs.map((d) => {
            const author = d.createdById ? names.get(d.createdById) : null;
            const editor = d.updatedById ? names.get(d.updatedById) : null;
            return (
              <Link key={d.id} href={`/knowledge/${d.id}`} style={{ textDecoration: "none", color: "inherit" }}>
                <div className="card" style={{ padding: "18px 20px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 14, flexWrap: "wrap" }}>
                    <span className="serif" style={{ fontSize: 19 }}>{d.title}</span>
                    <span className="faint" style={{ fontSize: 12 }}>
                      {d._count.members === 0 ? "Private" : `Shared with ${d._count.members}`}
                    </span>
                  </div>

                  {d.excerpt && (
                    <p className="muted serif" style={{ fontSize: 15, margin: "8px 0 0", lineHeight: 1.5, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                      {d.excerpt}
                    </p>
                  )}

                  <div className="faint" style={{ fontSize: 12, marginTop: 10 }}>
                    {author ? `Written by ${author}` : "Written by someone since removed"}
                    {" · "}
                    {editor && editor !== author ? `Last edited by ${editor}, ` : "Updated "}
                    {fmtDate(d.updatedAt)}
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

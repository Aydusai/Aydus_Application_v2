import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, can, canUseKnowledgeBase } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { NewDocButton } from "./knowledge-client";
import { StudioHead } from "../studio";

/**
 * Every document you can open: the ones you wrote, and the ones you've been
 * given. Nothing is visible by default - a document nobody was shown isn't one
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
      id: true, title: true, orgAccess: true, updatedAt: true, excerpt: true,
      _count: { select: { members: true } },
    },
    take: 300,
  });

  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const dateOf = (d: Date) => `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  const ACCESS = {
    org: { label: "Everyone in Aydus", bg: "var(--studio-mint)", fg: "var(--studio-mint-ink)" },
    private: { label: "Private", bg: "var(--studio-ground)", fg: "var(--studio-soft)" },
    shared: { label: "", bg: "var(--studio-blue-tint)", fg: "var(--studio-blue-ink)" },
  };

  return (
    <div className="studio-page" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <StudioHead title="Knowledge Base" subtitle="Docs, policies and how-tos for the team, shared with exactly who should read them." tint="blue">
        {canCreate && <NewDocButton />}
      </StudioHead>

      {docs.length === 0 ? (
        <div className="studio-card" style={{ padding: "44px 24px", textAlign: "center" }}>
          <p style={{ fontSize: 16, fontWeight: 600, margin: "0 0 4px" }}>Nothing written yet.</p>
          <p style={{ fontSize: 14.5, color: "var(--soft)", margin: 0 }}>
            {canCreate ? "Start one with New document." : "No documents have been shared with you yet."}
          </p>
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(280px, 100%), 1fr))", gap: 14 }}>
          {docs.map((d) => {
            const a = d.orgAccess !== "NONE" ? ACCESS.org : d._count.members === 0 ? ACCESS.private : ACCESS.shared;
            const label = a === ACCESS.shared ? `Shared with ${d._count.members}` : a.label;
            return (
              <Link key={d.id} href={`/knowledge/${d.id}`} className="project-tile" style={{ display: "flex", flexDirection: "column", gap: 10, minHeight: 180, padding: "20px 22px", borderRadius: 22, background: "var(--kb-FFFFFF)", color: "var(--ink)", textDecoration: "none", boxSizing: "border-box" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                  <span aria-hidden="true" style={{ width: 40, height: 40, borderRadius: 12, background: "var(--studio-peach)", color: "var(--kf-8A3A0E)", display: "grid", placeItems: "center" }}>
                    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M8 13h8M8 17h5" /></svg>
                  </span>
                  <span style={{ display: "inline-flex", alignItems: "center", height: 26, padding: "0 11px", borderRadius: 999, background: a.bg, color: a.fg, fontSize: 12.5, fontWeight: 700 }}>{label}</span>
                </div>
                <div style={{ fontFamily: "var(--font-studio-display)", fontSize: 20, fontWeight: 700, letterSpacing: "-0.01em", lineHeight: 1.2, marginTop: 4, overflowWrap: "anywhere" }}>{d.title}</div>
                {d.excerpt && (
                  <div style={{ fontSize: 13.5, color: "var(--soft)", lineHeight: 1.5, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{d.excerpt}</div>
                )}
                <div style={{ marginTop: "auto", fontSize: 13, fontWeight: 600, color: "var(--faint)" }}>Updated {dateOf(d.updatedAt)}</div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

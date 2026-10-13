import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, can, namesByIds, fmtDate } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { spaceHref } from "@/lib/space-url";
import { decryptField } from "@/lib/secret-box";
import { CampaignView, type SheetItem } from "./sheets-client";
import type { GoalItem } from "./goals-client";
import { toGoalItem } from "./goal-item";
import type { CreatorItem } from "./creators-client";
import type { InterviewItem, ApplicationItem } from "./calls-client";

export default async function SheetsPage({
  searchParams,
}: {
  searchParams: Promise<{ c?: string; space?: string; k?: string }>;
}) {
  const user = await requireUser();
  const { c, space, k } = await searchParams;
  const isSuper = user.role === "SUPER_ADMIN";
  const canCreate = can(user, "sheets.manage");

  // ── A specific campaign ──
  if (c || space) {
    const campaign = await prisma.campaign.findUnique({
      where: space ? { slug: space } : { id: c },
      include: {
        sheets: { orderBy: [{ order: "asc" }, { title: "asc" }] },
        members: { select: { userId: true, user: { select: { name: true, email: true, userType: true, role: { select: { name: true } } } } } },
        goals: {
          orderBy: { order: "asc" },
          include: {
            updates: { orderBy: { createdAt: "desc" }, take: 1 },
          },
        },
        creators: { orderBy: { order: "asc" } },
        interviews: { orderBy: { order: "asc" } },
        // Chronological, not insertion order - rows can now be created
        // automatically (from a Call on date) out of the order anyone
        // actually added them by hand.
        applications: { orderBy: [{ date: "asc" }, { order: "asc" }] },
      },
    });
    if (!campaign) redirect("/sheets");
    // An old id link, or /campaigns/... for what is really a division: forward
    // to the space's own address so there's one URL per space.
    if (campaign.slug && (!space || k !== (campaign.kind === "CAMPAIGN" ? "CAMPAIGN" : "DIVISION"))) {
      redirect(spaceHref(campaign));
    }

    const isMember = campaign.members.some((m) => m.userId === user.id);
    if (!isSuper && !isMember) redirect("/?denied=1");

    // People with access to this space - used as the goal Owner options. Super
    // Admin is omitted (not a regular assignee); external logins are hidden from
    // everyone except the Super Admin.
    const people = campaign.members
      .filter((m) => m.user.role.name !== "SUPER_ADMIN" && (isSuper || m.user.userType !== "EXTERNAL"))
      .map((m) => m.user.name?.trim() || m.user.email)
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));

    const links: SheetItem[] = campaign.sheets.map((s) => ({ id: s.id, title: s.title, url: s.url }));

    const raiserNames = await namesByIds(campaign.goals.map((g) => g.createdById));
    const goals: GoalItem[] = campaign.goals.map((g) => toGoalItem(g, raiserNames));

    const creators: CreatorItem[] = campaign.creators.map((c) => ({
      id: c.id,
      name: c.name,
      handleLinks: c.handleLinks,
      remarks: c.remarks,
      contentStatus: c.contentStatus,
      contract: c.contract,
      trackerTool: c.trackerTool,
      autoDm: c.autoDm,
      payoutStructure: c.payoutStructure,
      // Stored encrypted; only members of this space get here.
      credentials: decryptField(c.credentials),
      followups: c.followups,
      updatedAtLabel: fmtDate(c.updatedAt),
    }));

    const interviews: InterviewItem[] = campaign.interviews.map((it) => ({
      id: it.id,
      name: it.name,
      profileLinks: it.profileLinks,
      status: it.status,
      rating: it.rating,
      notes: it.notes,
      contact: it.contact,
      callOnISO: it.callOn ? it.callOn.toISOString().slice(0, 10) : null,
      updatedAtLabel: fmtDate(it.updatedAt),
    }));

    const applications: ApplicationItem[] = campaign.applications.map((a) => ({
      id: a.id,
      dateISO: a.date ? a.date.toISOString().slice(0, 10) : null,
      newApplicants: a.newApplicants,
      reviewed: a.reviewed,
      rejected: a.rejected,
      messaged: a.messaged,
    }));

    return (
      <CampaignView
        campaignId={campaign.id}
        campaignName={campaign.name}
        kind={campaign.kind}
        sheets={links}
        goals={goals}
        people={people}
        externalNotes={campaign.externalNotes ?? ""}
        externalMeta={
          campaign.externalNotesUpdatedAt
            ? { by: campaign.externalNotesByName, at: campaign.externalNotesUpdatedAt.toISOString() }
            : null
        }
        creators={creators}
        interviews={interviews}
        applications={applications}
      />
    );
  }

  // ── Landing: the campaigns this user can see ──
  const campaigns = await prisma.campaign.findMany({
    where: isSuper ? {} : { members: { some: { userId: user.id } } },
    orderBy: { name: "asc" },
    include: { _count: { select: { sheets: true } } },
  });

  return (
    <div>
      <h1 style={{ fontSize: "clamp(30px,5vw,42px)", marginBottom: 10 }}>Spaces</h1>
      <p className="serif muted" style={{ fontSize: 18, margin: "0 0 30px", maxWidth: "56ch" }}>
        Each space keeps its goals, links, and notes in one place, private to its members. Pick a space to open it.
      </p>

      {campaigns.length === 0 ? (
        <p className="muted serif" style={{ fontSize: 17 }}>
          {canCreate
            ? "No spaces yet - create one with the “+” next to Spaces in the sidebar."
            : "You’re not part of any spaces yet. Ask a space member to add you."}
        </p>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: 16 }}>
          {campaigns.map((c) => (
            <Link key={c.id} href={spaceHref(c)} style={{ textDecoration: "none" }}>
              <div className="card" style={{ padding: "22px 22px", height: "100%" }}>
                <h2 style={{ fontSize: 19, textTransform: "uppercase", letterSpacing: "0.01em" }}>{c.name}</h2>
                <p className="faint" style={{ fontSize: 13, margin: "8px 0 0" }}>
                  {c._count.sheets} link{c._count.sheets === 1 ? "" : "s"}
                </p>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

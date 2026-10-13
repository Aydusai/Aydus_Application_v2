import { redirect } from "next/navigation";
import { requireUser, can, namesByIds, fmtDate, today } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { spaceHref } from "@/lib/space-url";
import { decryptField } from "@/lib/secret-box";
import { CampaignView, type SheetItem } from "./sheets-client";
import type { GoalItem } from "./goals-client";
import { toGoalItem } from "./goal-item";
import type { CreatorItem } from "./creators-client";
import type { InterviewItem, ApplicationItem } from "./calls-client";
import { ProjectsGrid, type ProjectCard, type ProjectStatus } from "./projects-client";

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
    if (!campaign) redirect("/projects");
    // An old id link, /projects/..., /campaigns/... or /divisions/...: forward
    // to the project's own /<slug> address so there's one URL per project.
    // (The /<slug> route renders this page with k=PROJECT.)
    if (campaign.slug && (!space || k !== "PROJECT")) {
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
        canDelete={canCreate}
      />
    );
  }

  // ── Landing: every project this user can see, as cards ──
  const campaigns = await prisma.campaign.findMany({
    where: isSuper ? {} : { members: { some: { userId: user.id } } },
    orderBy: [{ order: "asc" }, { name: "asc" }],
    select: {
      id: true, name: true, slug: true, kind: true,
      _count: { select: { members: true } },
      goals: { select: { format: true, current: true, target: true, deadline: true } },
    },
  });

  const now = today();
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const projects: ProjectCard[] = campaigns.map((c) => {
    // The same "finished" rule as the goals table: a CHECK goal is done at 1,
    // a PERCENT goal at 100, a NUMBER goal at its target.
    const done = (g: (typeof c.goals)[number]) =>
      g.format === "CHECK" ? g.current >= 1 : g.format === "PERCENT" ? g.current >= 100 : g.current >= g.target;
    const open = c.goals.filter((g) => !done(g));
    const overdue = open.some((g) => g.deadline && g.deadline < now);
    const next = open.map((g) => g.deadline).filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0];
    const status: ProjectStatus =
      c.goals.length === 0 ? "NO_GOALS" : open.length === 0 ? "DONE" : overdue ? "AT_RISK" : "ON_TRACK";
    return {
      id: c.id,
      name: c.name,
      href: spaceHref(c),
      kind: c.kind === "CAMPAIGN" ? "CAMPAIGN" : "DIVISION",
      status,
      pct: c.goals.length ? Math.round(((c.goals.length - open.length) / c.goals.length) * 100) : 0,
      openGoals: open.length,
      totalGoals: c.goals.length,
      members: c._count.members,
      nextDue: next ? `${next.getUTCDate()} ${MON[next.getUTCMonth()]}` : null,
    };
  });

  return (
    <div className="studio-page">
      <ProjectsGrid projects={projects} canCreate={canCreate} />
    </div>
  );
}

import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, can, parseSheetUrl } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { CampaignView, type SheetItem } from "./sheets-client";
import type { GoalItem, GoalLogItem } from "./goals-client";

export default async function SheetsPage({
  searchParams,
}: {
  searchParams: Promise<{ c?: string }>;
}) {
  const user = await requireUser();
  const { c } = await searchParams;
  const isSuper = user.role === "SUPER_ADMIN";
  const canCreate = can(user, "sheets.manage");

  // ── A specific campaign ──
  if (c) {
    const campaign = await prisma.campaign.findUnique({
      where: { id: c },
      include: {
        sheets: { orderBy: { title: "asc" } },
        members: { select: { userId: true } },
        goals: { orderBy: { order: "asc" } },
      },
    });
    if (!campaign) redirect("/sheets");

    const isMember = campaign.members.some((m) => m.userId === user.id);
    if (!isSuper && !isMember) redirect("/?denied=1");

    const sheets: SheetItem[] = campaign.sheets.map((s) => {
      const p = parseSheetUrl(s.url);
      return { id: s.id, title: s.title, description: s.description, embedUrl: p.embedUrl, editUrl: p.editUrl };
    });

    const goals: GoalItem[] = campaign.goals.map((g) => ({
      id: g.id,
      title: g.title,
      description: g.description,
      owner: g.owner,
      format: g.format as GoalItem["format"],
      unit: g.unit,
      current: g.current,
      target: g.target,
      deadline: g.deadline ? g.deadline.toISOString() : null,
    }));

    // Campaign-wide update log (most recent changes across all goals).
    const goalIds = campaign.goals.map((g) => g.id);
    const rawLog = goalIds.length
      ? await prisma.goalUpdate.findMany({
          where: { goalId: { in: goalIds } },
          orderBy: { createdAt: "desc" },
          take: 25,
          include: { goal: { select: { title: true, format: true, unit: true } } },
        })
      : [];
    const log: GoalLogItem[] = rawLog.map((u) => ({
      id: u.id,
      goalTitle: u.goal.title,
      goalFormat: u.goal.format as GoalItem["format"],
      goalUnit: u.goal.unit,
      actorName: u.actorName,
      fromValue: u.fromValue,
      toValue: u.toValue,
      note: u.note,
      createdAt: u.createdAt.toISOString(),
    }));

    return (
      <div style={{ maxWidth: 980 }}>
        <CampaignView
          campaignId={campaign.id}
          campaignName={campaign.name}
          sheets={sheets}
          goals={goals}
          log={log}
          externalNotes={campaign.externalNotes ?? ""}
          externalMeta={
            campaign.externalNotesUpdatedAt
              ? { by: campaign.externalNotesByName, at: campaign.externalNotesUpdatedAt.toISOString() }
              : null
          }
        />
      </div>
    );
  }

  // ── Landing: the campaigns this user can see ──
  const campaigns = await prisma.campaign.findMany({
    where: isSuper ? {} : { members: { some: { userId: user.id } } },
    orderBy: { name: "asc" },
    include: { _count: { select: { sheets: true } } },
  });

  return (
    <div style={{ maxWidth: 980 }}>
      <h1 style={{ fontSize: "clamp(30px,5vw,42px)", marginBottom: 10 }}>Campaigns.</h1>
      <p className="serif muted" style={{ fontSize: 18, margin: "0 0 30px", maxWidth: "56ch" }}>
        Each campaign keeps its Google Sheets in one place, private to its members. Pick a campaign to open its sheets.
      </p>

      {campaigns.length === 0 ? (
        <p className="muted serif" style={{ fontSize: 17 }}>
          {canCreate
            ? "No campaigns yet — create one with the “+” next to Campaigns in the sidebar."
            : "You’re not part of any campaigns yet. Ask a campaign member to add you."}
        </p>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: 16 }}>
          {campaigns.map((c) => (
            <Link key={c.id} href={`/sheets?c=${c.id}`} style={{ textDecoration: "none" }}>
              <div className="card" style={{ padding: "22px 22px", height: "100%" }}>
                <h2 style={{ fontSize: 21 }}>{c.name}</h2>
                <p className="faint" style={{ fontSize: 13, margin: "8px 0 0" }}>
                  {c._count.sheets} sheet{c._count.sheets === 1 ? "" : "s"}
                </p>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

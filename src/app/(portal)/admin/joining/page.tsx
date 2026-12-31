import { redirect } from "next/navigation";
import { requireUser, can, isAdminAccess } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { AdminHead } from "../admin-client";
import { adminTabsFor } from "../tabs";
import { ashbySetup } from "@/lib/ashby";
import { JoiningList, type JoinerRow } from "./joining-client";

export const dynamic = "force-dynamic";

const DAY = 24 * 3600 * 1000;

/**
 * Administration › Joining: offers accepted in Ashby. Each card shows where
 * the person is (offer accepted → link sent → form filled and signed) against
 * their start date T: the agreement is due by T−7, and access goes out
 * between T−7 and T. An admin prepares the agreement and sends the link from
 * here; once they've filled it, they're onboarded under Employees.
 */
export default async function JoiningPage() {
  const user = await requireUser();
  if (!can(user, "users.manage") || !isAdminAccess(user)) redirect("/?denied=1");
  const [tabs, hires] = await Promise.all([
    adminTabsFor(user),
    prisma.ashbyHire.findMany({ orderBy: [{ startDate: "asc" }, { createdAt: "desc" }] }),
  ]);
  const userIds = hires.map((h) => h.userId).filter((x): x is string => !!x);
  const people = userIds.length
    ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, status: true, agreementSignedAt: true } })
    : [];
  const personById = new Map(people.map((p) => [p.id, p]));
  const today = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z").getTime();

  const rows: JoinerRow[] = hires.map((h) => {
    const p = h.userId ? personById.get(h.userId) : undefined;
    const start = h.startDate?.getTime() ?? null;
    return {
      id: h.id,
      name: h.name,
      email: h.email,
      phone: h.phone,
      jobTitle: h.jobTitle,
      department: h.department,
      startDate: h.startDate ? h.startDate.toISOString().slice(0, 10) : null,
      dueBy: start ? new Date(start - 7 * DAY).toISOString().slice(0, 10) : null,
      daysToStart: start ? Math.round((start - today) / DAY) : null,
      status: h.status as JoinerRow["status"],
      linkSentAt: h.linkSentAt?.toISOString() ?? null,
      userId: h.userId,
      signed: !!p?.agreementSignedAt,
      onboarded: p?.status === "ACTIVE",
      note: h.note,
      acceptedAt: h.createdAt.toISOString(),
    };
  });

  return (
    <div className="pg">
      <AdminHead userPermissions={user.permissions} accessTabs={tabs.accessTabs} approvalsPending={tabs.approvalsPending}
        sub="Offers accepted in Ashby. Prepare each person's agreement and send their joining link." />
      <JoiningList rows={rows} setup={ashbySetup()} webhookUrl={`${process.env.AUTH_URL || "https://team.aydus.co"}/api/ashby/webhook`} />
    </div>
  );
}

import { redirect } from "next/navigation";
import { requireUser, ensureDefaultBoard, defaultBoardName } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { SidebarNav } from "./sidebar";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();

  // Gate: anyone still on a temporary password must set their own before using
  // the portal. Read from the DB (not the session token) so it clears the
  // moment the password is changed.
  const account = await prisma.user.findUnique({
    where: { id: user.id },
    select: { mustChangePassword: true, status: true },
  });
  if (!account || account.status !== "ACTIVE") redirect("/login");
  if (account.mustChangePassword) redirect("/change-password");

  // Campaigns the user can see: Super Admin sees all; everyone else sees only
  // the campaigns they're a member of.
  const isSuper = user.role === "SUPER_ADMIN";
  const canCreateCampaign = user.permissions.includes("sheets.manage");
  const campaigns = await prisma.campaign.findMany({
    where: isSuper ? {} : { members: { some: { userId: user.id } } },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });

  // ── Kanban: personal board + shared boards + (for view-all) everyone's boards ──
  const kanbanCanManage = user.permissions.includes("kanban.manage");
  const kanbanViewAll = user.permissions.includes("kanban.view_all");

  const myBoardRow = await ensureDefaultBoard({ id: user.id, name: user.name, email: user.email ?? "" });
  const myBoard = { id: myBoardRow.id, name: defaultBoardName({ name: user.name, email: user.email ?? "" }) };

  const sharedRows = await prisma.board.findMany({
    where: { type: "CUSTOM", ...(kanbanViewAll ? {} : { members: { some: { userId: user.id } } }) },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });

  // Everyone else's personal boards — only for people who can view all boards.
  let teamBoards: { id: string; name: string }[] = [];
  if (kanbanViewAll) {
    const rows = await prisma.board.findMany({
      where: { type: "DEFAULT", ownerId: { not: user.id } },
      select: { id: true, owner: { select: { name: true, email: true } } },
    });
    teamBoards = rows
      .filter((r) => r.owner)
      .map((r) => ({ id: r.id, name: defaultBoardName(r.owner!) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  const kanban = { canManage: kanbanCanManage, myBoard, sharedBoards: sharedRows, teamBoards };

  return (
    <div className="portal-wrapper">
      <SidebarNav user={user} campaigns={campaigns} canCreateCampaign={canCreateCampaign} kanban={kanban} />
      <div className="portal-content">
        <main className="portal-main">{children}</main>
      </div>
    </div>
  );
}

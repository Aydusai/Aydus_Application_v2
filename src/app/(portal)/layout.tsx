import { redirect } from "next/navigation";
import { requireUser, ensureDefaultBoard, defaultBoardName } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { SidebarNav } from "./sidebar";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();

  const isSuper = user.role === "SUPER_ADMIN";
  const isExternal = user.userType === "EXTERNAL";
  const canCreateCampaign = user.permissions.includes("sheets.manage");
  const kanbanCanManage = user.permissions.includes("kanban.manage");

  // All of the layout's data in ONE parallel wave (was 5 sequential Neon round
  // trips, which stacked up into a visible lag on every navigation).
  //  - account   : temp-password / status gate (read live, not from the token)
  //  - campaigns  : sidebar campaign list
  //  - myBoardRow : the user's personal board (created on first need)
  //  - sharedRows : shared Kanban boards this person has been added to
  const [account, campaigns, myBoardRow, sharedRows] = await Promise.all([
    prisma.user.findUnique({
      where: { id: user.id },
      select: { mustChangePassword: true, status: true },
    }),
    prisma.campaign.findMany({
      where: isSuper ? {} : { members: { some: { userId: user.id } } },
      orderBy: [{ order: "asc" }, { name: "asc" }],
      select: { id: true, name: true },
    }),
    // External logins don't get a personal board.
    isExternal ? Promise.resolve(null) : ensureDefaultBoard({ id: user.id, name: user.name, email: user.email ?? "" }),
    // Shared boards are membership-only — there is no view across all of them.
    prisma.board.findMany({
      where: { type: "CUSTOM", members: { some: { userId: user.id } } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, createdById: true },
    }),
  ]);

  // Gate: anyone still on a temporary password must set their own before using
  // the portal; deactivated accounts are bounced to login.
  if (!account || account.status !== "ACTIVE") redirect("/login");
  if (account.mustChangePassword) redirect("/change-password");

  const myBoard = myBoardRow
    ? { id: myBoardRow.id, name: defaultBoardName({ name: user.name, email: user.email ?? "" }) }
    : null;
  // A shared board is managed by its creator, plus Manage-boards holders / Super Admin.
  const sharedBoards = sharedRows.map((r) => ({
    id: r.id,
    name: r.name,
    canManage: isSuper || kanbanCanManage || r.createdById === user.id,
  }));

  const kanban = { myBoard, sharedBoards };

  return (
    <div className="portal-wrapper">
      <SidebarNav user={user} campaigns={campaigns} canCreateCampaign={canCreateCampaign} kanban={kanban} />
      <div className="portal-content">
        <main className="portal-main">{children}</main>
      </div>
    </div>
  );
}

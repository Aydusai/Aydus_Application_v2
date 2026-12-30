import { redirect } from "next/navigation";
import { requireUser, ensureDefaultBoard, defaultBoardName, canCreateSpaces, ticketVisibleWhere, personalBoardsVisibleWhere } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { SidebarNav } from "./sidebar";
import { PortalTopbar, NotificationBell, SidebarProfile, type NotificationItem } from "./notifications";
import { EnvBanner } from "./env-banner";
import { AvatarPhotosProvider } from "./avatar";
import { avatarSrc } from "@/lib/avatar";
import { canManageAccess } from "@/lib/access/guard";
import { isPeopleManager, pendingApprovalsFor } from "@/lib/access/approvals";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();

  const isSuper = user.role === "SUPER_ADMIN";
  const isExternal = user.userType === "EXTERNAL";
  const canCreateCampaign = canCreateSpaces(user);

  // All of the layout's data in ONE parallel wave (was 5 sequential Neon round
  // trips, which stacked up into a visible lag on every navigation).
  //  - account   : temp-password / status gate (read live, not from the token)
  //  - campaigns  : sidebar campaign list
  //  - myBoardRow : the user's personal board (created on first need)
  //  - sharedRows : shared Kanban boards this person has been added to
  //  - teamRows   : other people's personal boards this person may see (personalBoardsVisibleWhere)
  const [account, campaigns, myBoardRow, sharedRows, teamRows, notifRows, unread, openTickets, assignees, photoRows] = await Promise.all([
    prisma.user.findUnique({
      where: { id: user.id },
      select: { mustChangePassword: true, status: true, sidebarLinkOrder: true, teamBoardOrder: true, designation: true, image: true },
    }),
    prisma.campaign.findMany({
      where: isSuper ? {} : { members: { some: { userId: user.id } } },
      orderBy: [{ order: "asc" }, { name: "asc" }],
      select: { id: true, name: true, kind: true, slug: true },
    }),
    // External logins don't get a personal board.
    isExternal ? Promise.resolve(null) : ensureDefaultBoard({ id: user.id, name: user.name, email: user.email ?? "" }),
    // Shared boards are membership-only; the Super Admin oversees all of them.
    prisma.board.findMany({
      where: { type: "CUSTOM", ...(isSuper ? {} : { members: { some: { userId: user.id } } }) },
      orderBy: { name: "asc" },
      select: { id: true, name: true, slug: true },
    }),
    // Personal boards: the Super Admin and "All team boards" see everyone's;
    // anyone else sees the boards of the people they manage, plus boards their
    // owners shared with them. A private board shows only to the people given access.
    !isExternal
      ? prisma.board.findMany({
          where: {
            type: "DEFAULT",
            ownerId: { not: user.id },
            ...personalBoardsVisibleWhere(user),
            owner: {
              // The Super Admin is the portal's own account, not a member of
              // staff - its board is left out here as it is from every other
              // people list. External logins stay hidden from everyone but it.
              role: { name: { not: "SUPER_ADMIN" } },
              // People who have left drop out of the menu. The board and its
              // tasks stay in the database - this hides a row, it doesn't
              // delete anyone's work, and it comes back if they're set active.
              status: "ACTIVE",
              ...(isSuper ? {} : { userType: "EMPLOYEE" }),
            },
          },
          select: { id: true, slug: true, owner: { select: { id: true, name: true, email: true } } },
        })
      : Promise.resolve([] as { id: string; slug: string | null; owner: { id: string; name: string | null; email: string } | null }[]),
    // The bell: recent items, newest first, plus the unread count for the badge.
    prisma.notification.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { id: true, message: true, href: true, readAt: true, createdAt: true },
    }),
    prisma.notification.count({ where: { userId: user.id, readAt: null } }),
    // Open tickets you can see (raised by you or assigned to you), for the count beside "Tickets".
    isExternal
      ? Promise.resolve(0)
      : prisma.ticket.count({ where: { status: "UNRESOLVED", ...ticketVisibleWhere(user.id) } }),
    // Who "Add task" can give work to: active staff, as on the Dashboard.
    isExternal
      ? Promise.resolve([] as { id: string; name: string | null; email: string }[])
      : prisma.user.findMany({
          where: { status: "ACTIVE", userType: "EMPLOYEE", role: { name: { not: "SUPER_ADMIN" } } },
          orderBy: { name: "asc" },
          select: { id: true, name: true, email: true },
        }),
    // Profile photos, for every avatar in the portal (only people who have one).
    prisma.user.findMany({ where: { image: { not: null } }, select: { id: true, image: true, name: true, email: true } }),
  ]);

  // Gate: anyone still on a temporary password must set their own before using
  // the portal; deactivated accounts are bounced to login.
  if (!account || account.status !== "ACTIVE") redirect("/login");
  if (account.mustChangePassword) redirect("/change-password");

  const myBoard = myBoardRow
    ? { id: myBoardRow.id, slug: myBoardRow.slug ?? null, name: "Kanban Board" }
    : null;
  // Every member of a shared board has full access to it, Spaces-style - and
  // this query only returns boards the person is a member of (or all of them,
  // for the Super Admin), so the "⋯" people menu applies to every row here.
  const sharedBoards = sharedRows.map((r) => ({ id: r.id, slug: r.slug ?? null, name: r.name, canManage: true }));

  const teamBoards = teamRows
    .filter((r) => r.owner)
    .map((r) => ({ id: r.id, slug: r.slug ?? null, name: defaultBoardName(r.owner!), ownerId: r.owner!.id }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const kanban = { myBoard, sharedBoards, teamBoards };

  // Tool access lives under Administration now (Apps, Job roles, Approvals, and
  // each person's page). Access admins reach Administration through it; people
  // who manage someone get the Approvals screen when a request waits on them.
  // Best-effort: a failure here hides the link rather than breaking every page.
  let toolAccess: { href: string; pending: number; manage: boolean } | null = null;
  if (user.userType !== "EXTERNAL") {
    try {
      const admin = canManageAccess(user);
      if (admin || (await isPeopleManager(user.id))) {
        const pending = (await pendingApprovalsFor(user.id)).length;
        if (admin || pending > 0) toolAccess = { href: admin ? "/admin/employees" : "/admin/approvals", pending, manage: admin };
      }
    } catch (err) {
      console.error("tool access link:", err);
    }
  }

  // A notification opens with who did it ("Akshara Sharma assigned..." or
  // their email); when that's someone with a photo, the row shows it.
  const photoPeople = photoRows.flatMap((r) => [r.name?.trim(), r.email].filter((k): k is string => !!k && k.length > 2).map((k) => ({ key: k, id: r.id })))
    .sort((a, b) => b.key.length - a.key.length);
  const actorOf = (message: string): string | undefined => {
    const hits = photoPeople.filter((p) => message.startsWith(p.key) && !/[\w@.]/.test(message.charAt(p.key.length)));
    if (!hits.length) return undefined;
    const best = hits.filter((h) => h.key.length === hits[0].key.length);
    // Two people with the same name: no guess.
    return new Set(best.map((h) => h.id)).size === 1 ? best[0].id : undefined;
  };
  const notifications: NotificationItem[] = notifRows.map((n) => ({
    id: n.id,
    actorId: actorOf(n.message),
    message: n.message,
    href: n.href,
    at: n.createdAt.toISOString(),
    read: n.readAt !== null,
  }));

  const photos: Record<string, string> = {};
  for (const r of photoRows) {
    const src = avatarSrc(r.id, r.image);
    if (src) photos[r.id] = src;
  }

  // The line under your name: your designation (External for external logins;
  // the Super Admin account reads "Super Admin" until it has a designation).
  // No designation, no line. There's no Admin / Employee preset any more.
  const meLabel = user.userType === "EXTERNAL"
    ? "External"
    : account?.designation?.trim() || (user.role === "SUPER_ADMIN" ? "Super Admin" : "");
  const me = {
    id: user.id,
    photo: avatarSrc(user.id, account.image),
    name: user.name?.trim() || user.email || "You",
    initials: (user.name?.trim() || user.email || "U").split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase(),
    label: meLabel,
    designation: account?.designation ?? null,
  };

  return (
    <AvatarPhotosProvider photos={photos}>
    <div className="portal-wrapper">
      <SidebarNav
        user={user}
        campaigns={campaigns}
        canCreateCampaign={canCreateCampaign}
        kanban={kanban}
        sidebarLinkOrder={account?.sidebarLinkOrder ?? null}
        teamBoardOrder={account?.teamBoardOrder ?? null}
        designation={account?.designation ?? null}
        accessLabel={meLabel}
        openTicketCount={openTickets}
        assignees={assignees.map((a) => ({ id: a.id, name: a.name?.trim() || a.email }))}
        toolAccess={toolAccess}
        bell={<NotificationBell items={notifications} unread={unread} inMenu />}
        profile={<SidebarProfile me={me} />}
        profileCompact={<SidebarProfile me={me} compact />}
      />
      <div className="portal-content">
        {/* Top-right on every page. On mobile this bar goes fixed and overlays
            the sidebar's own header rather than stacking a second bar. */}
        <PortalTopbar items={notifications} unread={unread} me={me} />
        <main className="portal-main">{children}</main>
      </div>
      <EnvBanner />
    </div>
    </AvatarPhotosProvider>
  );
}

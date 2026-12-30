import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser, isAdminAccess, ensureDefaultBoard } from "@/lib/core";
import { AdminHead } from "../admin-client";
import { adminTabsFor } from "../tabs";
import { BoardsAccess, type BoardRow, type Person } from "./boards-client";

export const dynamic = "force-dynamic";

/**
 * Team boards access (admins): make a person's board private, so only they
 * (and whoever is given access) see it, and give named people access to it.
 */
// Hidden: the tab is gone and the page sends people to Administration. Each
// person now shares their own board from the menu (who can see your board).
// The code below is kept in case it comes back; set this to true to show it.
const SHOW_ADMIN_BOARDS = false;

export default async function AdminBoardsPage() {
  const user = await requireUser();
  if (!SHOW_ADMIN_BOARDS) redirect("/admin");
  if (!isAdminAccess(user)) redirect("/?denied=1");

  const staff = await prisma.user.findMany({
    where: { status: "ACTIVE", deletedAt: null, userType: "EMPLOYEE", role: { name: { not: "SUPER_ADMIN" } } },
    select: { id: true, name: true, email: true, designation: true },
    orderBy: { name: "asc" },
  });
  // Everyone gets a board row, even if they've never opened their board.
  const existing = await prisma.board.findMany({ where: { type: "DEFAULT", ownerId: { in: staff.map((s) => s.id) } }, select: { ownerId: true } });
  const have = new Set(existing.map((b) => b.ownerId));
  for (const s of staff) if (!have.has(s.id)) await ensureDefaultBoard(s);

  const boards = await prisma.board.findMany({
    where: { type: "DEFAULT", ownerId: { in: staff.map((s) => s.id) } },
    select: { id: true, slug: true, ownerId: true, isPrivate: true, members: { select: { userId: true } } },
  });
  const byOwner = new Map(boards.map((b) => [b.ownerId, b]));
  const people: Person[] = staff.map((s) => ({ id: s.id, name: s.name?.trim() || s.email }));
  const rows: BoardRow[] = staff.flatMap((s) => {
    const b = byOwner.get(s.id);
    if (!b) return [];
    return [{
      boardId: b.id, ownerId: s.id, name: s.name?.trim() || s.email, designation: s.designation ?? "",
      href: b.slug ? `/${b.slug}` : `/${s.id}`, isPrivate: b.isPrivate, access: b.members.map((m) => m.userId),
    }];
  });

  return (
    <div className="pg">
      <AdminHead userPermissions={user.permissions} {...(await adminTabsFor(user))}
        sub="Who can see each person's board. A private board is seen only by its owner and the people you give access." />
      <div className="pg-body">
        <BoardsAccess rows={rows} people={people} />
      </div>
    </div>
  );
}

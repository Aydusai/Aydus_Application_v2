"use server";

// "Who can see your board": the owner of a personal board sees who has access
// to it and gives anyone else view or edit access. Anyone who can open a
// teammate's board sees the same list for it; only its owner or the Super
// Admin can change it. Managers, "All team boards"
// and admins are fixed (they come from elsewhere and can't be removed here).
// Grants reuse BoardMember on the personal board, with its level.
import { isSharedLogin } from "@/lib/shared-login";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser, ensureDefaultBoard, audit, boardLevelOf, personalBoardLevel, isManagerOf, can, type BoardLevel } from "@/lib/core";

export type BoardAccessRow = {
  id: string;
  name: string;
  /** Why they have access: "Your manager", "All team boards", "Admin" or "Given access". */
  reason: string;
  level: BoardLevel;
  /** Fixed rows come from elsewhere and can't be changed here. */
  fixed: boolean;
  /** Their job title, when they've set one. */
  title: string | null;
};
export type BoardAccessData = {
  ok: true;
  /** The board's owner, shown first (always has full access). */
  owner: { id: string; name: string; title: string | null };
  rows: BoardAccessRow[];
  /** Who the owner can still give access to. */
  people: { id: string; name: string; title: string | null }[];
  isPrivate: boolean;
  /** Whether the viewer may give, change or take back access (owner or Super Admin). */
  canManage: boolean;
  /** Whether this is the viewer's own board. */
  mine: boolean;
};
type Fail = { ok: false; message: string };

// The shared Super Admin login is the portal's own account: it's left out of
// people lists everywhere, so it's left out here too.
const SHARED_ADMIN_EMAIL = (process.env.SUPER_ADMIN_EMAIL || "hi@aydus.co").toLowerCase();
const nameOf = (u: { name: string | null; email: string }) => u.name?.trim() || u.email;
// Staff who can be given access: active, not external, not the Super Admin account.
const STAFF = { status: "ACTIVE", deletedAt: null, userType: "EMPLOYEE", role: { name: { not: "SUPER_ADMIN" } } } as const;

type Target = {
  user: Awaited<ReturnType<typeof requireUser>>;
  board: { id: string; isPrivate: boolean; ownerId: string };
  /** The owner or the Super Admin: may give, change and take back access. */
  canManage: boolean;
};

// The board to look at: the signed-in person's own (no boardId), or another
// person's personal board that they can open (a team board in the menu).
async function targetBoard(boardId?: string): Promise<Target | null> {
  const user = await requireUser();
  const isSuper = user.role === "SUPER_ADMIN";
  if (!boardId) {
    if (user.userType === "EXTERNAL") return null;
    const b = await ensureDefaultBoard({ id: user.id, name: user.name, email: user.email ?? "" });
    const board = await prisma.board.findUnique({ where: { id: b.id }, select: { id: true, isPrivate: true } });
    return board ? { user, board: { ...board, ownerId: user.id }, canManage: true } : null;
  }
  if (typeof boardId !== "string") return null;
  const board = await prisma.board.findFirst({
    where: { id: boardId, type: "DEFAULT", ownerId: { not: null } },
    select: { id: true, isPrivate: true, ownerId: true, owner: { select: { userType: true, role: { select: { name: true } } } }, members: { where: { userId: user.id }, select: { level: true } } },
  });
  if (!board?.ownerId) return null;
  const isOwner = board.ownerId === user.id;
  const level = personalBoardLevel({
    isSuper, isOwner,
    staffOwner: board.owner?.userType === "EMPLOYEE" && board.owner?.role?.name !== "SUPER_ADMIN",
    isPrivate: board.isPrivate,
    allTeamBoards: can(user, "kanban.view_team"),
    isManager: await isManagerOf(user.id, board.ownerId),
    grant: board.members[0]?.level ?? null,
  });
  if (!level) return null;
  return { user, board: { id: board.id, isPrivate: board.isPrivate, ownerId: board.ownerId }, canManage: isSuper || isOwner };
}

/** Everyone who can see a personal board (yours when no boardId), and who else its owner could share it with. */
export async function listMyBoardAccessAction(boardId?: string): Promise<BoardAccessData | Fail> {
  const t = await targetBoard(boardId);
  if (!t) return { ok: false, message: boardId ? "You can't open that board." : "You don't have a board." };
  const { user, board, canManage } = t;
  const ownerId = board.ownerId;
  const mine = ownerId === user.id;

  const teamKey = { permission: { key: "kanban.view_team" } };
  const [self, allTeam, admins, grants, staff] = await Promise.all([
    prisma.user.findUnique({
      where: { id: ownerId },
      select: {
        name: true, email: true, designation: true,
        manager: { select: { id: true, name: true, email: true, status: true, designation: true } },
        managers: { select: { manager: { select: { id: true, name: true, email: true, status: true, designation: true } } } },
      },
    }),
    // "All team boards", from the person's role or their own toggles.
    prisma.user.findMany({
      where: { ...STAFF, id: { not: ownerId }, OR: [{ userPermissions: { some: teamKey } }, { role: { permissions: { some: teamKey } } }] },
      select: { id: true, name: true, email: true, designation: true },
    }),
    prisma.user.findMany({
      where: { status: "ACTIVE", role: { name: "SUPER_ADMIN" }, id: { not: ownerId } },
      select: { id: true, name: true, email: true, designation: true },
    }),
    prisma.boardMember.findMany({
      where: { boardId: board.id, userId: { not: ownerId } },
      select: { level: true, user: { select: { id: true, name: true, email: true, status: true, deletedAt: true, designation: true } } },
    }),
    prisma.user.findMany({ where: { ...STAFF, id: { not: ownerId } }, select: { id: true, name: true, email: true, designation: true }, orderBy: { name: "asc" } }),
  ]);

  const rows: BoardAccessRow[] = [];
  const seen = new Set<string>();
  const titleOf = (u: { designation?: string | null }) => u.designation?.trim() || null;
  const add = (u: { id: string; name: string | null; email: string; designation?: string | null }, reason: string, level: BoardLevel, fixed: boolean) => {
    if (seen.has(u.id)) return;
    seen.add(u.id);
    rows.push({ id: u.id, name: nameOf(u), reason, level, fixed, title: titleOf(u) });
  };
  // A private board is closed to managers and "All team boards" (it was made
  // private before this screen existed); only the people given access see it.
  if (!board.isPrivate) {
    const mgrs = [self?.manager, ...(self?.managers ?? []).map((m) => m.manager)]
      .filter((m): m is { id: string; name: string | null; email: string; status: string; designation: string | null } => !!m && m.status === "ACTIVE" && m.id !== ownerId);
    for (const m of mgrs) add(m, mine ? "Your manager" : "Manager", "EDIT", true);
    for (const u of allTeam.sort((a, b) => nameOf(a).localeCompare(nameOf(b)))) add(u, "All team boards", "EDIT", true);
  }
  for (const a of admins) if (a.email.toLowerCase() !== SHARED_ADMIN_EMAIL) add(a, "Admin", "EDIT", true);
  const given = grants
    .filter((g) => g.user.status === "ACTIVE" && !g.user.deletedAt && !seen.has(g.user.id))
    .sort((a, b) => nameOf(a.user).localeCompare(nameOf(b.user)));
  for (const g of given) add(g.user, "Given access", boardLevelOf(g.level), false);

  const people = !canManage ? [] : staff.filter((u) => !seen.has(u.id) && !isSharedLogin(u)).map((u) => ({ id: u.id, name: nameOf(u), title: titleOf(u) }));
  const owner = { id: ownerId, name: self ? nameOf(self) : "Owner", title: self ? titleOf(self) : null };
  return { ok: true, owner, rows, people, isPrivate: board.isPrivate, canManage, mine };
}

/** Give someone access to a board (yours, or any as Super Admin), or change what they can do there. */
export async function setMyBoardAccessAction(userId: string, level: string, boardId?: string): Promise<{ ok: true } | Fail> {
  const t = await targetBoard(boardId);
  if (!t) return { ok: false, message: "You can't open that board." };
  if (!t.canManage) return { ok: false, message: "Only the board's owner or an admin can change this." };
  const { user, board } = t;
  if (typeof userId !== "string" || !userId || userId === board.ownerId) return { ok: false, message: "Pick someone else." };
  if (level !== "VIEW" && level !== "EDIT") return { ok: false, message: "Pick Can view or Can edit." };
  const target = await prisma.user.findFirst({ where: { id: userId, ...STAFF }, select: { id: true, email: true } });
  if (!target) return { ok: false, message: "That person can't be given access." };
  await prisma.boardMember.upsert({
    where: { boardId_userId: { boardId: board.id, userId: target.id } },
    update: { level },
    create: { boardId: board.id, userId: target.id, level },
  });
  await audit({ actorId: user.id, actorEmail: user.email, action: "board.share", target: target.email, meta: { boardId: board.id, level } });
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Take back access given to a board (yours, or any as Super Admin). */
export async function removeMyBoardAccessAction(userId: string, boardId?: string): Promise<{ ok: true } | Fail> {
  const t = await targetBoard(boardId);
  if (!t) return { ok: false, message: "You can't open that board." };
  if (!t.canManage) return { ok: false, message: "Only the board's owner or an admin can change this." };
  const { user, board } = t;
  if (typeof userId !== "string" || !userId) return { ok: false, message: "Pick someone." };
  const gone = await prisma.boardMember.deleteMany({ where: { boardId: board.id, userId } });
  if (gone.count > 0) await audit({ actorId: user.id, actorEmail: user.email, action: "board.unshare", target: userId, meta: { boardId: board.id } });
  revalidatePath("/", "layout");
  return { ok: true };
}

"use server";

// "Who can see your board": the owner of a personal board sees who has access
// to it and gives anyone else view or edit access. Managers, "All team boards"
// and admins are fixed (they come from elsewhere and can't be removed here).
// Grants reuse BoardMember on the personal board, with its level.
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser, ensureDefaultBoard, audit, boardLevelOf, type BoardLevel } from "@/lib/core";

export type BoardAccessRow = {
  id: string;
  name: string;
  /** Why they have access: "Your manager", "All team boards", "Admin" or "Given access". */
  reason: string;
  level: BoardLevel;
  /** Fixed rows come from elsewhere and can't be changed here. */
  fixed: boolean;
};
export type BoardAccessData = {
  ok: true;
  rows: BoardAccessRow[];
  /** Who the owner can still give access to. */
  people: { id: string; name: string }[];
  isPrivate: boolean;
};
type Fail = { ok: false; message: string };

// The shared Super Admin login is the portal's own account: it's left out of
// people lists everywhere, so it's left out here too.
const SHARED_ADMIN_EMAIL = (process.env.SUPER_ADMIN_EMAIL || "hi@aydus.co").toLowerCase();
const nameOf = (u: { name: string | null; email: string }) => u.name?.trim() || u.email;
// Staff who can be given access: active, not external, not the Super Admin account.
const STAFF = { status: "ACTIVE", deletedAt: null, userType: "EMPLOYEE", role: { name: { not: "SUPER_ADMIN" } } } as const;

async function myBoard() {
  const user = await requireUser();
  if (user.userType === "EXTERNAL") return null;
  const b = await ensureDefaultBoard({ id: user.id, name: user.name, email: user.email ?? "" });
  const board = await prisma.board.findUnique({ where: { id: b.id }, select: { id: true, isPrivate: true } });
  return board ? { user, board } : null;
}

/** Everyone who can see the signed-in person's own board, and who else they could share it with. */
export async function listMyBoardAccessAction(): Promise<BoardAccessData | Fail> {
  const me = await myBoard();
  if (!me) return { ok: false, message: "You don't have a board." };
  const { user, board } = me;

  const teamKey = { permission: { key: "kanban.view_team" } };
  const [self, allTeam, admins, grants, staff] = await Promise.all([
    prisma.user.findUnique({
      where: { id: user.id },
      select: {
        manager: { select: { id: true, name: true, email: true, status: true } },
        managers: { select: { manager: { select: { id: true, name: true, email: true, status: true } } } },
      },
    }),
    // "All team boards", from the person's role or their own toggles.
    prisma.user.findMany({
      where: { ...STAFF, id: { not: user.id }, OR: [{ userPermissions: { some: teamKey } }, { role: { permissions: { some: teamKey } } }] },
      select: { id: true, name: true, email: true },
    }),
    prisma.user.findMany({
      where: { status: "ACTIVE", role: { name: "SUPER_ADMIN" }, id: { not: user.id } },
      select: { id: true, name: true, email: true },
    }),
    prisma.boardMember.findMany({
      where: { boardId: board.id, userId: { not: user.id } },
      select: { level: true, user: { select: { id: true, name: true, email: true, status: true, deletedAt: true } } },
    }),
    prisma.user.findMany({ where: { ...STAFF, id: { not: user.id } }, select: { id: true, name: true, email: true }, orderBy: { name: "asc" } }),
  ]);

  const rows: BoardAccessRow[] = [];
  const seen = new Set<string>();
  const add = (u: { id: string; name: string | null; email: string }, reason: string, level: BoardLevel, fixed: boolean) => {
    if (seen.has(u.id)) return;
    seen.add(u.id);
    rows.push({ id: u.id, name: nameOf(u), reason, level, fixed });
  };
  // A private board is closed to managers and "All team boards" (it was made
  // private before this screen existed); only the people given access see it.
  if (!board.isPrivate) {
    const mgrs = [self?.manager, ...(self?.managers ?? []).map((m) => m.manager)]
      .filter((m): m is { id: string; name: string | null; email: string; status: string } => !!m && m.status === "ACTIVE" && m.id !== user.id);
    for (const m of mgrs) add(m, "Your manager", "EDIT", true);
    for (const u of allTeam.sort((a, b) => nameOf(a).localeCompare(nameOf(b)))) add(u, "All team boards", "EDIT", true);
  }
  for (const a of admins) if (a.email.toLowerCase() !== SHARED_ADMIN_EMAIL) add(a, "Admin", "EDIT", true);
  const given = grants
    .filter((g) => g.user.status === "ACTIVE" && !g.user.deletedAt && !seen.has(g.user.id))
    .sort((a, b) => nameOf(a.user).localeCompare(nameOf(b.user)));
  for (const g of given) add(g.user, "Given access", boardLevelOf(g.level), false);

  const people = staff.filter((u) => !seen.has(u.id)).map((u) => ({ id: u.id, name: nameOf(u) }));
  return { ok: true, rows, people, isPrivate: board.isPrivate };
}

/** Give someone access to your own board, or change what they can do there. */
export async function setMyBoardAccessAction(userId: string, level: string): Promise<{ ok: true } | Fail> {
  const me = await myBoard();
  if (!me) return { ok: false, message: "You don't have a board." };
  const { user, board } = me;
  if (typeof userId !== "string" || !userId || userId === user.id) return { ok: false, message: "Pick someone else." };
  if (level !== "VIEW" && level !== "EDIT") return { ok: false, message: "Pick View only or Can edit." };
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

/** Take back access you gave to your own board. */
export async function removeMyBoardAccessAction(userId: string): Promise<{ ok: true } | Fail> {
  const me = await myBoard();
  if (!me) return { ok: false, message: "You don't have a board." };
  const { user, board } = me;
  if (typeof userId !== "string" || !userId) return { ok: false, message: "Pick someone." };
  const gone = await prisma.boardMember.deleteMany({ where: { boardId: board.id, userId } });
  if (gone.count > 0) await audit({ actorId: user.id, actorEmail: user.email, action: "board.unshare", target: userId, meta: { boardId: board.id } });
  revalidatePath("/", "layout");
  return { ok: true };
}

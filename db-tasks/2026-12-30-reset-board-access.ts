// Board access reset (30 Dec 2026), as asked: start everyone from the same
// simple rule. Afterwards each person sees their own board and the boards of
// the people they manage; the Super Admin still sees every board; anyone can
// share their own board again from the people icon beside it.
//  1. "All team boards" OFF for everyone except the Super Admin: the
//     kanban.view_team switch, plus weeklygoals.manage (the older switch folded
//     into it, which also opened every board). Per-person grants and any
//     non-Super-Admin role default.
//  2. Earlier "given access" on personal boards cleared (BoardMember rows on
//     DEFAULT boards only; members of shared boards and spaces are untouched).
//  3. Private personal boards made normal again (isPrivate = false).
// Nothing is lost: every removed row is written in full to the audit log
// (action "board_access.reset"), and the deploy snapshots the database first.
import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();
const KEYS = ["kanban.view_team", "weeklygoals.manage"];
const log = (target: string, meta: unknown) =>
  db.auditLog.create({ data: { actorId: null, actorEmail: "db-task", action: "board_access.reset", target, meta: JSON.stringify(meta) } });

async function main() {
  const perms = await db.permission.findMany({ where: { key: { in: KEYS } }, select: { id: true, key: true } });
  const permIds = perms.map((p) => p.id);
  const keyOf = new Map(perms.map((p) => [p.id, p.key]));

  const userGrants = await db.userPermission.findMany({
    where: { permissionId: { in: permIds }, user: { role: { name: { not: "SUPER_ADMIN" } } } },
    select: { userId: true, permissionId: true, grantedAt: true, user: { select: { name: true, email: true } } },
  });
  const roleGrants = await db.rolePermission.findMany({
    where: { permissionId: { in: permIds }, role: { name: { not: "SUPER_ADMIN" } } },
    select: { roleId: true, permissionId: true, role: { select: { name: true } } },
  });
  const shares = await db.boardMember.findMany({
    where: { board: { type: "DEFAULT" } },
    select: { boardId: true, userId: true, level: true, createdAt: true, board: { select: { name: true } }, user: { select: { email: true } } },
  });
  const privateBoards = await db.board.findMany({ where: { type: "DEFAULT", isPrivate: true }, select: { id: true, name: true } });

  await db.$transaction(async (tx) => {
    for (const g of userGrants) {
      await tx.userPermission.delete({ where: { userId_permissionId: { userId: g.userId, permissionId: g.permissionId } } });
    }
    for (const g of roleGrants) {
      await tx.rolePermission.delete({ where: { roleId_permissionId: { roleId: g.roleId, permissionId: g.permissionId } } });
    }
    for (const s of shares) {
      await tx.boardMember.delete({ where: { boardId_userId: { boardId: s.boardId, userId: s.userId } } });
    }
    if (privateBoards.length) {
      await tx.board.updateMany({ where: { id: { in: privateBoards.map((b) => b.id) } }, data: { isPrivate: false } });
    }
  });

  for (const g of userGrants) {
    await log(g.user.email, { removed: "userPermission", key: keyOf.get(g.permissionId), userId: g.userId, permissionId: g.permissionId, grantedAt: g.grantedAt });
    console.log(`Switch off: ${keyOf.get(g.permissionId)} for ${g.user.name ?? g.user.email}`);
  }
  for (const g of roleGrants) {
    await log(g.role.name, { removed: "rolePermission", key: keyOf.get(g.permissionId), roleId: g.roleId, permissionId: g.permissionId });
    console.log(`Role default off: ${keyOf.get(g.permissionId)} for role ${g.role.name}`);
  }
  for (const s of shares) {
    await log(s.user.email, { removed: "boardMember", boardId: s.boardId, board: s.board.name, userId: s.userId, level: s.level, createdAt: s.createdAt });
    console.log(`Access cleared: ${s.user.email} on ${s.board.name} (${s.level})`);
  }
  for (const b of privateBoards) {
    await log(b.id, { changed: "board.isPrivate", from: true, to: false, board: b.name });
    console.log(`Made not private: ${b.name}`);
  }
  console.log(`Done. ${userGrants.length} switches off, ${roleGrants.length} role defaults off, ${shares.length} shares cleared, ${privateBoards.length} boards made not private.`);
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => db.$disconnect());

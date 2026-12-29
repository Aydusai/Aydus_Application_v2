// Gives Sathya Bhargav Cheedella Admin access (asked for by Anuj on
// 2026-12-29: "make sure Satya is one of the admins"). Exactly what Admin ›
// Employees › Access › Admin does: adds every Admin permission. Touches this
// one account only, removes nothing, and stops if it can't find exactly one
// match. To undo: Admin › Employees › Sathya › Access › Employee.
import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();

const NAME = "Sathya";
// ADMIN_ACCESS_KEYS in src/lib/core.ts on 2026-12-29: every visible permission, plus tickets.view_all.
const ADMIN_KEYS = [
  "timeoff.request", "timeoff.approve", "timeoff.view_records", "kanban.view_team",
  "users.manage", "access.manage", "permissions.manage", "escalation.manage", "tickets.view_all",
];

async function main() {
  const matches = await db.user.findMany({
    where: { name: { contains: NAME, mode: "insensitive" }, status: "ACTIVE", deletedAt: null },
    select: { id: true, email: true, name: true, status: true, userType: true, role: { select: { name: true } } },
  });
  if (matches.length !== 1) {
    const similar = await db.user.findMany({ where: { name: { contains: "sat", mode: "insensitive" } }, select: { email: true, status: true } });
    console.log(`Expected one active account named ${NAME}, found ${matches.length}. Nothing changed. Similar: ${JSON.stringify(similar)}`);
    return;
  }
  const u = matches[0];
  if (u.role.name === "SUPER_ADMIN" || u.userType !== "EMPLOYEE" || u.status !== "ACTIVE") {
    console.log(`Not changed: ${u.email} is ${u.role.name} / ${u.userType} / ${u.status}.`);
    return;
  }
  const perms = await db.permission.findMany({ where: { key: { in: ADMIN_KEYS } }, select: { id: true, key: true } });
  const before = await db.userPermission.count({ where: { userId: u.id } });
  await db.userPermission.createMany({ data: perms.map((p) => ({ userId: u.id, permissionId: p.id })), skipDuplicates: true });
  const after = await db.userPermission.count({ where: { userId: u.id } });
  await db.auditLog.create({ data: { actorId: null, actorEmail: "db-task", action: "user.access", target: u.email, meta: JSON.stringify({ access: "ADMIN", reason: "requested by Anuj: Satya is an admin" }) } });
  console.log(`${u.name ?? u.email}: Admin. Permissions ${before} -> ${after} (${perms.map((p) => p.key).join(", ")}).`);
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => db.$disconnect());

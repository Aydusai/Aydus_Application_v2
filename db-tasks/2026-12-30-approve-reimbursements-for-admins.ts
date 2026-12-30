// The Employee / Admin "Access" preset is gone (30 Dec 2026): what someone can
// do is now just their permission switches. Two things used to be decided by
// "reads as Admin" (holds every core Admin permission) and now have a switch:
//   - Approve reimbursements (claims.approve, new): approving claims.
//   - Access provisioning (access.manage): managing Apps and roles.
// So nobody loses anything, this turns both switches ON for everyone who reads
// as Admin today. Add-only: it never removes or changes any other grant, and
// running it again changes nothing. The Super Admin account is skipped (its
// role already has every permission). It also makes sure the claims.approve
// permission row exists, in case the seed hasn't added it yet.
// To undo for someone: Administration > Employees > ... > Permissions.
import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();

// ADMIN_CORE_KEYS in src/lib/core.ts before 30 Dec 2026: every visible
// permission except access.manage, plus tickets.view_all.
const CORE_ADMIN_KEYS = [
  "timeoff.request", "timeoff.approve", "timeoff.view_records", "kanban.view_team",
  "users.manage", "permissions.manage", "escalation.manage", "tickets.view_all",
];
const GIVE = ["claims.approve", "access.manage"];

async function main() {
  await db.permission.upsert({
    where: { key: "claims.approve" },
    update: {},
    create: {
      key: "claims.approve",
      label: "Approve reimbursements",
      category: "Reimbursements",
      description: "Approve or reject reimbursement claims and mark them paid. They also get an email for each new claim.",
    },
  });
  const perms = await db.permission.findMany({ where: { key: { in: GIVE } }, select: { id: true, key: true } });
  if (perms.length !== GIVE.length) {
    console.log(`Expected ${GIVE.length} permissions, found ${perms.map((p) => p.key).join(", ")}. Nothing changed.`);
    return;
  }

  const users = await db.user.findMany({
    where: { deletedAt: null, role: { name: { not: "SUPER_ADMIN" } } },
    select: { id: true, email: true, name: true, status: true, userPermissions: { select: { permission: { select: { key: true } } } } },
  });
  const admins = users.filter((u) => {
    const keys = u.userPermissions.map((g) => g.permission.key);
    return CORE_ADMIN_KEYS.every((k) => keys.includes(k));
  });
  console.log(`${admins.length} of ${users.length} people read as Admin today.`);

  for (const u of admins) {
    const had = new Set(u.userPermissions.map((g) => g.permission.key));
    const missing = perms.filter((p) => !had.has(p.key));
    if (missing.length === 0) {
      console.log(`${u.name ?? u.email} (${u.status}): already has ${GIVE.join(", ")}.`);
      continue;
    }
    await db.$transaction([
      db.userPermission.createMany({ data: missing.map((p) => ({ userId: u.id, permissionId: p.id })), skipDuplicates: true }),
      db.auditLog.create({
        data: {
          actorId: null, actorEmail: "db-task", action: "user_permission.toggle", target: u.email,
          meta: JSON.stringify({ added: missing.map((p) => p.key), reason: "Admin preset removed: kept what Admin gave them" }),
        },
      }),
    ]);
    console.log(`${u.name ?? u.email} (${u.status}): added ${missing.map((p) => p.key).join(", ")}.`);
  }
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => db.$disconnect());

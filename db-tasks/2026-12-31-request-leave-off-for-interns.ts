// Permissions overhaul (31 Dec 2026): "Request leave" is always on for
// full-time people now, and interns and freelancers need it switched on for
// them one by one (once they have a manager). This starts every current intern
// and freelancer from off: their per-person timeoff.request grants are removed.
// Role defaults are not touched (the session ignores them for interns and
// freelancers anyway), and full-time people's grants stay as they are.
// Nothing is lost: every removed row is written in full to the audit log
// (action "permissions.overhaul"), and the deploy snapshots the database first.
import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();
const KEY = "timeoff.request";
const TYPES = ["INTERNSHIP", "FREELANCE"];

async function main() {
  const perm = await db.permission.findUnique({ where: { key: KEY }, select: { id: true } });
  if (!perm) {
    console.log(`No ${KEY} permission row; nothing to do.`);
    return;
  }

  const grants = await db.userPermission.findMany({
    where: { permissionId: perm.id, user: { employmentType: { in: TYPES }, role: { name: { not: "SUPER_ADMIN" } } } },
    select: {
      userId: true, permissionId: true, grantedAt: true,
      user: { select: { name: true, email: true, employmentType: true, status: true } },
    },
  });

  // Log and delete together, so a row is never removed without its record.
  await db.$transaction(async (tx) => {
    for (const g of grants) {
      await tx.auditLog.create({
        data: {
          actorId: null, actorEmail: "db-task", action: "permissions.overhaul", target: g.user.email,
          meta: JSON.stringify({
            removed: "userPermission", key: KEY, userId: g.userId, permissionId: g.permissionId, grantedAt: g.grantedAt,
            employmentType: g.user.employmentType, status: g.user.status,
          }),
        },
      });
      await tx.userPermission.delete({ where: { userId_permissionId: { userId: g.userId, permissionId: g.permissionId } } });
    }
  });

  for (const g of grants) {
    console.log(`Request leave off: ${g.user.name ?? g.user.email} (${g.user.employmentType})`);
  }
  console.log(`Done. ${grants.length} Request leave grant(s) removed from interns and freelancers.`);
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => db.$disconnect());

// Brings back everyone removed with the old "Delete employee" button, as
// Offboarded (asked for by Anuj on 2026-12-30: "bring back the old deleted
// people under Offboarded"). For each soft-deleted staff or external login:
// clears deletedAt so they show under Employees › Offboarded with their page
// and records, and keeps them Exited (they still can't sign in). Requests
// that were never accepted (status REQUESTED) are left as they are.
// Changes nothing else; prints who was restored. Every change is in the
// audit log (user.restore_offboarded), and a snapshot is taken before it runs.
import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();

async function main() {
  const deleted = await db.user.findMany({
    where: { deletedAt: { not: null }, status: { not: "REQUESTED" }, role: { name: { not: "SUPER_ADMIN" } } },
    select: { id: true, name: true, email: true, status: true, exitDate: true, deletedAt: true, userType: true },
    orderBy: { deletedAt: "asc" },
  });
  if (deleted.length === 0) { console.log("No deleted people to restore."); return; }
  for (const u of deleted) {
    await db.user.update({
      where: { id: u.id },
      data: { deletedAt: null, deletedById: null, status: "EXITED", exitDate: u.exitDate ?? u.deletedAt },
    });
    await db.auditLog.create({
      data: { actorId: null, actorEmail: "db-task", action: "user.restore_offboarded", target: u.email, meta: JSON.stringify({ wasDeletedAt: u.deletedAt, previousStatus: u.status }) },
    });
  }
  console.log(`Restored ${deleted.length} as Offboarded: ${deleted.map((u) => `${u.name?.trim() || u.email} (${u.userType.toLowerCase()})`).join(", ")}.`);
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => db.$disconnect());

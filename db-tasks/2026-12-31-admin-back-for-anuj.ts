// Administration (admin.access) and Edit Holidays (holidays.edit) back on for
// Anuj Gambhir, who lost Administration in the permissions overhaul (31 Dec 2026).
// Same pattern as the Sathya task. Also lists who holds Administration.
// Additive: only creates grants, logged to the audit log ("permissions.overhaul").
import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();
const KEYS = ["admin.access", "holidays.edit"];

async function main() {
  const people = await db.user.findMany({
    where: { name: { equals: "Anuj Gambhir", mode: "insensitive" }, status: "ACTIVE", deletedAt: null },
    select: { id: true, name: true, email: true },
  });
  if (people.length !== 1) { console.log(`Expected 1 matching person, found ${people.length}. Nothing changed.`); return; }
  const u = people[0];
  const perms = await db.permission.findMany({ where: { key: { in: KEYS } }, select: { id: true, key: true } });
  let added = 0;
  for (const p of perms) {
    const has = await db.userPermission.findUnique({ where: { userId_permissionId: { userId: u.id, permissionId: p.id } } }).catch(() => null);
    if (has) continue;
    await db.userPermission.create({ data: { userId: u.id, permissionId: p.id } });
    await db.auditLog.create({ data: { actorId: null, actorEmail: "db-task", action: "permissions.overhaul", target: u.email, meta: JSON.stringify({ granted: p.key }) } });
    added++;
  }
  console.log(`${u.name}: ${added} of ${KEYS.length} toggles switched on (found keys: ${perms.map((p) => p.key).join(", ")}).`);
}
// Report (read-only): who can open Administration now.
main().then(async () => {
  const supers = await db.user.findMany({ where: { role: { name: "SUPER_ADMIN" }, deletedAt: null }, select: { name: true } });
  const holders = await db.userPermission.findMany({ where: { permission: { key: "admin.access" }, user: { deletedAt: null } }, select: { user: { select: { name: true } } } });
  console.log(`Super Admin: ${supers.map((s) => s.name).join(", ") || "none"} · Administration switch: ${holders.map((h) => h.user.name).join(", ") || "none"}`);
}).catch((e) => { console.error(e); process.exit(1); }).finally(() => db.$disconnect());

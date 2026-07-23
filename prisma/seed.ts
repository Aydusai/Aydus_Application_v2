/**
 * Seed: create roles, permissions, default grants, and the bootstrap super admin.
 * Idempotent — safe to run repeatedly (upserts). Run: `npm run db:seed`.
 */
import { PrismaClient } from "@prisma/client";
import { PERMISSIONS, ROLES, DEFAULT_GRANTS } from "../src/lib/core";
import { hashPassword, DEFAULT_EMPLOYEE_PASSWORD } from "../src/lib/password";

const prisma = new PrismaClient();

async function main() {
  // 1) Permissions
  for (const p of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { key: p.key },
      update: { label: p.label, description: p.description, category: p.category },
      create: { key: p.key, label: p.label, description: p.description, category: p.category },
    });
  }

  // 2) Roles
  for (const r of ROLES) {
    await prisma.role.upsert({
      where: { name: r.name },
      update: { label: r.label, description: r.description, isSystem: r.isSystem },
      create: { name: r.name, label: r.label, description: r.description, isSystem: r.isSystem },
    });
  }

  const employeeRole = await prisma.role.findUniqueOrThrow({ where: { name: "EMPLOYEE" } });

  // Migrate any users with legacy roles (FOUNDER, HR) to EMPLOYEE
  const legacyRoles = await prisma.role.findMany({
    where: { name: { in: ["FOUNDER", "HR"] } },
  });
  for (const leg of legacyRoles) {
    await prisma.user.updateMany({
      where: { roleId: leg.id },
      data: { roleId: employeeRole.id },
    });
    await prisma.role.delete({ where: { id: leg.id } }).catch(() => {});
  }

  // 3) Default role → permission grants
  for (const [roleName, keys] of Object.entries(DEFAULT_GRANTS)) {
    const role = await prisma.role.findUnique({ where: { name: roleName } });
    if (!role) continue;
    for (const key of keys) {
      const perm = await prisma.permission.findUnique({ where: { key } });
      if (!perm) continue;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: perm.id } },
        update: {},
        create: { roleId: role.id, permissionId: perm.id },
      });
    }
  }

  // 4) Bootstrap super admin (from env)
  const email = (process.env.SUPER_ADMIN_EMAIL || "hi@aydus.co").toLowerCase();
  const superAdminRole = await prisma.role.findUniqueOrThrow({ where: { name: "SUPER_ADMIN" } });
  const joinDate = new Date(process.env.SUPER_ADMIN_JOIN_DATE || "2024-01-01");
  const entitlement = Number(process.env.DEFAULT_ANNUAL_LEAVES || 18);
  const defaultPasswordHash = hashPassword(DEFAULT_EMPLOYEE_PASSWORD);

  await prisma.user.upsert({
    where: { email },
    update: { roleId: superAdminRole.id, status: "ACTIVE", passwordHash: defaultPasswordHash },
    create: {
      email,
      name: process.env.SUPER_ADMIN_NAME || "Aydus Admin",
      status: "ACTIVE",
      joinDate: isNaN(joinDate.getTime()) ? new Date("2024-01-01") : joinDate,
      annualEntitlement: entitlement,
      roleId: superAdminRole.id,
      passwordHash: defaultPasswordHash,
    },
  });

  // Ensure all existing users without passwordHash get default password set
  const unhashedUsers = await prisma.user.findMany({ where: { passwordHash: null } });
  for (const u of unhashedUsers) {
    await prisma.user.update({
      where: { id: u.id },
      data: { passwordHash: defaultPasswordHash },
    });
  }

  console.log(`✓ Seeded ${PERMISSIONS.length} permissions, ${ROLES.length} roles, super admin: ${email}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

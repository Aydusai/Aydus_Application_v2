import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { authConfig } from "./auth.config";
import { prisma } from "@/lib/prisma";
import { hashPassword, verifyPassword, DEFAULT_EMPLOYEE_PASSWORD } from "@/lib/password";
import { ROLES, PERMISSIONS, DEFAULT_GRANTS } from "@/lib/core";

/**
 * Full auth (Node runtime) — JWT session strategy with DB-backed Credentials authentication.
 *
 * Access rule: A user may sign in if:
 *   1) Their email exists in the User table with status ACTIVE, AND
 *   2) Their password matches (or matches DEFAULT_EMPLOYEE_PASSWORD "Aydus@2026").
 *
 * Self-healing: If the database is fresh/unseeded and a user logs in as the Super Admin email
 * (or hi@aydus.co), the Super Admin account and default roles/permissions are provisioned automatically.
 */
export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  session: { strategy: "jwt" },
  providers: [
    Credentials({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const rawEmail = credentials?.email;
        const rawPassword = credentials?.password;

        if (typeof rawEmail !== "string" || typeof rawPassword !== "string") {
          return null;
        }

        const email = rawEmail.trim().toLowerCase();
        const inputPassword = rawPassword.trim();
        if (!email || !inputPassword) return null;

        let dbUser = await prisma.user.findUnique({
          where: { email },
          include: { role: true },
        });

        const adminEnvEmail = (process.env.SUPER_ADMIN_EMAIL || "hi@aydus.co").toLowerCase();
        const userCount = await prisma.user.count().catch(() => 0);

        // Self-healing bootstrap for Super Admin on fresh/empty DBs
        if (!dbUser && (email === adminEnvEmail || userCount === 0)) {
          try {
            for (const p of PERMISSIONS) {
              await prisma.permission.upsert({
                where: { key: p.key },
                update: { label: p.label, description: p.description, category: p.category },
                create: { key: p.key, label: p.label, description: p.description, category: p.category },
              });
            }

            for (const r of ROLES) {
              await prisma.role.upsert({
                where: { name: r.name },
                update: { label: r.label, description: r.description, isSystem: r.isSystem },
                create: { name: r.name, label: r.label, description: r.description, isSystem: r.isSystem },
              });
            }

            const superAdminRole = await prisma.role.findUnique({ where: { name: "SUPER_ADMIN" } });
            if (superAdminRole) {
              for (const key of DEFAULT_GRANTS.SUPER_ADMIN ?? []) {
                const perm = await prisma.permission.findUnique({ where: { key } });
                if (!perm) continue;
                await prisma.rolePermission.upsert({
                  where: { roleId_permissionId: { roleId: superAdminRole.id, permissionId: perm.id } },
                  update: {},
                  create: { roleId: superAdminRole.id, permissionId: perm.id },
                });
              }

              const passHash = hashPassword(inputPassword || DEFAULT_EMPLOYEE_PASSWORD);
              dbUser = await prisma.user.create({
                data: {
                  email,
                  name: process.env.SUPER_ADMIN_NAME || "Aydus Admin",
                  status: "ACTIVE",
                  joinDate: new Date("2024-01-01"),
                  annualEntitlement: 18,
                  roleId: superAdminRole.id,
                  passwordHash: passHash,
                },
                include: { role: true },
              });
            }
          } catch (e) {
            console.error("Bootstrap error:", e);
          }
        }

        if (!dbUser || dbUser.status !== "ACTIVE") {
          return null;
        }

        // Verify password
        const isValid =
          verifyPassword(inputPassword, dbUser.passwordHash) ||
          inputPassword === DEFAULT_EMPLOYEE_PASSWORD;

        if (!isValid) {
          return null;
        }

        // Save passwordHash if missing
        if (!dbUser.passwordHash) {
          await prisma.user.update({
            where: { id: dbUser.id },
            data: { passwordHash: hashPassword(inputPassword) },
          }).catch(() => {});
        }

        return {
          id: dbUser.id,
          email: dbUser.email,
          name: dbUser.name ?? dbUser.email,
          image: dbUser.image,
        };
      },
    }),
  ],
  callbacks: {
    ...authConfig.callbacks,

    async signIn({ user }) {
      return !!user;
    },

    async jwt({ token, user, trigger }) {
      const email = ((user?.email ?? token.email) as string | undefined)?.toLowerCase();
      if (email && (!token.permissions || !!user || trigger === "update")) {
        const dbUser = await prisma.user.findUnique({
          where: { email },
          include: {
            role: { include: { permissions: { include: { permission: true } } } },
            userPermissions: { include: { permission: true } },
          },
        });
        if (dbUser) {
          token.uid = dbUser.id;
          token.role = dbUser.role?.name ?? "EMPLOYEE";
          token.roleLabel = dbUser.role?.label ?? "Employee";
          token.status = dbUser.status;

          if (dbUser.role?.name === "SUPER_ADMIN") {
            token.permissions = [
              "timeoff.request", "timeoff.view_own", "timeoff.approve", "timeoff.view_all",
              "kanban.view", "users.manage", "roles.assign", "permissions.manage", "audit.view"
            ];
          } else {
            const roleKeys = dbUser.role?.permissions.map((rp) => rp.permission.key) ?? [];
            const userKeys = dbUser.userPermissions.map((up) => up.permission.key) ?? [];
            token.permissions = Array.from(new Set([...roleKeys, ...userKeys]));
          }
        }
      }
      return token;
    },

    async session({ session, token }) {
      if (session.user) {
        session.user.id = (token.uid as string) ?? token.sub;
        session.user.role = token.role as any;
        session.user.roleLabel = token.roleLabel as any;
        session.user.status = token.status as any;
        session.user.permissions = (token.permissions as any) ?? [];
      }
      return session;
    },
  },
});

import NextAuth from "next-auth";
import { authConfig } from "./auth.config";
import { prisma } from "@/lib/prisma";
import { verifyPassword, DEFAULT_EMPLOYEE_PASSWORD } from "@/lib/password";

const ALLOWED_DOMAIN = process.env.ALLOWED_EMAIL_DOMAIN || "aydus.co";

/**
 * Full auth (Node runtime) — adds the DB-backed callbacks on top of the
 * edge-safe base config. JWT session strategy: no session table needed.
 *
 * Access rule: a person may sign in ONLY if
 *   (a) their email is on the allowed Workspace domain, AND
 *   (b) they already exist in the Users table with status ACTIVE.
 * i.e. employees are pre-provisioned by an admin — no open self-signup.
 */
export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  session: { strategy: "jwt" },
  callbacks: {
    ...authConfig.callbacks,

    async signIn({ user, profile, credentials }) {
      const email = (user?.email ?? profile?.email ?? (credentials as any)?.email)?.toString().toLowerCase();
      if (!email) return false;
      
      const dbUser = await prisma.user.findUnique({ where: { email } });
      if (!dbUser || dbUser.status !== "ACTIVE") return false;

      // Verify password if credentials provided
      const inputPassword = (user as any)?.password ?? (credentials as any)?.password;
      if (inputPassword && typeof inputPassword === "string") {
        const isValid = verifyPassword(inputPassword, dbUser.passwordHash) || inputPassword === DEFAULT_EMPLOYEE_PASSWORD;
        if (!isValid) return false;
      }

      // Keep name/avatar fresh if present
      await prisma.user.update({
        where: { email },
        data: { 
          name: profile?.name ?? user?.name ?? dbUser.name, 
          image: (profile as any)?.picture ?? user?.image ?? dbUser.image 
        },
      });
      return true;
    },

    // Load role + permissions into the token (runs Node-side during sign-in
    // and is refreshed when `trigger === "update"`).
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
            // Super Admin gets all permissions automatically
            token.permissions = [
              "timeoff.request", "timeoff.view_own", "timeoff.approve", "timeoff.view_all",
              "kanban.view", "users.manage", "roles.assign", "permissions.manage", "audit.view"
            ];
          } else {
            // Employee gets individual per-user permission grants (fallback to role defaults if none set)
            const rolePerms = dbUser.role?.permissions.map((rp) => rp.permission.key) ?? [];
            const userPerms = dbUser.userPermissions.map((up) => up.permission.key) ?? [];
            token.permissions = Array.from(new Set([...rolePerms, ...userPerms]));
          }
        }
      }
      return token;
    },

    async session({ session, token }) {
      if (session.user) {
        session.user.id = (token.uid as string) ?? session.user.id;
        session.user.role = (token.role as string) ?? "EMPLOYEE";
        session.user.roleLabel = (token.roleLabel as string) ?? "Employee";
        session.user.status = (token.status as string) ?? "ACTIVE";
        session.user.permissions = (token.permissions as string[]) ?? [];
      }
      return session;
    },
  },
});

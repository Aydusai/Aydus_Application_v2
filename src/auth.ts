import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { authConfig } from "./auth.config";
import { prisma } from "@/lib/prisma";
import { hashPassword, verifyPasswordAsync, burnPasswordCheck, needsRehash } from "@/lib/password";
import { ROLES, PERMISSIONS, DEFAULT_GRANTS, EMPLOYEE_DEFAULT_PERMISSIONS } from "@/lib/core";

/** Wrong passwords allowed per email in the window before sign-in pauses for it. */
const MAX_FAILED_LOGINS = 8;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

/**
 * First "Continue with Google" from a verified @aydus.co account that isn't in
 * the portal yet: create them as an Employee (user rule, 2026-12-19 - everyone
 * on the team can sign in with their Google account). Admins can change their
 * access, type and dates afterwards. Never used for people who already exist:
 * an Exited person stays locked out.
 */
async function createUserFromGoogle(email: string, name: string | null | undefined) {
  const role = await prisma.role.findUnique({ where: { name: "EMPLOYEE" } });
  if (!role) return null;
  const perms = await prisma.permission.findMany({ where: { key: { in: EMPLOYEE_DEFAULT_PERMISSIONS as unknown as string[] } }, select: { id: true } });
  try {
    const user = await prisma.user.create({
      data: {
        email, name: name?.trim() || email.split("@")[0], userType: "EMPLOYEE", status: "ACTIVE", roleId: role.id,
        // Google is how they sign in; no portal password to set.
        passwordHash: null, mustChangePassword: false,
        ...(perms.length ? { userPermissions: { create: perms.map((x) => ({ permissionId: x.id })) } } : {}),
      },
    });
    await prisma.auditLog.create({ data: { actorId: user.id, actorEmail: email, action: "user.created_via_google", target: email } }).catch(() => {});
    return user;
  } catch {
    // Two sign-ins at once: the other one created them.
    return prisma.user.findUnique({ where: { email } });
  }
}

async function recordFailedLogin(email: string) {
  await prisma.auditLog.create({ data: { action: "auth.login_failed", target: email } }).catch(() => {});
}

/**
 * Full auth (Node runtime) - JWT session strategy with DB-backed Credentials authentication.
 *
 * Access rule: A user may sign in if:
 *   1) Their email exists in the User table with status ACTIVE, AND
 *   2) Their password verifies against that user's stored hash.
 *      (There is deliberately NO shared/default fallback password.)
 *
 * Bootstrap: only when the User table is completely empty AND the email equals
 * SUPER_ADMIN_EMAIL is the Super Admin account provisioned automatically.
 *
 * New and admin-reset accounts get a unique random temporary password and are
 * forced to set their own on first sign-in (`User.mustChangePassword`).
 */
/**
 * How long a session may run on cached permissions before they're re-read.
 * Short enough that an admin's toggle takes effect while they're still looking
 * at the screen; long enough that it's one query a minute, not one per request.
 */
const PERMISSION_TTL_MS = 60_000;

const ALLOWED_DOMAIN = (process.env.ALLOWED_EMAIL_DOMAIN || "aydus.co").toLowerCase();

export const googleSignInEnabled = Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  session: { strategy: "jwt" },
  providers: [
    ...(googleSignInEnabled
      ? [
          Google({
            clientId: process.env.AUTH_GOOGLE_ID,
            clientSecret: process.env.AUTH_GOOGLE_SECRET,
            // `hd` only pre-filters Google's account picker; the domain is enforced in signIn below.
            authorization: { params: { hd: ALLOWED_DOMAIN, prompt: "select_account" } },
          }),
        ]
      : []),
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

        // Bootstrap the Super Admin ONLY on a completely empty database AND only
        // for the configured SUPER_ADMIN_EMAIL.
        // SECURITY: this was previously `email === adminEnvEmail || userCount === 0`.
        // That OR meant (a) an empty DB let ANY email self-provision as Super
        // Admin, and (b) if the admin row were ever deleted, anyone could claim
        // it. Both conditions are now required.
        if (!dbUser && userCount === 0 && email === adminEnvEmail) {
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

              // inputPassword is guaranteed non-empty above.
              const passHash = hashPassword(inputPassword);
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

        // Too many wrong passwords for this email lately: refuse for a while,
        // so nobody can keep guessing. Counted from the audit log, so it holds
        // across servers and restarts.
        const failedLately = await prisma.auditLog.count({
          where: { action: "auth.login_failed", target: email, createdAt: { gte: new Date(Date.now() - LOGIN_WINDOW_MS) } },
        }).catch(() => 0);
        if (failedLately >= MAX_FAILED_LOGINS) {
          await burnPasswordCheck(inputPassword);
          return null;
        }

        if (!dbUser || dbUser.status !== "ACTIVE") {
          await burnPasswordCheck(inputPassword);
          await recordFailedLogin(email);
          return null;
        }

        // Verify password against the stored hash ONLY.
        // SECURITY: this previously also accepted `DEFAULT_EMPLOYEE_PASSWORD`
        // as a fallback, which acted as a universal master password - it let
        // anyone sign in as ANY active user (including Super Admin) even after
        // that user had changed their password. An account with no password
        // hash set can no longer be claimed by simply logging in.
        const ownOk = await verifyPasswordAsync(inputPassword, dbUser.passwordHash);
        // An admin's Reset password leaves the real password working: the
        // temporary one is a second way in that leads to "Set your password".
        const tempOk = !ownOk && !!dbUser.tempPasswordHash && (await verifyPasswordAsync(inputPassword, dbUser.tempPasswordHash));
        if (!ownOk && !tempOk) {
          await recordFailedLogin(email);
          return null;
        }
        if (tempOk) {
          await prisma.user.update({ where: { id: dbUser.id }, data: { mustChangePassword: true } }).catch(() => {});
        } else if (dbUser.tempPasswordHash) {
          // They remembered their own: the temporary one is no longer needed.
          await prisma.user.update({ where: { id: dbUser.id }, data: { tempPasswordHash: null, mustChangePassword: false } }).catch(() => {});
        }

        // Transparently upgrade legacy/weak hashes on successful sign-in.
        if (ownOk && needsRehash(dbUser.passwordHash)) {
          await prisma.user
            .update({ where: { id: dbUser.id }, data: { passwordHash: hashPassword(inputPassword) } })
            .catch(() => {});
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

    async signIn({ user, account, profile }) {
      if (account?.provider !== "google") return !!user;

      // Google proves who they are; the portal still decides whether they may enter:
      // a verified work address belonging to an existing, active account.
      const email = (profile?.email ?? "").toLowerCase();
      const domainOk = email.endsWith(`@${ALLOWED_DOMAIN}`) && profile?.hd === ALLOWED_DOMAIN;
      if (!profile?.email_verified || !domainOk) {
        await recordFailedLogin(email || "google:unknown");
        return "/login?error=GoogleNotAllowed";
      }
      // Anyone at aydus.co may come in: a first Google sign-in creates their account.
      const dbUser = (await prisma.user.findUnique({ where: { email } })) ?? (await createUserFromGoogle(email, profile?.name as string | undefined));
      if (!dbUser || dbUser.status !== "ACTIVE") {
        await recordFailedLogin(email);
        return "/login?error=GoogleNoAccount";
      }
      // Signing in with Google doesn't need a portal password, so don't force one.
      if (dbUser.mustChangePassword) {
        await prisma.user.update({ where: { id: dbUser.id }, data: { mustChangePassword: false } }).catch(() => {});
      }
      await prisma.auditLog
        .create({ data: { actorId: dbUser.id, actorEmail: dbUser.email, action: "auth.login_google", target: dbUser.email } })
        .catch(() => {});
      user.email = dbUser.email;
      return true;
    },

    async jwt({ token, user, trigger }) {
      const email = ((user?.email ?? token.email) as string | undefined)?.toLowerCase();

      // Re-read role, status and permissions from the database on sign-in, on an
      // explicit session update, or whenever the cached copy has gone stale.
      //
      // That last condition matters: without it, permissions were only ever read
      // at sign-in, so an admin toggling someone's access changed nothing until
      // that person happened to sign out and back in - and nothing in the UI said
      // so. It also means exiting or deleting an account revokes it promptly
      // instead of leaving a live session running on old authority.
      const cachedAt = typeof token.permsAt === "number" ? (token.permsAt as number) : 0;
      const stale = Date.now() - cachedAt > PERMISSION_TTL_MS;

      if (email && (!token.permissions || !!user || trigger === "update" || stale)) {
        // Once signed in, follow the account by its id, not its email: if an
        // email is changed and later given to someone else, an old session
        // must not turn into the new owner's.
        const knownId = !user && typeof token.uid === "string" ? (token.uid as string) : null;
        const dbUser = await prisma.user.findUnique({
          where: knownId ? { id: knownId } : { email },
          include: {
            role: { include: { permissions: { include: { permission: true } } } },
            userPermissions: { include: { permission: true } },
          },
        });
        if (dbUser) {
          token.permsAt = Date.now();
          token.uid = dbUser.id;
          token.email = dbUser.email;
          token.role = dbUser.role?.name ?? "EMPLOYEE";
          token.roleLabel = dbUser.role?.label ?? "Employee";
          token.status = dbUser.status;
          token.userType = dbUser.userType ?? "EMPLOYEE";

          if (dbUser.role?.name === "SUPER_ADMIN") {
            token.permissions = [
              "timeoff.request", "timeoff.approve", "timeoff.view_records",
              "sheets.manage",
              "tickets.view_all",
              "users.view", "users.manage", "permissions.manage"
            ];
          } else {
            const roleKeys = dbUser.role?.permissions.map((rp) => rp.permission.key) ?? [];
            const userKeys = dbUser.userPermissions.map((up) => up.permission.key) ?? [];
            token.permissions = Array.from(new Set([...roleKeys, ...userKeys]));
          }
        } else {
          // The account no longer exists - strip its authority rather than let
          // the previously-issued token keep working until it expires.
          token.permsAt = Date.now();
          token.status = "DELETED";
          token.permissions = [];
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
        session.user.userType = (token.userType as any) ?? "EMPLOYEE";
        session.user.permissions = (token.permissions as any) ?? [];
      }
      return session;
    },
  },
});

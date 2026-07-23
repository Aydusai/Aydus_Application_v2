import type { NextAuthConfig } from "next-auth";

/**
 * Edge-safe config (no database access and empty providers array) — used by middleware.ts.
 * Edge middleware only checks session presence via the `authorized` callback.
 */
export const authConfig = {
  secret: process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || "aydus-secret-key-2026-super-secure-production-key",
  trustHost: true,
  pages: { signIn: "/login" },
  providers: [],
  callbacks: {
    // Route protection for middleware: signed-in users only, except public paths.
    authorized({ auth, request }) {
      const { pathname } = request.nextUrl;
      const isPublic =
        pathname === "/login" ||
        pathname.startsWith("/api/auth") ||
        pathname.startsWith("/api/timeoff/decision") ||
        pathname.startsWith("/_next") ||
        pathname === "/favicon.ico";
      if (isPublic) return true;
      return !!auth?.user;
    },
  },
} satisfies NextAuthConfig;

import type { NextAuthConfig } from "next-auth";
import Credentials from "next-auth/providers/credentials";

const ALLOWED_DOMAIN = process.env.ALLOWED_EMAIL_DOMAIN || "aydus.co";

/**
 * Edge-safe config (no database access) — shared by the middleware and the
 * full Node-side auth. DB-dependent callbacks (signIn/jwt/session) live in
 * src/auth.ts so Prisma never runs on the edge.
 */
export const authConfig = {
  trustHost: true,
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (typeof credentials?.email === "string" && typeof credentials?.password === "string") {
          return { id: "temp", email: credentials.email.trim().toLowerCase(), password: credentials.password };
        }
        return null;
      }
    }),
  ],
  callbacks: {
    // Route protection for middleware: signed-in users only, except public paths.
    authorized({ auth, request }) {
      const { pathname } = request.nextUrl;
      const isPublic =
        pathname === "/login" ||
        pathname.startsWith("/api/auth") ||
        pathname.startsWith("/api/timeoff/decision") || // token-secured email links
        pathname.startsWith("/_next") ||
        pathname === "/favicon.ico";
      if (isPublic) return true;
      return !!auth?.user;
    },
  },
} satisfies NextAuthConfig;

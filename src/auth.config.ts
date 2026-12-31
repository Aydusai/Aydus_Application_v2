import type { NextAuthConfig } from "next-auth";

/**
 * Edge-safe config (no database access and empty providers array) - used by middleware.ts.
 * Edge middleware only checks session presence via the `authorized` callback.
 */
export const authConfig = {
  // SECURITY: no hardcoded fallback. A predictable, committed secret would let
  // anyone forge a valid session cookie. AUTH_SECRET MUST be set in the
  // environment (Vercel → Settings → Environment Variables).
  secret: process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET,
  trustHost: true,
  pages: { signIn: "/login" },
  providers: [],
  callbacks: {
    // Route protection for middleware: signed-in users only, except public paths.
    authorized({ auth, request }) {
      const { pathname } = request.nextUrl;
      const isPublic =
        pathname === "/login" ||
        pathname === "/reset-password" ||
        pathname === "/invite" ||
        pathname === "/join" ||
        pathname.startsWith("/api/auth") ||
        pathname.startsWith("/api/timeoff/decision") ||
        pathname.startsWith("/api/leave/decision") ||
        // Called by the Slack relay with a shared secret, checked in the route.
        pathname.startsWith("/api/cron/") ||
        // RazorpayX payout updates; the route checks Razorpay's signature.
        pathname === "/api/razorpay/webhook" ||
        // Ashby offer/hire updates; the route checks Ashby's signature.
        pathname === "/api/ashby/webhook" ||
        pathname.startsWith("/_next") ||
        pathname === "/favicon.ico";
      if (isPublic) return true;
      return !!auth?.user;
    },
  },
} satisfies NextAuthConfig;

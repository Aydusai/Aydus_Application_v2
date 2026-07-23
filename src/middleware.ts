import NextAuth from "next-auth";
import { authConfig } from "./auth.config";

// Edge middleware using only the DB-free config → protects every route via the
// `authorized` callback (redirects anonymous users to /login).
export const { auth: middleware } = NextAuth(authConfig);

export const config = {
  // Run on everything except Next internals and static assets.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};

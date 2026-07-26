import type { DefaultSession } from "next-auth";

// Extend the session/JWT with our RBAC fields.
declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: string;
      roleLabel: string;
      status: string;
      userType: string;
      permissions: string[];
    } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    uid?: string;
    role?: string;
    roleLabel?: string;
    status?: string;
    userType?: string;
    permissions?: string[];
  }
}

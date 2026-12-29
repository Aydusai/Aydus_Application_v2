"use server";

import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/core";

const clean = (s: string) => s.trim().replace(/\s+/g, " ");
// Offered even before anyone has them (agreed with the team on 28 Dec).
const SUGGESTED = ["Creator Manager", "Founder’s Office", "Vice President", "HR", "Talent Manager"];

/**
 * Every role a person can be given: the roles under Apps and roles, plus any
 * role already set on someone. A person's role decides the apps they get, so
 * it's picked from this list rather than typed.
 */
export async function roleOptionsAction(): Promise<string[]> {
  const user = await requireUser();
  if (user.userType === "EXTERNAL") return [];
  const [roles, people] = await Promise.all([
    // The built-in default role is the fallback for people with no role, not a role to pick.
    prisma.jobRole.findMany({ where: { isDefault: false }, select: { name: true } }),
    prisma.user.findMany({
      where: { userType: "EMPLOYEE", deletedAt: null, status: { in: ["ACTIVE", "REQUESTED"] }, designation: { not: null } },
      select: { designation: true },
      distinct: ["designation"],
    }),
  ]);
  const byKey = new Map<string, string>();
  // Apostrophes vary (Founder's / Founder’s): match without them.
  const keyOf = (n: string) => n.toLowerCase().replace(/['’]/g, "");
  for (const n of [...people.map((p) => p.designation ?? ""), ...roles.map((r) => r.name), ...SUGGESTED]) {
    const name = clean(n);
    if (name && !byKey.has(keyOf(name))) byKey.set(keyOf(name), name);
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b));
}

"use server";

import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/core";

const clean = (s: string) => s.trim().replace(/\s+/g, " ");

/**
 * Every role a person can be given: the roles under Apps and roles, plus any
 * role already set on someone. A person's role decides the apps they get, so
 * it's picked from this list rather than typed.
 */
export async function roleOptionsAction(): Promise<string[]> {
  const user = await requireUser();
  if (user.userType === "EXTERNAL") return [];
  const [roles, people] = await Promise.all([
    prisma.jobRole.findMany({ select: { name: true } }),
    prisma.user.findMany({
      where: { userType: "EMPLOYEE", deletedAt: null, status: { in: ["ACTIVE", "REQUESTED"] }, designation: { not: null } },
      select: { designation: true },
      distinct: ["designation"],
    }),
  ]);
  const byKey = new Map<string, string>();
  for (const n of [...roles.map((r) => r.name), ...people.map((p) => p.designation ?? "")]) {
    const name = clean(n);
    if (name && !byKey.has(name.toLowerCase())) byKey.set(name.toLowerCase(), name);
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b));
}

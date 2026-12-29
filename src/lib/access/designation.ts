import { prisma } from "@/lib/prisma";

/** "  Video   editor " → "video editor": how designations are matched to job roles. */
export const designationKey = (s: string | null | undefined) => (s ?? "").trim().replace(/\s+/g, " ").toLowerCase();

/**
 * The job role whose apps someone gets: the one named like their Designation
 * (Administration › Apps and roles), or, failing that, the job role picked
 * for them by hand before designations drove this.
 */
export async function effectiveJobRoleId(u: { jobRoleId: string | null; designation: string | null }): Promise<string | null> {
  const key = designationKey(u.designation);
  if (key) {
    const roles = await prisma.jobRole.findMany({ select: { id: true, name: true } });
    const hit = roles.find((r) => designationKey(r.name) === key);
    if (hit) return hit.id;
  }
  return u.jobRoleId;
}

/**
 * Make sure a role exists under Apps and roles, so a role typed in once (a
 * new hire, a joining link) can be given apps straight away. Matched without
 * case or extra spaces, so "content strategist" never makes a second one.
 */
export async function ensureJobRole(name: string | null | undefined): Promise<void> {
  const clean = (name ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  if (!clean) return;
  const roles = await prisma.jobRole.findMany({ select: { name: true, key: true } });
  if (roles.some((r) => designationKey(r.name) === designationKey(clean))) return;
  const base = clean.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "role";
  let key = base;
  for (let i = 2; roles.some((r) => r.key === key); i++) key = `${base}-${i}`;
  await prisma.jobRole.create({ data: { key, name: clean } }).catch(() => undefined); // a race with another save is fine
}

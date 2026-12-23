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

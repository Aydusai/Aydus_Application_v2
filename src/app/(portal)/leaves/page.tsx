import { redirect } from "next/navigation";
import { requireUser } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { StudioHead } from "../studio";
import { LeavesClient } from "./leaves-client";

/**
 * New, standalone Leave/WFH tab: apply, and (for a manager) approve. Routed
 * by User.managerId, set by an admin on /admin/managers — not by the
 * permission that drives the existing Time Off module, which this leaves
 * completely alone.
 */
export default async function LeavesPage() {
  const user = await requireUser();
  if (user.userType === "EXTERNAL") redirect("/");

  const isSuper = user.role === "SUPER_ADMIN";
  const reportCount = isSuper ? 0 : await prisma.user.count({ where: { managerId: user.id } });
  const isApprover = isSuper || reportCount > 0;

  return (
    <div className="studio-page" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <StudioHead
        title="Leaves & WFH"
        tint="peach"
        subtitle="Apply for leave or work from home. Your manager decides, and it's recorded in your attendance."
      />
      <LeavesClient isApprover={isApprover} />
    </div>
  );
}

import { redirect } from "next/navigation";
import { requireUser, isAdminAccess } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { LeavesClient, type LeavesTab } from "./leaves-client";

const ADMIN_TABS: LeavesTab[] = ["team-balances", "team-records"];
const ALL_TABS: LeavesTab[] = ["apply", "mine", "history", "approve", ...ADMIN_TABS];

/**
 * New, standalone Leave/WFH tab: apply, and (for a manager) approve. Routed
 * by User.managerId, set by an admin on /admin/managers — not by the
 * permission that drives the existing Time Off module, which this leaves
 * completely alone.
 *
 * Admins also get the team's balances and leave records here, in the same
 * screen. Those tabs are only rendered when the viewer is an admin, and the
 * server actions behind them refuse anyone else.
 */
export default async function LeavesPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requireUser();
  if (user.userType === "EXTERNAL") redirect("/");

  const isAdmin = isAdminAccess(user);
  const isSuper = user.role === "SUPER_ADMIN";
  const reportCount = isSuper ? 0 : await prisma.user.count({ where: { OR: [{ managerId: user.id }, { managers: { some: { managerId: user.id } } }] } });
  const isApprover = isSuper || reportCount > 0;

  const { tab } = await searchParams;
  const wanted = ALL_TABS.find((t) => t === tab);
  // An admin-only tab named in the URL by someone who isn't an admin falls back to Apply.
  const initialTab: LeavesTab = wanted && (isAdmin || !ADMIN_TABS.includes(wanted)) ? wanted : "apply";

  return (
    <div className="studio-page fl-page fp-page" style={{ gap: 28 }}>
      <header>
        <h1 className="fl-title">Leaves &amp; WFH</h1>
        <p className="fl-sub">Apply for leave or work from home. Your manager decides.</p>
      </header>
      <LeavesClient isApprover={isApprover} isAdmin={isAdmin} initialTab={initialTab} />
    </div>
  );
}

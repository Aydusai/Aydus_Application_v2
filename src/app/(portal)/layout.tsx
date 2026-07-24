import { redirect } from "next/navigation";
import { requireUser } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { SidebarNav } from "./sidebar";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();

  // Gate: anyone still on a temporary password must set their own before using
  // the portal. Read from the DB (not the session token) so it clears the
  // moment the password is changed.
  const account = await prisma.user.findUnique({
    where: { id: user.id },
    select: { mustChangePassword: true, status: true },
  });
  if (!account || account.status !== "ACTIVE") redirect("/login");
  if (account.mustChangePassword) redirect("/change-password");

  // Campaigns the user can see: Super Admin sees all; everyone else sees only
  // the campaigns they're a member of.
  const isSuper = user.role === "SUPER_ADMIN";
  const canCreateCampaign = user.permissions.includes("sheets.manage");
  const campaigns = await prisma.campaign.findMany({
    where: isSuper ? {} : { members: { some: { userId: user.id } } },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });

  return (
    <div className="portal-wrapper">
      <SidebarNav user={user} campaigns={campaigns} canCreateCampaign={canCreateCampaign} />
      <div className="portal-content">
        <main className="portal-main">{children}</main>
      </div>
    </div>
  );
}

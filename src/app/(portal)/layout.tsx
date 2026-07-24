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

  // Campaign names (from registered sheets) to show in the sidebar.
  let campaigns: string[] = [];
  if (user.permissions.includes("sheets.view") || user.permissions.includes("sheets.manage")) {
    const rows = await prisma.sheet.findMany({
      where: { category: { not: null } },
      select: { category: true },
      distinct: ["category"],
      orderBy: { category: "asc" },
    });
    campaigns = rows.map((r) => r.category!).filter(Boolean);
  }

  return (
    <div className="portal-wrapper">
      <SidebarNav user={user} campaigns={campaigns} />
      <div className="portal-content">
        <main className="portal-main">{children}</main>
      </div>
    </div>
  );
}

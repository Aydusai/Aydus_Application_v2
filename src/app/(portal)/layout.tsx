import { requireUser } from "@/lib/core";
import { SidebarNav } from "./sidebar";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return (
    <div className="portal-wrapper">
      <SidebarNav user={user} />
      <div className="portal-content">
        <main className="portal-main">{children}</main>
      </div>
    </div>
  );
}

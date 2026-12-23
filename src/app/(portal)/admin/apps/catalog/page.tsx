import Link from "next/link";
import { requireAccessManager } from "@/lib/access/guard";
import { listApps } from "@/lib/access/queries";
import { AppsManager } from "@/app/(portal)/access/apps/apps-client";
import { AdminHead } from "../../admin-client";
import { adminTabsFor } from "../../tabs";

export const dynamic = "force-dynamic";

/** The tool catalog itself: how each app is provisioned and who owns it (Apps and roles › Manage apps). */
export default async function AdminAppsCatalogPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const user = await requireAccessManager();
  const [apps, tabs, sp] = await Promise.all([listApps(), adminTabsFor(user), searchParams]);
  return (
    <div className="pg">
      <AdminHead userPermissions={user.permissions} {...tabs} sub={<>How each app is provisioned, and who owns it. <Link href="/admin/apps" style={{ color: "inherit" }}>Back to Apps and roles</Link></>} />
      <div className="pg-body">
        <AppsManager apps={apps} startNew={sp.new === "1"} />
      </div>
    </div>
  );
}

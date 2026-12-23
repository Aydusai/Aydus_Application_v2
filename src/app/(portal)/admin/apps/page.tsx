import { requireAccessManager } from "@/lib/access/guard";
import { listApps, listTeams } from "@/lib/access/queries";
import { AppsManager } from "@/app/(portal)/access/apps/apps-client";
import { AdminHead } from "../admin-client";
import { adminTabsFor } from "../tabs";

export const dynamic = "force-dynamic";

/** The tool catalog (was Tool access › Apps). */
export default async function AdminAppsPage() {
  const user = await requireAccessManager();
  const [apps, teams, tabs] = await Promise.all([listApps(), listTeams(), adminTabsFor(user)]);
  return (
    <div className="pg">
      <AdminHead userPermissions={user.permissions} {...tabs} sub="The tool catalog: how each tool is provisioned, who owns it, and which team uses it." />
      <div className="pg-body">
        <AppsManager apps={apps} teams={teams} />
      </div>
    </div>
  );
}

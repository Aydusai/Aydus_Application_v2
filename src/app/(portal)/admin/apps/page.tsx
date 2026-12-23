import { requireAccessManager } from "@/lib/access/guard";
import { getAppsAndRoles } from "@/lib/access/queries";
import { AdminHead } from "../admin-client";
import { adminTabsFor } from "../tabs";
import { AppsAndRoles } from "./apps-roles-client";

export const dynamic = "force-dynamic";

/** Apps and roles: each Designation in use, and the apps people with it get on onboarding. */
export default async function AdminAppsPage() {
  const user = await requireAccessManager();
  const [data, tabs] = await Promise.all([getAppsAndRoles(), adminTabsFor(user)]);
  return (
    <div className="pg">
      <AdminHead userPermissions={user.permissions} {...tabs} />
      <div className="pg-body">
        <AppsAndRoles data={data} />
      </div>
    </div>
  );
}

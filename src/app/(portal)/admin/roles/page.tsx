import { requireAccessManager } from "@/lib/access/guard";
import { getRolesMatrix, listTeams } from "@/lib/access/queries";
import { RolesMatrix } from "@/app/(portal)/access/roles/roles-client";
import { AdminHead } from "../admin-client";
import { adminTabsFor } from "../tabs";

export const dynamic = "force-dynamic";

/** Which tools each job role gets (was Tool access › Job roles). */
export default async function AdminRolesPage() {
  const user = await requireAccessManager();
  const [data, teams, tabs] = await Promise.all([getRolesMatrix(), listTeams(), adminTabsFor(user)]);
  return (
    <div className="pg">
      <AdminHead userPermissions={user.permissions} {...tabs} sub="Which tools each job role gets, and at what level. Onboarding follows this matrix." />
      <div className="pg-body">
        <RolesMatrix data={data} teams={teams} />
      </div>
    </div>
  );
}

import { requireAccessManager } from "@/lib/access/guard";
import { getRolesMatrix } from "@/lib/access/queries";
import { AccessHead } from "../access-nav";
import { RolesMatrix } from "./roles-client";

export const dynamic = "force-dynamic";

export default async function RolesPage() {
  await requireAccessManager();
  const data = await getRolesMatrix();
  return (
    <div className="pg">
      <AccessHead tabs title="Tool access" subtitle="Which tools each job role gets, and at what level. Onboarding follows this matrix." />
      <div className="pg-body">
        <RolesMatrix data={data} />
      </div>
    </div>
  );
}

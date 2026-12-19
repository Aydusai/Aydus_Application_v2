import { requireAccessManager } from "@/lib/access/guard";
import { listPeople } from "@/lib/access/queries";
import { AccessHead } from "./access-nav";
import { PeopleAccess } from "./people-client";

export const dynamic = "force-dynamic";

export default async function AccessPage() {
  await requireAccessManager();
  const people = await listPeople();
  return (
    <div className="pg">
      <AccessHead tabs title="Tool access" subtitle="Who has which tools. Tick off the checks, pick their tools, then onboard or offboard in one click." />
      <div className="pg-body">
        <PeopleAccess people={people} />
      </div>
    </div>
  );
}

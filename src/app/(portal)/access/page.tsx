import { requireAccessManager } from "@/lib/access/guard";
import { listPeople } from "@/lib/access/queries";
import { StudioHead } from "../studio";
import { AccessNav } from "./access-nav";
import { PeopleAccess } from "./people-client";

export const dynamic = "force-dynamic";

export default async function AccessPage() {
  await requireAccessManager();
  const people = await listPeople();
  return (
    <div className="studio-page" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <StudioHead title="Tool access" tint="mint" subtitle="Who has which tools. Tick off the checks, pick their tools, then onboard or offboard in one click.">
        <AccessNav />
      </StudioHead>
      <PeopleAccess people={people} />
    </div>
  );
}

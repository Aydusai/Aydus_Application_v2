import { requireAccessManager } from "@/lib/access/guard";
import { getRolesMatrix } from "@/lib/access/queries";
import { StudioHead } from "@/app/(portal)/studio";
import { AccessNav } from "../access-nav";
import { RolesMatrix } from "./roles-client";

export const dynamic = "force-dynamic";

export default async function RolesPage() {
  await requireAccessManager();
  const data = await getRolesMatrix();
  return (
    <div className="studio-page" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <StudioHead title="Tool access" tint="mint" subtitle="Which tools each job role gets, and at what level. Onboarding follows this matrix.">
        <AccessNav />
      </StudioHead>
      <RolesMatrix data={data} />
    </div>
  );
}

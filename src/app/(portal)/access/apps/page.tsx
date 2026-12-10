import { requireAccessManager } from "@/lib/access/guard";
import { listApps } from "@/lib/access/queries";
import { StudioHead } from "@/app/(portal)/studio";
import { AccessNav } from "../access-nav";
import { AppsManager } from "./apps-client";

export const dynamic = "force-dynamic";

export default async function AppsPage() {
  await requireAccessManager();
  const apps = await listApps();
  return (
    <div className="studio-page" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <StudioHead title="Tool access" tint="mint" subtitle="The tool catalog: how each tool is provisioned, and who owns it.">
        <AccessNav />
      </StudioHead>
      <AppsManager apps={apps} />
    </div>
  );
}

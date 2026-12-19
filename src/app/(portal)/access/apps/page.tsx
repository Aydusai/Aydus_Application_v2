import { requireAccessManager } from "@/lib/access/guard";
import { listApps } from "@/lib/access/queries";
import { AccessHead } from "../access-nav";
import { AppsManager } from "./apps-client";

export const dynamic = "force-dynamic";

export default async function AppsPage() {
  await requireAccessManager();
  const apps = await listApps();
  return (
    <div className="pg">
      <AccessHead tabs title="Tool access" subtitle="The tool catalog: how each tool is provisioned, and who owns it." />
      <div className="pg-body">
        <AppsManager apps={apps} />
      </div>
    </div>
  );
}

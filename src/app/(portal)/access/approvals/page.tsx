import { requireUser } from "@/lib/core";
import { canManageAccess } from "@/lib/access/guard";
import { pendingApprovalsFor } from "@/lib/access/approvals";
import { AccessHead } from "../access-nav";
import { ApprovalsList } from "./approvals-client";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Open to anyone: managers approve their own people's tool access here even if
// they can't manage access otherwise. The list only ever shows requests this
// person may decide, and approve/reject check that again on the server.
export default async function ApprovalsPage() {
  const me = await requireUser();
  const rows = await pendingApprovalsFor(me.id);
  return (
    <div className="pg">
      <AccessHead tabs={canManageAccess(me)} title="Tool access" subtitle="Requests to set up a new hire's tools. Nothing is created until someone approves." />
      <div className="pg-body">
        <ApprovalsList rows={rows} />
      </div>
    </div>
  );
}

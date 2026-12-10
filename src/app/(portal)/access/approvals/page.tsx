import { requireUser } from "@/lib/core";
import { canManageAccess } from "@/lib/access/guard";
import { pendingApprovalsFor } from "@/lib/access/approvals";
import { StudioHead } from "@/app/(portal)/studio";
import { AccessNav } from "../access-nav";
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
    <div className="studio-page" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <StudioHead title="Tool access" tint="mint" subtitle="Requests to set up a new hire's tools. Nothing is created until someone approves.">
        {canManageAccess(me) && <AccessNav />}
      </StudioHead>
      <ApprovalsList rows={rows} />
    </div>
  );
}

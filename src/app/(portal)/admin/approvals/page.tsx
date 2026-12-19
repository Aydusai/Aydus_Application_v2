import { requireUser } from "@/lib/core";
import { pendingApprovalsFor } from "@/lib/access/approvals";
import { ApprovalsList } from "@/app/(portal)/access/approvals/approvals-client";
import { AdminHead } from "../admin-client";
import { adminTabsFor } from "../tabs";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Open to anyone, as before: managers approve their own people's tool access
// here even if they can't manage access otherwise. The list only ever shows
// requests this person may decide, and approve/reject check that again on the server.
export default async function AdminApprovalsPage() {
  const me = await requireUser();
  const [rows, tabs] = await Promise.all([pendingApprovalsFor(me.id), adminTabsFor(me)]);
  return (
    <div className="pg">
      <AdminHead userPermissions={me.permissions} {...tabs} approvalsTab sub="Requests to set up a new hire's tools. Nothing is created until someone approves." />
      <div className="pg-body">
        <ApprovalsList rows={rows} />
      </div>
    </div>
  );
}

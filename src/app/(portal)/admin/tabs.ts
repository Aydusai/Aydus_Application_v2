import type { SessionUser } from "@/lib/core";
import { canManageAccess } from "@/lib/access/guard";
import { pendingApprovalsFor } from "@/lib/access/approvals";

/** What Administration's tab row shows this person: the tool-access tabs, and the Approvals count. */
export async function adminTabsFor(user: SessionUser): Promise<{ accessTabs: boolean; approvalsPending: number }> {
  const accessTabs = canManageAccess(user);
  let approvalsPending = 0;
  try {
    approvalsPending = (await pendingApprovalsFor(user.id)).length;
  } catch (err) {
    console.error("approvals count:", err);
  }
  return { accessTabs, approvalsPending };
}

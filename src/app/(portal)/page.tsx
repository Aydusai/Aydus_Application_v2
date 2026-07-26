import { redirect } from "next/navigation";
import { requireUser, can } from "@/lib/core";

// The Dashboard has been removed for now — land people on the section that fits
// their role instead. (Order matters: most specific first.)
export default async function Home() {
  const user = await requireUser();

  // Reviewers (approvers or view-all) land on the requests they oversee — never
  // the personal request form.
  if (can(user, "timeoff.approve") || can(user, "timeoff.view_all")) redirect("/timeoff/approvals");
  if (can(user, "timeoff.request") || can(user, "timeoff.view_own")) redirect("/timeoff");
  if (can(user, "users.manage") || can(user, "permissions.manage") || can(user, "roles.assign")) {
    redirect("/admin");
  }

  // Fallback: no modules available to this user.
  return (
    <div>
      <h1 style={{ fontSize: 34, margin: "16px 0 10px" }}>Welcome.</h1>
      <p className="serif muted" style={{ fontSize: 18, maxWidth: "46ch" }}>
        You don’t have access to any modules yet. Please contact an administrator.
      </p>
    </div>
  );
}

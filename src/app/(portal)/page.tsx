import { redirect } from "next/navigation";
import { requireUser, can } from "@/lib/core";

// The Dashboard has been removed for now — land people on the section that fits
// their role instead. (Order matters: most specific first.)
export default async function Home() {
  const user = await requireUser();

  if (can(user, "timeoff.approve")) redirect("/timeoff/approvals"); // admins check requests
  if (can(user, "timeoff.request") || can(user, "timeoff.view_own")) redirect("/timeoff");
  if (can(user, "users.manage") || can(user, "permissions.manage") || can(user, "roles.assign")) {
    redirect("/admin");
  }

  // Fallback: no modules available to this user.
  return (
    <div>
      <div className="eyebrow"><span>Aydus</span><span className="dot" /><span>Portal</span></div>
      <h1 style={{ fontSize: 34, margin: "16px 0 10px" }}>Welcome.</h1>
      <p className="serif muted" style={{ fontSize: 18, maxWidth: "46ch" }}>
        You don’t have access to any modules yet. Please contact an administrator.
      </p>
    </div>
  );
}

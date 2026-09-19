import { redirect } from "next/navigation";
import { requireUser, can } from "@/lib/core";

export default async function AdminPage() {
  const user = await requireUser();

  // Land on the first admin screen this person can actually open. Sending
  // everyone to /admin/employees meant someone holding only "Toggle
  // permissions" followed the Administration link and was bounced right back
  // out with a denial, despite /admin/permissions being theirs to use.
  if (can(user, "users.manage") || can(user, "users.view")) redirect("/admin/employees");
  if (can(user, "permissions.manage")) redirect("/admin/permissions");
  if (can(user, "escalation.manage")) redirect("/admin/escalation");
  redirect("/?denied=1");
}

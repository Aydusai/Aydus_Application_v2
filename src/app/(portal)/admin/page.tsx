import { redirect } from "next/navigation";
import { requireUser, can } from "@/lib/core";

export default async function AdminPage() {
  const user = await requireUser();
  const isAdmin =
    can(user, "permissions.manage") || can(user, "users.manage") || can(user, "roles.assign");
  if (!isAdmin) redirect("/?denied=1");

  // Redirect /admin directly to /admin/employees
  redirect("/admin/employees");
}

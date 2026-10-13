import { redirect } from "next/navigation";
import { requireUser, can } from "@/lib/core";

/** Administration is one page now: the people list, each person opening to their details and permissions. */
export default async function AdminPage() {
  const user = await requireUser();
  if (can(user, "users.manage") || can(user, "users.view") || can(user, "permissions.manage")) redirect("/admin/employees");
  redirect("/?denied=1");
}

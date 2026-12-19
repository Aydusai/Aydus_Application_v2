import { redirect } from "next/navigation";
import { requireUser, isAdminAccess } from "@/lib/core";
import { canManageAccess } from "@/lib/access/guard";

/** Administration is one page now: the people list, each person opening to their details, permissions and tools. */
export default async function AdminPage() {
  const user = await requireUser();
  if (isAdminAccess(user) || canManageAccess(user)) redirect("/admin/employees");
  redirect("/?denied=1");
}

import { redirect } from "next/navigation";
import { requireUser, isAdminAccess } from "@/lib/core";

/** Administration is one page now: the people list, each person opening to their details and permissions. */
export default async function AdminPage() {
  const user = await requireUser();
  if (isAdminAccess(user)) redirect("/admin/employees");
  redirect("/?denied=1");
}

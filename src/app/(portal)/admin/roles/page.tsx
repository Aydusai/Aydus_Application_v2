import { redirect } from "next/navigation";

/** Job roles are part of Apps and roles now (roles come from each person's Designation). */
export default function AdminRolesPage() {
  redirect("/admin/apps");
}

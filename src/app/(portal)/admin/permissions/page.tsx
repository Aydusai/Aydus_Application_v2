import { redirect } from "next/navigation";

/** Permissions now sit on each person's page under Administration. Old links land on the list. */
export default function PermissionsPage() {
  redirect("/admin/employees");
}

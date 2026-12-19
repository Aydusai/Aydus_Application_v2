import { redirect } from "next/navigation";

/** Managers are set in the Employees table's Managers column now. Old links land there. */
export default function ManagersPage() {
  redirect("/admin/employees");
}

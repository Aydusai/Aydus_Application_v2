import { redirect } from "next/navigation";

/** Joining forms show under Pending invites on Employees now, each with an Onboard button. Old links land there. */
export default function RequestsPage() {
  redirect("/admin/employees#invites");
}

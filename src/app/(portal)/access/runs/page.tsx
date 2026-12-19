import { redirect } from "next/navigation";

/** The Runs tab is gone: each person's latest run shows on their Administration page. */
export default function OldRunsRedirect() {
  redirect("/admin/employees");
}

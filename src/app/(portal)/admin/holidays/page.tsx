import { redirect } from "next/navigation";

/** The holiday calendar moved to the Attendance page (everyone sees it; admins edit it there). */
export default function HolidaysPage() {
  redirect("/attendance?tab=holidays");
}

import { redirect } from "next/navigation";

/** Attendance upload, download and corrections moved onto the Attendance screen's Team tab (admins only). Old links land there. */
export default function AdminAttendanceRedirect() {
  redirect("/attendance?tab=team&view=attendance");
}

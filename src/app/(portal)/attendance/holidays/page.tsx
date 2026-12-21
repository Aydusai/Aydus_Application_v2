import { redirect } from "next/navigation";

/** Holidays is a popup on the Attendance page now; old links open it there. */
export default function AttendanceHolidaysPage() {
  redirect("/attendance?holidays=1");
}

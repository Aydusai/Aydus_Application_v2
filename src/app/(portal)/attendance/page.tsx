import { redirect } from "next/navigation";
import { requireUser } from "@/lib/core";
import { AttendanceClient } from "./attendance-client";

/**
 * New, standalone Attendance tab: clock in/out and a day-type for today, plus
 * your own history. Doesn't touch the existing Time Off module - see
 * src/lib/attendance-leave.ts for why.
 */
export default async function AttendancePage() {
  const user = await requireUser();
  if (user.userType === "EXTERNAL") redirect("/");

  return (
    <div className="studio-page fl-page fp-page">
      <header>
        <h1 className="fl-title">Attendance</h1>
        <p className="fl-sub">Clock in and out when you work away from the office. It goes into the same log as the office badge swipes.</p>
      </header>
      <AttendanceClient />
    </div>
  );
}

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/core";
import { StudioHead } from "../studio";
import { AttendanceClient } from "./attendance-client";

/**
 * New, standalone Attendance tab: clock in/out and a day-type for today, plus
 * your own history. Doesn't touch the existing Time Off module — see
 * src/lib/attendance-leave.ts for why.
 */
export default async function AttendancePage() {
  const user = await requireUser();
  if (user.userType === "EXTERNAL") redirect("/");

  return (
    <div className="studio-page" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <StudioHead title="Attendance" tint="mint" subtitle="Clock in and out, and mark what kind of day it is." />
      <AttendanceClient />
    </div>
  );
}

import { redirect } from "next/navigation";
import { requireUser, isAdminAccess } from "@/lib/core";
import { AttendanceClient, type AttendanceTab } from "./attendance-client";

/**
 * Attendance: clock in/out (for people who may) and your own log. Admins
 * also get the team's attendance on this same screen - upload the office
 * sheet, download, and correct entries. That Team tab is only rendered for
 * an admin, and its actions refuse anyone else.
 */
export default async function AttendancePage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requireUser();
  if (user.userType === "EXTERNAL") redirect("/");

  const isAdmin = isAdminAccess(user);
  const { tab } = await searchParams;
  const initialTab: AttendanceTab = isAdmin && tab === "team" ? "team" : "me";

  return (
    <div className="studio-page fl-page fp-page">
      <header>
        <h1 className="fl-title">Attendance</h1>
        <p className="fl-sub">
          {isAdmin
            ? "Your own attendance, and the whole team's: office badge swipes and online clock-ins in one log."
            : "Office badge swipes and online clock-ins, in one log."}
        </p>
      </header>
      <AttendanceClient isAdmin={isAdmin} initialTab={initialTab} />
    </div>
  );
}

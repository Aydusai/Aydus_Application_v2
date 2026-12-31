import { redirect } from "next/navigation";
import { requireUser, canViewTeamAttendance, canEditTeamAttendance, canEditHolidays, canRequestLeaveNow } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { AttendanceClient, type AttendanceTab, type TeamView } from "./attendance-client";

/**
 * Attendance: one page for your days, leave and work from home.
 * - Apply (opens first): your leave balance, the request form and your requests.
 * - Attendance: your own week the way Who's in shows it (Office, Remote, WFH,
 *   leave; "-" on Sundays and holidays). The old clock-in list is hidden.
 * - Who's in for the whole team: on Home (admins) and Team Records > Attendance.
 * - Team Records (top right): everyone's attendance, leave balances and leave
 *   records, for "View team attendance" (and the Super Admin). Changing them
 *   also takes Administration.
 * - Holidays (top right): a popup with the calendar for everyone; "Edit
 *   Holidays" (and the Super Admin) press Edit there to add, rename, move and
 *   remove days.
 * Requests waiting on a manager sit at the top. Every action behind the admin
 * and approver parts refuses anyone else on the server too.
 */
export default async function AttendancePage({ searchParams }: { searchParams: Promise<{ tab?: string; view?: string; holidays?: string }> }) {
  const user = await requireUser();
  if (user.userType === "EXTERNAL") redirect("/");

  const canTeam = canViewTeamAttendance(user);
  const canEditTeam = canEditTeamAttendance(user);
  const canHolidays = canEditHolidays(user);
  // Full-time people always can; interns and freelancers need "Request leave" on.
  const canRequest = await canRequestLeaveNow(user.id);
  const isSuper = user.role === "SUPER_ADMIN";
  const reportCount = isSuper ? 0 : await prisma.user.count({ where: { OR: [{ managerId: user.id }, { managers: { some: { managerId: user.id } } }] } });
  const isApprover = isSuper || reportCount > 0;

  const { tab, view, holidays } = await searchParams;
  // Apply opens by default; ?tab=me (or ?tab=attendance) is the Attendance tab,
  // and the older ?tab=apply / team links still land where they did. Holidays is a
  // popup now: ?holidays=1 (or the older ?tab=holidays) opens it over Apply.
  // Who's in is not a tab here any more (it's on Home and Team Records), so the
  // old ?tab=board and anything unknown open Apply.
  const initialTab: AttendanceTab =
    tab === "me" || tab === "attendance" ? "me" : tab === "team" && canTeam ? "team" : "apply";
  const initialHolidays = holidays === "1" || tab === "holidays";
  // Team Records opens on Leave records; ?view=balances / ?view=attendance open those tabs.
  const initialTeamView: TeamView = view === "balances" ? "balances" : view === "attendance" ? "attendance" : "records";

  return (
    <div className="pg fl-page fp-page">
      <AttendanceClient canRequest={canRequest} canTeam={canTeam} canEditTeam={canEditTeam} canEditHolidays={canHolidays} isApprover={isApprover} initialTab={initialTab} initialTeamView={initialTeamView} initialHolidays={initialHolidays} />
    </div>
  );
}

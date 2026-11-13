import { redirect } from "next/navigation";
import { requireUser, isAdminAccess } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { AttendanceClient, type AttendanceTab, type TeamView } from "./attendance-client";

/**
 * Attendance: one page for your days, leave and work from home.
 * - Attendance: this month day by day (office swipes, online clock-ins, and
 *   leave, WFH and holiday labels), with Clock in / Clock out on today's row
 *   for someone working from home.
 * - Apply: your leave balance, the request form and your requests.
 * - Team (admins only): everyone's attendance, leave balances and leave records.
 * - Holidays (top right): the calendar for everyone; admins add and remove days.
 * Requests waiting on a manager sit at the top. Every action behind the admin
 * and approver parts refuses anyone else on the server too.
 */
export default async function AttendancePage({ searchParams }: { searchParams: Promise<{ tab?: string; view?: string }> }) {
  const user = await requireUser();
  if (user.userType === "EXTERNAL") redirect("/");

  const isAdmin = isAdminAccess(user);
  const isSuper = user.role === "SUPER_ADMIN";
  const reportCount = isSuper ? 0 : await prisma.user.count({ where: { OR: [{ managerId: user.id }, { managers: { some: { managerId: user.id } } }] } });
  const isApprover = isSuper || reportCount > 0;

  const { tab, view } = await searchParams;
  const initialTab: AttendanceTab =
    tab === "apply" ? "apply" : tab === "holidays" ? "holidays" : tab === "team" && isAdmin ? "team" : "me";
  const initialTeamView: TeamView = view === "balances" ? "balances" : view === "records" ? "records" : "attendance";

  return (
    <div className="studio-page fl-page fp-page" style={{ gap: 26 }}>
      <AttendanceClient isAdmin={isAdmin} isApprover={isApprover} initialTab={initialTab} initialTeamView={initialTeamView} />
    </div>
  );
}

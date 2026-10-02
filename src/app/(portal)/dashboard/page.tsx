import { redirect } from "next/navigation";
import { requireUser, fmtDate } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { OnLeaveToday } from "./dashboard-client";

/**
 * Dashboard: leave overview. The full goal list lives at All Goals / Tasks
 * (sidebar item below Dashboard). External logins don't get a Dashboard.
 */
export default async function DashboardPage() {
  const user = await requireUser();
  if (user.userType === "EXTERNAL") redirect("/kanban");

  const todayDate = new Date();
  todayDate.setUTCHours(0, 0, 0, 0);

  const [onLeaveToday, upcomingLeave] = await Promise.all([
    prisma.leaveRequest.findMany({
      where: { status: "APPROVED", startDate: { lte: todayDate }, endDate: { gte: todayDate } },
      select: { id: true, endDate: true, user: { select: { name: true, email: true } } },
      orderBy: { startDate: "asc" },
    }),
    prisma.leaveRequest.findMany({
      where: { status: "APPROVED", startDate: { gt: todayDate } },
      select: { id: true, startDate: true, endDate: true, user: { select: { name: true, email: true } } },
      orderBy: { startDate: "asc" },
      take: 20,
    }),
  ]);

  return (
    <div>
      <div style={{ marginBottom: 30 }}>
        <h1 style={{ fontSize: "clamp(30px,5vw,42px)", margin: 0 }}>Dashboard.</h1>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 20, alignItems: "start" }}>
        <div className="card" style={{ padding: "22px 22px 26px" }}>
          <OnLeaveToday
            today={onLeaveToday.map((l) => ({
              id: l.id,
              name: l.user.name?.trim() || l.user.email,
              when: `until ${fmtDate(l.endDate)}`,
            }))}
            upcoming={upcomingLeave.map((l) => ({
              id: l.id,
              name: l.user.name?.trim() || l.user.email,
              when: `${fmtDate(l.startDate)} → ${fmtDate(l.endDate)}`,
            }))}
          />
        </div>
      </div>
    </div>
  );
}

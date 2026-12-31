import { redirect } from "next/navigation";
import { requireUser, can, fmtDate, toISODate, getBalance, isAdminAccess } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { TimeOffNav } from "../timeoff-client";
import { LeaveRecordsTable, type RecordRow, type Person } from "./records-client";

/**
 * The full history of decided leave, split out from the main Time Off screen so
 * that page stays about what needs doing now. Reached by the "Leave records"
 * button there, and gated by "View team attendance" (timeoff.view_records).
 */
export default async function LeaveRecordsPage({ searchParams }: { searchParams: Promise<{ legacy?: string }> }) {
  const user = await requireUser();
  // Hidden: Leaves & WFH replaced this screen. Admins can still reach it at
  // ?legacy=1 (e.g. to clear requests still pending in the old queue).
  const { legacy } = await searchParams;
  if (!(legacy === "1" && isAdminAccess(user))) redirect("/attendance?tab=apply");
  if (!can(user, "timeoff.view_records")) redirect("/?denied=1");
  // Editing and deleting old records is record keeping, Administration's job
  // (already required above); deciding leave is the managers'.
  const canDecide = isAdminAccess(user);

  const [records, staff] = await Promise.all([
    // Approved leave only. A denied request is leave that never happened, so it
    // doesn't belong in the record of leave taken.
    //
    // Ordered by when the leave was taken, not when it was approved: this is a
    // record of absences, so the most recent months belong at the top even if an
    // older request was signed off yesterday.
    prisma.leaveRequest.findMany({
      where: { status: "APPROVED" },
      include: { user: { select: { id: true, name: true, email: true } } },
      orderBy: [{ startDate: "desc" }, { endDate: "desc" }],
      take: 300,
    }),
    // Everyone on the team, not only those who've taken leave - the filter is
    // also how you check that somebody hasn't. The Super Admin is the portal's
    // own account rather than a member of staff, as everywhere else.
    prisma.user.findMany({
      where: { status: "ACTIVE", userType: "EMPLOYEE", role: { name: { not: "SUPER_ADMIN" } } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, email: true, joinDate: true, annualEntitlement: true },
    }),
  ]);

  const rows: RecordRow[] = records.map((r) => ({
    id: r.id,
    userId: r.user.id,
    name: r.user.name || r.user.email,
    reason: r.reason,
    dates: `${fmtDate(r.startDate)} → ${fmtDate(r.endDate)}`,
    startISO: toISODate(r.startDate),
    endISO: toISODate(r.endDate),
    paidDays: r.paidDays,
    unpaidDays: r.unpaidDays,
    workingDays: r.workingDays,
    status: r.status,
  }));

  // Balances are computed here rather than on selection so picking a name is
  // instant. One extra query per person - fine at a team's scale, and worth
  // revisiting if the company outgrows it. It's the same getBalance the person
  // sees on their own screen, so the two can't drift apart.
  const people: Person[] = await Promise.all(
    staff.map(async (p) => {
      const b = await getBalance(p);
      return {
        id: p.id,
        label: p.name?.trim() || p.email,
        balance: {
          entitlement: b.entitlement,
          monthlyRate: b.monthlyRate,
          accrued: b.accrued,
          used: b.used,
          availed: b.availed,
          available: b.available,
          remaining: b.remaining,
          windowLabel: b.windowLabel,
          cycleEnd: b.cycleEnd,
          joinDateLabel: b.joinDateLabel,
        },
      };
    })
  );

  return (
    <div className="studio-page">
      {/* The header lives in the table so the filter can share its line. */}
      <LeaveRecordsTable
        rows={rows}
        people={people}
        canDecide={canDecide}
        nav={<TimeOffNav canRequest={can(user, "timeoff.request")} canViewRecords />}
      />
    </div>
  );
}

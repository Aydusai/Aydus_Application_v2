import { redirect } from "next/navigation";
import { requireUser, can, fmtDate } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { TimeOffNav } from "../timeoff-client";
import { LeaveRecordsTable, type RecordRow } from "./records-client";

/**
 * The full history of decided leave, split out from the main Time Off screen so
 * that page stays about what needs doing now. Reached by the "Leave records"
 * button there, and gated by "View leave records".
 */
export default async function LeaveRecordsPage() {
  const user = await requireUser();
  if (!can(user, "timeoff.view_records")) redirect("/?denied=1");
  const canDecide = can(user, "timeoff.approve");

  // Approved leave only. A denied request is leave that never happened, so it
  // doesn't belong in the record of leave taken.
  //
  // Ordered by when the leave was taken, not when it was approved: this is a
  // record of absences, so the most recent months belong at the top even if an
  // older request was signed off yesterday.
  const records = await prisma.leaveRequest.findMany({
    where: { status: "APPROVED" },
    include: { user: { select: { id: true, name: true, email: true } } },
    orderBy: [{ startDate: "desc" }, { endDate: "desc" }],
    take: 300,
  });

  const rows: RecordRow[] = records.map((r) => ({
    id: r.id,
    userId: r.user.id,
    name: r.user.name || r.user.email,
    reason: r.reason,
    dates: `${fmtDate(r.startDate)} → ${fmtDate(r.endDate)}`,
    paidDays: r.paidDays,
    unpaidDays: r.unpaidDays,
    workingDays: r.workingDays,
    status: r.status,
  }));

  // Only people who actually appear in the records — a filter offering names
  // with nothing behind them is just a longer list to read.
  const people = [...new Map(rows.map((r) => [r.userId, r.name])).entries()]
    .map(([id, label]) => ({ id, label }))
    .sort((a, b) => a.label.localeCompare(b.label));

  return (
    <div style={{ maxWidth: 860 }}>
      <TimeOffNav canRequest={can(user, "timeoff.request")} canViewRecords />
      <h1 style={{ fontSize: "clamp(30px,5vw,42px)", margin: "0 0 26px" }}>Leave records.</h1>

      <LeaveRecordsTable rows={rows} people={people} canDecide={canDecide} />
    </div>
  );
}

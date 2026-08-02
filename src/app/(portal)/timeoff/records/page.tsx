import { redirect } from "next/navigation";
import { requireUser, can, fmtDate, type LeaveStatus } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { StatusBadge, DeleteRecordButton, TimeOffNav } from "../timeoff-client";

/**
 * The full history of decided leave, split out from the main Time Off screen so
 * that page stays about what needs doing now. Reached by the "Leave records"
 * button there, and gated by "View all requests".
 */
export default async function LeaveRecordsPage() {
  const user = await requireUser();
  if (!can(user, "timeoff.view_records")) redirect("/?denied=1");
  const canDecide = can(user, "timeoff.approve");

  // Approved leave only. A denied request is leave that never happened, so it
  // doesn't belong in the record of leave taken.
  const records = await prisma.leaveRequest.findMany({
    where: { status: "APPROVED" },
    include: { user: true },
    orderBy: [{ decidedAt: "desc" }, { createdAt: "desc" }],
    take: 300,
  });

  return (
    <div style={{ maxWidth: 860 }}>
      <TimeOffNav canRequest={can(user, "timeoff.request")} canViewRecords />
      <h1 style={{ fontSize: "clamp(30px,5vw,42px)", margin: "0 0 10px" }}>Leave records.</h1>
      <p className="serif muted" style={{ fontSize: 18, margin: "0 0 26px" }}>
        {records.length === 0
          ? "No approved leave yet."
          : `${records.length} approved request(s), most recent first.`}
      </p>

      {records.length === 0 ? (
        <p className="muted serif" style={{ fontSize: 16 }}>No leave records yet.</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 820 }}>
            <thead>
              <tr style={{ fontSize: 11, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--soft)" }}>
                <Th>Employee</Th><Th>Dates</Th><Th>Paid leaves</Th><Th>Unpaid leaves</Th><Th>Days</Th><Th>Status</Th>{canDecide && <Th />}
              </tr>
            </thead>
            <tbody>
              {records.map((r) => (
                <tr key={r.id} style={{ borderTop: "1px solid var(--line)" }}>
                  <td style={td}>
                    <div style={{ fontSize: 14, fontWeight: 500 }}>{r.user.name || r.user.email}</div>
                    {r.reason && <div className="faint" style={{ fontSize: 12 }}>{r.reason}</div>}
                  </td>
                  <td style={td}>{fmtDate(r.startDate)} → {fmtDate(r.endDate)}</td>
                  {/* The split as it stood when the request was made. */}
                  <td style={td}>{r.paidDays}</td>
                  <td style={td}>
                    {r.unpaidDays > 0 ? r.unpaidDays : <span className="faint">—</span>}
                  </td>
                  <td style={td}>{r.workingDays}</td>
                  <td style={td}><StatusBadge status={r.status as LeaveStatus} /></td>
                  {canDecide && (
                    <td style={{ ...td, textAlign: "right" }}>
                      <DeleteRecordButton id={r.id} label={r.user.name || r.user.email} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Th({ children }: { children?: React.ReactNode }) {
  return <th style={{ textAlign: "left", padding: "0 12px 12px 0", fontWeight: 600 }}>{children}</th>;
}
const td: React.CSSProperties = { padding: "13px 12px 13px 0", fontSize: 14, verticalAlign: "top" };

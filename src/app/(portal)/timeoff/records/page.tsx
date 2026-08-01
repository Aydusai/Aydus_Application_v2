import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, can, fmtDate, type LeaveStatus } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { StatusBadge, DeleteRecordButton } from "../timeoff-client";

/**
 * The full history of decided leave, split out from the main Time Off screen so
 * that page stays about what needs doing now. Reached by the "Leave records"
 * button there, and gated by "View all requests".
 */
export default async function LeaveRecordsPage() {
  const user = await requireUser();
  if (!can(user, "timeoff.view_all")) redirect("/?denied=1");
  const canDecide = can(user, "timeoff.approve");

  const records = await prisma.leaveRequest.findMany({
    where: { status: { in: ["APPROVED", "DENIED"] } },
    include: { user: true },
    orderBy: [{ decidedAt: "desc" }, { createdAt: "desc" }],
    take: 300,
  });

  return (
    <div style={{ maxWidth: 860 }}>
      <Link href="/timeoff" className="link" style={{ fontSize: 13 }}>← Back to Time Off</Link>
      <h1 style={{ fontSize: "clamp(30px,5vw,42px)", margin: "12px 0 10px" }}>Leave records.</h1>
      <p className="serif muted" style={{ fontSize: 18, margin: "0 0 26px" }}>
        {records.length === 0
          ? "Nothing decided yet."
          : `${records.length} decided request(s), most recent first.`}
      </p>

      {records.length === 0 ? (
        <p className="muted serif" style={{ fontSize: 16 }}>No leave records yet.</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 640 }}>
            <thead>
              <tr style={{ fontSize: 11, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--soft)" }}>
                <Th>Employee</Th><Th>Dates</Th><Th>Days</Th><Th>Status</Th>{canDecide && <Th />}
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
                  <td style={td}>
                    {r.workingDays}
                    {r.unpaidDays > 0 && (
                      <div className="faint" style={{ fontSize: 11.5 }}>
                        {r.paidDays} paid + {r.unpaidDays} unpaid
                      </div>
                    )}
                  </td>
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

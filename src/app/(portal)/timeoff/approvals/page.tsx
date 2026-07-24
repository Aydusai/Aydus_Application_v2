import { redirect } from "next/navigation";
import { requireUser, can, getBalance, fmtDate, type LeaveStatus } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { DecisionButtons, StatusBadge } from "../timeoff-client";

export default async function ApprovalsPage() {
  const user = await requireUser();
  if (!can(user, "timeoff.approve") && !can(user, "timeoff.view_all")) redirect("/?denied=1");
  const canDecide = can(user, "timeoff.approve");
  const canViewAll = can(user, "timeoff.view_all");

  const pending = await prisma.leaveRequest.findMany({
    where: { status: "PENDING" },
    include: { user: true },
    orderBy: { createdAt: "asc" },
  });

  const withBalance = await Promise.all(
    pending.map(async (r) => ({ req: r, balance: await getBalance(r.user, r.startDate) }))
  );

  // All decided leave records — gated by the "View all requests" permission,
  // which the Super Admin can grant to other users (e.g. HR) as needed.
  const records = canViewAll
    ? await prisma.leaveRequest.findMany({
        where: { status: { in: ["APPROVED", "DENIED"] } },
        include: { user: true },
        orderBy: [{ decidedAt: "desc" }, { createdAt: "desc" }],
        take: 300,
      })
    : [];

  return (
    <div style={{ maxWidth: 820 }}>
      <div className="eyebrow"><span>Aydus</span><span className="dot" /><span>Leave Requests</span></div>
      <hr className="rule" style={{ margin: "18px 0 30px" }} />

      {/* ── Pending approvals ── */}
      <h1 style={{ fontSize: "clamp(30px,5vw,42px)", marginBottom: 10 }}>Pending approvals.</h1>
      <p className="serif muted" style={{ fontSize: 18, margin: "0 0 26px" }}>
        {pending.length === 0 ? "Nothing waiting — you're all caught up." : `${pending.length} request(s) awaiting a decision.`}
      </p>

      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {withBalance.map(({ req: r, balance }) => {
          const after = balance.remaining - r.workingDays;
          const over = after < 0 ? -after : 0;
          return (
            <div key={r.id} className="card" style={{ padding: "20px 22px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
                <div style={{ flex: 1, minWidth: 220 }}>
                  <div style={{ fontSize: 15, fontWeight: 600 }}>{r.user.name || r.user.email}</div>
                  <div className="serif" style={{ fontSize: 18, margin: "6px 0 4px" }}>
                    {fmtDate(r.startDate)} → {fmtDate(r.endDate)}
                  </div>
                  <div className="faint" style={{ fontSize: 13 }}>
                    {r.workingDays} working day(s) · {balance.remaining} of {balance.entitlement} paid left
                    {over > 0 ? ` · ⚠ ${over} would be unpaid` : ` · ${after} after this`}
                  </div>
                  {r.reason && (
                    <div className="muted serif" style={{ fontSize: 15, marginTop: 8 }}>“{r.reason}”</div>
                  )}
                </div>
                {canDecide && <DecisionButtons requestId={r.id} />}
              </div>
            </div>
          );
        })}
      </div>

      {/* ── All leave records (gated by view-all) ── */}
      {canViewAll && (
        <>
          <hr className="rule" style={{ margin: "48px 0 24px" }} />
          <h2 style={{ fontSize: 24, marginBottom: 4 }}>Leave records</h2>
          <p className="faint" style={{ fontSize: 13, margin: "0 0 18px" }}>
            Every employee’s decided leave, most recent first.
          </p>

          {records.length === 0 ? (
            <p className="muted serif" style={{ fontSize: 16 }}>No leave records yet.</p>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 640 }}>
                <thead>
                  <tr style={{ fontSize: 11, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--soft)" }}>
                    <Th>Employee</Th><Th>Dates</Th><Th>Days</Th><Th>Decided</Th><Th>Status</Th>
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
                      <td style={td}>{r.workingDays}</td>
                      <td style={td}>{r.decidedAt ? fmtDate(r.decidedAt) : "—"}</td>
                      <td style={td}><StatusBadge status={r.status as LeaveStatus} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Th({ children }: { children?: React.ReactNode }) {
  return <th style={{ textAlign: "left", padding: "0 12px 12px 0", fontWeight: 600 }}>{children}</th>;
}
const td: React.CSSProperties = { padding: "13px 12px 13px 0", fontSize: 14, verticalAlign: "top" };

import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, can, getBalance, fmtDate, type LeaveStatus } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { LeaveForm, StatusBadge } from "./timeoff-client";

export default async function TimeOffPage() {
  const sessionUser = await requireUser();
  // Approvers (admins/founders) don't file leave here — send them to the
  // requests they need to review instead of the request form.
  if (can(sessionUser, "timeoff.approve")) redirect("/timeoff/approvals");
  if (!can(sessionUser, "timeoff.request") && !can(sessionUser, "timeoff.view_all")) {
    redirect("/?denied=1");
  }

  const dbUser = await prisma.user.findUniqueOrThrow({ where: { id: sessionUser.id } });
  const balance = await getBalance(dbUser);
  const myRequests = await prisma.leaveRequest.findMany({
    where: { userId: dbUser.id },
    orderBy: { createdAt: "desc" },
    take: 20,
  });

  const canApprove = can(sessionUser, "timeoff.approve");
  const pendingCount = canApprove
    ? await prisma.leaveRequest.count({ where: { status: "PENDING" } })
    : 0;

  return (
    <div style={{ maxWidth: 640 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
        <div className="eyebrow"><span>Aydus</span><span className="dot" /><span>Time Off</span></div>
        {canApprove && (
          <Link href="/timeoff/approvals" className="link" style={{ fontSize: 13 }}>
            Approvals{pendingCount > 0 ? ` · ${pendingCount} pending` : ""}
          </Link>
        )}
      </div>
      <hr className="rule" style={{ margin: "18px 0 30px" }} />

      <h1 style={{ fontSize: "clamp(32px,5vw,44px)", marginBottom: 12 }}>Request leave.</h1>
      <p className="serif muted" style={{ fontSize: 18, maxWidth: "46ch", margin: "0 0 36px" }}>
        Add your dates and this goes to the founder for approval. You’ll hear back by email either way.
      </p>

      <LeaveForm
        balance={{
          entitlement: balance.entitlement,
          remaining: balance.remaining,
          windowLabel: balance.windowLabel,
          cycleEnd: balance.cycleEnd,
          joinDateLabel: balance.joinDateLabel,
        }}
      />

      {/* My requests */}
      <hr className="rule" style={{ margin: "48px 0 24px" }} />
      <h2 style={{ fontSize: 22, marginBottom: 4 }}>Your requests</h2>
      <p className="faint" style={{ fontSize: 13, margin: "0 0 18px" }}>Most recent first.</p>

      {myRequests.length === 0 ? (
        <p className="muted serif" style={{ fontSize: 16 }}>No requests yet.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {myRequests.map((r) => (
            <div key={r.id} className="card" style={{ padding: "14px 18px", display: "flex", alignItems: "center", gap: 14 }}>
              <div style={{ flex: 1 }}>
                <div className="serif" style={{ fontSize: 16 }}>
                  {fmtDate(r.startDate)} → {fmtDate(r.endDate)}
                </div>
                <div className="faint" style={{ fontSize: 12.5 }}>
                  {r.workingDays} working day(s){r.reason ? ` · ${r.reason}` : ""}
                </div>
              </div>
              <StatusBadge status={r.status as LeaveStatus} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

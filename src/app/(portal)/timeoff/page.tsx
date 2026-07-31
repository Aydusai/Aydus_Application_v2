import { redirect } from "next/navigation";
import { requireUser, can, getBalance, fmtDate, type LeaveStatus } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { LeaveForm, StatusBadge } from "./timeoff-client";

export default async function TimeOffPage() {
  const sessionUser = await requireUser();
  const canRequest = can(sessionUser, "timeoff.request");
  const canViewOwn = can(sessionUser, "timeoff.view_own");

  // Nothing personal to show here → route reviewers to the approvals list, and
  // anyone with no time-off access at all away. The request form below is ONLY
  // ever rendered for users who actually hold the "request leave" permission, so
  // a view-all/approver account never sees a form it can't use.
  if (!canRequest && !canViewOwn) {
    if (can(sessionUser, "timeoff.approve") || can(sessionUser, "timeoff.view_all")) {
      redirect("/timeoff/approvals");
    }
    redirect("/?denied=1");
  }

  const dbUser = await prisma.user.findUniqueOrThrow({ where: { id: sessionUser.id } });
  const myRequests = await prisma.leaveRequest.findMany({
    where: { userId: dbUser.id },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  const balance = canRequest ? await getBalance(dbUser) : null;

  return (
    <div style={{ maxWidth: 640 }}>
      {canRequest && balance ? (
        <>
          <h1 style={{ fontSize: "clamp(32px,5vw,44px)", marginBottom: 12 }}>Request leave.</h1>
          <p className="serif muted" style={{ fontSize: 18, maxWidth: "46ch", margin: "0 0 36px" }}>
            This request goes to the Aydus for approval. You’ll hear back by email either way.
          </p>

          <LeaveForm
            balance={{
              entitlement: balance.entitlement,
              monthlyRate: balance.monthlyRate,
              accrued: balance.accrued,
              available: balance.available,
              remaining: balance.remaining,
              windowLabel: balance.windowLabel,
              cycleEnd: balance.cycleEnd,
              joinDateLabel: balance.joinDateLabel,
            }}
          />

          <hr className="rule" style={{ margin: "48px 0 24px" }} />
          <h2 style={{ fontSize: 22, marginBottom: 4 }}>Your requests</h2>
          <p className="faint" style={{ fontSize: 13, margin: "0 0 18px" }}>Most recent first.</p>
        </>
      ) : (
        <>
          <h1 style={{ fontSize: "clamp(32px,5vw,44px)", marginBottom: 8 }}>Your leave.</h1>
          <p className="faint" style={{ fontSize: 13, margin: "0 0 22px" }}>Most recent first.</p>
        </>
      )}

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
                  {r.workingDays} working day(s)
                  {r.unpaidDays > 0 ? ` (${r.paidDays} paid + ${r.unpaidDays} unpaid)` : ""}
                  {r.reason ? ` · ${r.reason}` : ""}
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

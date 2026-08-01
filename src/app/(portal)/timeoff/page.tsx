import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, can, getBalance, fmtDate, type LeaveStatus } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { LeaveForm, StatusBadge, DecisionButtons } from "./timeoff-client";

/**
 * Everything time-off in one screen, ordered by what needs attention:
 *   1. Pending approvals   — for approvers and overseers (what's waiting on you)
 *   2. Request leave       — for anyone who can request (the form + balance)
 *   3. Your requests       — their own history
 * Decided leave lives behind the "Leave records" button, so this page stays
 * about what's outstanding rather than the whole archive.
 */
export default async function TimeOffPage() {
  const sessionUser = await requireUser();
  const canRequest = can(sessionUser, "timeoff.request");
  const canViewOwn = can(sessionUser, "timeoff.view_own");
  const canApprove = can(sessionUser, "timeoff.approve");
  const canViewAll = can(sessionUser, "timeoff.view_all");

  const canOwn = canRequest || canViewOwn;
  const canReview = canApprove || canViewAll;
  if (!canOwn && !canReview) redirect("/?denied=1");

  // Pending queue — only loaded for people who can act on or oversee it.
  const pending = canReview
    ? await prisma.leaveRequest.findMany({
        where: { status: "PENDING" },
        include: { user: true },
        orderBy: { createdAt: "asc" },
      })
    : [];
  const pendingWithBalance = await Promise.all(
    pending.map(async (r) => ({ req: r, balance: await getBalance(r.user, r.startDate) }))
  );

  // Their own side of things.
  const dbUser = canOwn ? await prisma.user.findUniqueOrThrow({ where: { id: sessionUser.id } }) : null;
  const myRequests = dbUser
    ? await prisma.leaveRequest.findMany({
        where: { userId: dbUser.id },
        orderBy: { createdAt: "desc" },
        take: 20,
      })
    : [];
  const balance = dbUser && canRequest ? await getBalance(dbUser) : null;

  return (
    <div style={{ maxWidth: 860 }}>
      {/* ── 1. Pending approvals ── */}
      {canReview && (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap" }}>
            <div>
              <h1 style={{ fontSize: "clamp(30px,5vw,42px)", marginBottom: 10 }}>Pending approvals.</h1>
              <p className="serif muted" style={{ fontSize: 18, margin: "0 0 26px" }}>
                {pending.length === 0
                  ? "Nothing waiting — you're all caught up."
                  : `${pending.length} request(s) awaiting a decision.`}
              </p>
            </div>
            {canViewAll && (
              <Link href="/timeoff/records" className="btn btn-ghost" style={{ padding: "9px 18px", fontSize: 13, whiteSpace: "nowrap" }}>
                Leave records
              </Link>
            )}
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {pendingWithBalance.map(({ req: r, balance: bal }) => {
              // Paid only as far as they'd accrued by the first day off; rest unpaid.
              const paid = Math.round(Math.max(0, Math.min(r.workingDays, bal.available)) * 10) / 10;
              const over = Math.round((r.workingDays - paid) * 10) / 10;
              const after = Math.round((bal.available - paid) * 10) / 10;
              return (
                <div key={r.id} className="card" style={{ padding: "20px 22px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
                    <div style={{ flex: 1, minWidth: 220 }}>
                      <div style={{ fontSize: 15, fontWeight: 600 }}>{r.user.name || r.user.email}</div>
                      <div className="serif" style={{ fontSize: 18, margin: "6px 0 4px" }}>
                        {fmtDate(r.startDate)} → {fmtDate(r.endDate)}
                      </div>
                      <div className="faint" style={{ fontSize: 13 }}>
                        {r.workingDays} working day(s) · accrued {bal.accrued} of {bal.entitlement}, {bal.available} available
                        {over > 0 ? ` · ⚠ ${paid} paid + ${over} unpaid` : ` · all paid, ${after} left after this`}
                      </div>
                      {r.reason && (
                        <div className="muted serif" style={{ fontSize: 15, marginTop: 8 }}>“{r.reason}”</div>
                      )}
                    </div>
                    {canApprove && <DecisionButtons requestId={r.id} />}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* ── 2. Request leave + 3. Your requests ── */}
      {canOwn && (
        <div style={{ maxWidth: 640 }}>
          {canReview && <hr className="rule" style={{ margin: "48px 0 28px" }} />}

          {canRequest && balance ? (
            <>
              {canReview ? (
                <h2 style={{ fontSize: 26, marginBottom: 10 }}>Request leave.</h2>
              ) : (
                <>
                  <h1 style={{ fontSize: "clamp(32px,5vw,44px)", marginBottom: 12 }}>Request leave.</h1>
                  <p className="serif muted" style={{ fontSize: 18, maxWidth: "46ch", margin: "0 0 36px" }}>
                    This request goes to the Aydus for approval. You’ll hear back by email either way.
                  </p>
                </>
              )}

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
              {/* Heading level follows position: top of the page when there's no
                  approvals section above, a subsection when there is. */}
              {canReview ? (
                <h2 style={{ fontSize: 24, marginBottom: 8 }}>Your leave.</h2>
              ) : (
                <h1 style={{ fontSize: "clamp(32px,5vw,44px)", marginBottom: 8 }}>Your leave.</h1>
              )}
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
      )}
    </div>
  );
}

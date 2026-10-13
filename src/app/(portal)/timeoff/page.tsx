import { redirect } from "next/navigation";
import { requireUser, can, getBalance, fmtDate, type LeaveStatus } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { LeaveForm, StatusBadge, DecisionButtons, TimeOffNav } from "./timeoff-client";
import { StudioHead } from "../studio";

/**
 * Everything time-off in one screen, ordered by what needs attention:
 *   1. Pending approvals   - for approvers and overseers (what's waiting on you)
 *   2. Request leave       - for anyone who can request (the form + balance)
 *   3. Your requests       - their own history
 * Decided leave lives behind the "Leave records" button, so this page stays
 * about what's outstanding rather than the whole archive.
 */
export default async function TimeOffPage() {
  const sessionUser = await requireUser();
  // "Request leave" covers both submitting and seeing your own history - they
  // were never worth separating. Approving inherently means seeing everyone's
  // pending requests, so that's one permission too.
  const canOwn = can(sessionUser, "timeoff.request");
  const canReview = can(sessionUser, "timeoff.approve");
  const canViewRecords = can(sessionUser, "timeoff.view_records");
  // Someone who can only read records belongs on that tab, not this one.
  if (!canOwn && !canReview) {
    if (canViewRecords) redirect("/timeoff/records");
    redirect("/?denied=1");
  }

  // Pending queue - only loaded for people who can act on or oversee it.
  const pending = canReview
    ? await prisma.leaveRequest.findMany({
        where: { status: "PENDING" },
        include: { user: true },
        orderBy: { createdAt: "asc" },
      })
    : [];
  // Balances as of today, not as of the leave's first day. Dated to the request
  // start, this card claimed a person had accrued days they hadn't yet earned,
  // and contradicted the same person's Leave balance box on the same screen.
  //
  // One balance per person rather than per request: several pending requests
  // from the same person share a cycle, and their splits are worked out
  // together, so asking once is both cheaper and the only way they agree.
  const balances = new Map<string, Awaited<ReturnType<typeof getBalance>>>();
  for (const r of pending) {
    if (!balances.has(r.userId)) balances.set(r.userId, await getBalance(r.user));
  }
  const pendingWithBalance = pending.map((r) => ({ req: r, balance: balances.get(r.userId)! }));

  // Their own side of things.
  const dbUser = canOwn ? await prisma.user.findUniqueOrThrow({ where: { id: sessionUser.id } }) : null;
  const myRequests = dbUser
    ? await prisma.leaveRequest.findMany({
        where: { userId: dbUser.id },
        orderBy: { createdAt: "desc" },
        take: 20,
      })
    : [];
  const balance = dbUser ? await getBalance(dbUser) : null;

  const row: React.CSSProperties = { background: "var(--panel)", borderRadius: 16, padding: "14px 16px" };

  return (
    <div className="studio-page" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <StudioHead
        title="Time Off"
        tint="peach"
        subtitle={canReview ? "Requests waiting on you, then your own leave." : "Request leave, see your balance, and follow your requests."}
      >
        <TimeOffNav canRequest={canOwn} canViewRecords={canViewRecords} />
      </StudioHead>

      {/* ── 1. Pending approvals ── */}
      {canReview && (
        <section className="studio-card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <h2 className="studio-card-title">Pending approvals</h2>
            <span className="studio-count">{pending.length}</span>
          </div>
          {pending.length === 0 ? (
            <p style={{ fontSize: 15, color: "var(--soft)", margin: 0 }}>Nothing waiting. You&rsquo;re all caught up.</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {pendingWithBalance.map(({ req: r, balance: bal }) => {
                // The live split, not the one stored when the request was made.
                // Until a request is decided its share can still move: approving
                // an earlier one, or a month's accrual landing, changes what's
                // left for this one.
                const split = bal.pending.find((p) => p.id === r.id);
                const paid = split?.paid ?? r.paidDays;
                const over = split?.unpaid ?? r.unpaidDays;
                return (
                  <div key={r.id} style={{ ...row, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
                    <div style={{ flex: 1, minWidth: 220 }}>
                      <div style={{ fontSize: 15.5, fontWeight: 700 }}>{r.user.name || r.user.email}</div>
                      <div style={{ fontSize: 15, margin: "3px 0 2px" }}>
                        {fmtDate(r.startDate)} → {fmtDate(r.endDate)}
                      </div>
                      <div style={{ fontSize: 13, color: "var(--soft)" }}>
                        {r.workingDays} working day(s) · accrued {bal.accrued} of {bal.entitlement}, {bal.availed} availed
                        {over > 0 ? (
                          <span style={{ color: "var(--warn)", fontWeight: 600 }}> · {paid} paid + {over} unpaid</span>
                        ) : " · all paid"}
                      </div>
                      {r.reason && <div style={{ fontSize: 14, color: "var(--soft)", marginTop: 6 }}>&ldquo;{r.reason}&rdquo;</div>}
                    </div>
                    <DecisionButtons requestId={r.id} />
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ── 2. Request leave + balance ── */}
      {canOwn && balance && (
        <LeaveForm
          balance={{
            entitlement: balance.entitlement,
            monthlyRate: balance.monthlyRate,
            accrued: balance.accrued,
            used: balance.used,
            availed: balance.availed,
            available: balance.available,
            remaining: balance.remaining,
            windowLabel: balance.windowLabel,
            cycleEnd: balance.cycleEnd,
            joinDateLabel: balance.joinDateLabel,
          }}
        />
      )}

      {/* ── 3. Your requests ── */}
      {canOwn && (
        <section className="studio-card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
            <h2 className="studio-card-title">Your requests</h2>
            <span style={{ fontSize: 13, color: "var(--faint)" }}>Most recent first</span>
          </div>
          {myRequests.length === 0 ? (
            <p style={{ fontSize: 15, color: "var(--soft)", margin: 0 }}>No requests yet.</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {myRequests.map((r) => (
                <div key={r.id} style={{ ...row, display: "flex", alignItems: "center", gap: 14 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 15, fontWeight: 600 }}>
                      {fmtDate(r.startDate)} → {fmtDate(r.endDate)}
                    </div>
                    <div style={{ fontSize: 13, color: "var(--soft)" }}>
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
        </section>
      )}
    </div>
  );
}

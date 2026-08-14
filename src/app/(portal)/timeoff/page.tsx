import { redirect } from "next/navigation";
import { requireUser, can, getBalance, fmtDate, type LeaveStatus } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { LeaveForm, StatusBadge, DecisionButtons, TimeOffNav } from "./timeoff-client";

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
  // "Request leave" covers both submitting and seeing your own history — they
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

  // Pending queue — only loaded for people who can act on or oversee it.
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

  return (
    <div style={{ maxWidth: 860 }}>
      <TimeOffNav canRequest={canOwn} canViewRecords={canViewRecords} />

      {/* ── 1. Pending approvals ── */}
      {canReview && (
        <>
          <h1 style={{ fontSize: "clamp(30px,5vw,42px)", marginBottom: 10 }}>Pending approvals.</h1>
          <p className="serif muted" style={{ fontSize: 18, margin: "0 0 26px" }}>
            {pending.length === 0
              ? "Nothing waiting — you're all caught up."
              : `${pending.length} request(s) awaiting a decision.`}
          </p>

          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {pendingWithBalance.map(({ req: r, balance: bal }) => {
              // The live split, not the one stored when the request was made.
              // Until a request is decided its share can still move: approving
              // an earlier one, or a month's accrual landing, changes what's
              // left for this one.
              const split = bal.pending.find((p) => p.id === r.id);
              const paid = split?.paid ?? r.paidDays;
              const over = split?.unpaid ?? r.unpaidDays;
              return (
                <div key={r.id} className="card" style={{ padding: "20px 22px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
                    <div style={{ flex: 1, minWidth: 220 }}>
                      <div style={{ fontSize: 15, fontWeight: 600 }}>{r.user.name || r.user.email}</div>
                      <div className="serif" style={{ fontSize: 18, margin: "6px 0 4px" }}>
                        {fmtDate(r.startDate)} → {fmtDate(r.endDate)}
                      </div>
                      <div className="faint" style={{ fontSize: 13 }}>
                        {r.workingDays} working day(s) · accrued {bal.accrued} of {bal.entitlement}, {bal.availed} availed
                        {over > 0 ? ` · ⚠ ${paid} paid + ${over} unpaid` : ` · all paid`}
                      </div>
                      {r.reason && (
                        <div className="muted serif" style={{ fontSize: 15, marginTop: 8 }}>“{r.reason}”</div>
                      )}
                    </div>
                    <DecisionButtons requestId={r.id} />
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

          {/* Heading level follows position: top of the page on its own, a
              subsection when the approvals queue sits above it. */}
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

          {balance && (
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

import { redirect } from "next/navigation";
import { requireUser, can, getBalance, fmtDate, isAdminAccess, managedByWhere, type LeaveStatus } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { LeaveForm, StatusBadge, DecisionButtons, TimeOffNav } from "./timeoff-client";
import { PersonPhoto } from "../avatar";

/**
 * Everything time-off in one screen, ordered by what needs attention:
 *   1. Pending approvals   - for approvers and overseers (what's waiting on you)
 *   2. Request leave       - for anyone who can request (the form + balance)
 *   3. Your requests       - their own history
 * Decided leave lives behind the "Leave records" button, so this page stays
 * about what's outstanding rather than the whole archive.
 */
export default async function TimeOffPage({ searchParams }: { searchParams: Promise<{ legacy?: string }> }) {
  const sessionUser = await requireUser();
  // Hidden: Leaves & WFH replaced this screen. Admins can still reach it at
  // ?legacy=1 (e.g. to clear requests still pending in the old queue).
  const { legacy } = await searchParams;
  if (!(legacy === "1" && isAdminAccess(sessionUser))) redirect("/attendance?tab=apply");
  // "Request leave" covers both submitting and seeing your own history - they
  // were never worth separating. Approving inherently means seeing everyone's
  // pending requests, so that's one permission too.
  const canOwn = can(sessionUser, "timeoff.request");
  // Leave is decided by the requester's manager(s) (or the Super Admin), so the
  // queue is the requests of the people this person manages.
  const isSuper = sessionUser.role === "SUPER_ADMIN";
  const canReview = isSuper || (await prisma.user.count({ where: managedByWhere(sessionUser.id) })) > 0;
  const canViewRecords = can(sessionUser, "timeoff.view_records");
  // Someone who can only read records belongs on that tab, not this one.
  if (!canOwn && !canReview) {
    if (canViewRecords) redirect("/timeoff/records");
    redirect("/?denied=1");
  }

  // Pending queue - only loaded for people who can act on or oversee it.
  const pending = canReview
    ? await prisma.leaveRequest.findMany({
        where: { status: "PENDING", ...(isSuper ? {} : { user: managedByWhere(sessionUser.id) }) },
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
    <div className="studio-page fl-page fp-page">
      <header>
        <h1 className="fl-title">Time Off</h1>
        <p className="fl-sub">
          {canReview ? "Requests waiting on you, then your own leave." : "Request leave, see your balance, and follow your requests."}
        </p>
        <TimeOffNav canRequest={canOwn} canViewRecords={canViewRecords} />
      </header>

      {/* ── 1. Pending approvals ── */}
      {canReview && (
        <section aria-labelledby="fp-pa-h">
          <div className="fp-sec-head">
            <h2 id="fp-pa-h" className="fl-h">Pending approvals</h2>
            <span className="fl-count">{pending.length}</span>
            {pending.length > 1 && <span className="fp-sec-note">Oldest first</span>}
          </div>
          {pending.length === 0 ? (
            <p className="fl-empty" style={{ margin: 0 }}>Nothing waiting. You&rsquo;re all caught up.</p>
          ) : (
            <div>
              {pendingWithBalance.map(({ req: r, balance: bal }) => {
                // The live split, not the one stored when the request was made.
                // Until a request is decided its share can still move: approving
                // an earlier one, or a month's accrual landing, changes what's
                // left for this one.
                const split = bal.pending.find((p) => p.id === r.id);
                const paid = split?.paid ?? r.paidDays;
                const over = split?.unpaid ?? r.unpaidDays;
                const who = r.user.name || r.user.email;
                return (
                  <div key={r.id} className="fp-row wrap">
                    <span aria-hidden="true" className="fp-avatar" style={{ position: "relative", overflow: "hidden" }}>{(who || "?").trim().charAt(0).toUpperCase()}<PersonPhoto userId={r.userId} /></span>
                    <div className="fp-row-main">
                      <span className="fp-row-title">
                        <b>{who}</b>
                        <span className="fl-muted"> · </span>
                        {fmtDate(r.startDate)} → {fmtDate(r.endDate)}
                      </span>
                      <span className="fp-row-meta">
                        {r.workingDays} working day(s) · accrued {bal.accrued} of {bal.entitlement}, {bal.availed} availed ·{" "}
                        {over > 0 ? <b>{paid} paid + {over} unpaid</b> : "all paid"}
                      </span>
                      {r.reason && <span className="fp-row-quote">&ldquo;{r.reason}&rdquo;</span>}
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
        <section aria-labelledby="fp-yr-h">
          <div className="fp-sec-head">
            <h2 id="fp-yr-h" className="fl-h">Your requests</h2>
            <span className="fl-count">{myRequests.length}</span>
            <span className="fp-sec-note">Most recent first</span>
          </div>
          {myRequests.length === 0 ? (
            <p className="fl-empty" style={{ margin: 0 }}>No requests yet.</p>
          ) : (
            <div>
              {myRequests.map((r) => {
                const off = r.status === "DENIED" || r.status === "CANCELLED";
                return (
                  <div key={r.id} className="fp-row">
                    <svg className={`fp-row-icon${r.status === "PENDING" ? " on" : ""}`} width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2z" />
                    </svg>
                    <div className="fp-row-main">
                      <span className={`fp-row-title${off ? " is-off" : ""}`}>
                        {fmtDate(r.startDate)} → {fmtDate(r.endDate)}
                      </span>
                      <span className="fp-row-meta">
                        {r.workingDays} working day(s)
                        {r.unpaidDays > 0 ? ` (${r.paidDays} paid + ${r.unpaidDays} unpaid)` : ""}
                        {r.reason ? ` · ${r.reason}` : ""}
                      </span>
                    </div>
                    <StatusBadge status={r.status as LeaveStatus} />
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

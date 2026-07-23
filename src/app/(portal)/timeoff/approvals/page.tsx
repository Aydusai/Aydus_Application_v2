import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, can, getBalance, fmtDate } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { DecisionButtons } from "../timeoff-client";

export default async function ApprovalsPage() {
  const user = await requireUser();
  if (!can(user, "timeoff.approve") && !can(user, "timeoff.view_all")) redirect("/?denied=1");
  const canDecide = can(user, "timeoff.approve");

  const pending = await prisma.leaveRequest.findMany({
    where: { status: "PENDING" },
    include: { user: true },
    orderBy: { createdAt: "asc" },
  });

  // Each requester's balance (for the window their leave falls in).
  const withBalance = await Promise.all(
    pending.map(async (r) => ({
      req: r,
      balance: await getBalance(r.user, r.startDate),
    }))
  );

  return (
    <div style={{ maxWidth: 760 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div className="eyebrow"><span>Aydus</span><span className="dot" /><span>Approvals</span></div>
        <Link href="/timeoff" className="link" style={{ fontSize: 13 }}>Back to Time Off</Link>
      </div>
      <hr className="rule" style={{ margin: "18px 0 30px" }} />

      <h1 style={{ fontSize: "clamp(30px,5vw,42px)", marginBottom: 10 }}>Pending approvals.</h1>
      <p className="serif muted" style={{ fontSize: 18, margin: "0 0 34px" }}>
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
    </div>
  );
}

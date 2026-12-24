import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, fmtDate } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { CATEGORIES, categoryLabel, REIMBURSEMENTS_ENABLED } from "@/lib/reimbursement";
import { isClaimsAdmin, claimedByMonth } from "@/lib/claims";
import { razorpaySetup, PAYOUT_LABEL, type PayoutStatus } from "@/lib/razorpay";
import { NewClaimButton, BudgetMeters, MyClaims, ApprovalQueue, PayoutQueue, type ClaimRow, type CategoryOption } from "./reimbursements-client";

export const dynamic = "force-dynamic";

type Tab = "reimbursements" | "payments" | "approvals" | "payouts";

/**
 * Reimbursements (the three policy categories, with their limits) and
 * Payments (anything else the company owes someone, paid in full). Everyone
 * files their own; admins approve them, then pay them through RazorpayX.
 */
export default async function ReimbursementsPage({ searchParams }: { searchParams: Promise<{ tab?: string; focus?: string }> }) {
  const user = await requireUser();
  // Hidden until RazorpayX is connected (see REIMBURSEMENTS_ENABLED).
  if (!REIMBURSEMENTS_ENABLED || user.userType === "EXTERNAL") redirect("/");
  const admin = isClaimsAdmin(user);
  const sp = await searchParams;
  const tabs: Tab[] = admin ? ["reimbursements", "payments", "approvals", "payouts"] : ["reimbursements", "payments"];
  const tab: Tab = tabs.includes(sp.tab as Tab) ? (sp.tab as Tab) : "reimbursements";

  const now = new Date();
  const yearAgo = new Date(Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth(), 1));
  const include = {
    user: { select: { id: true, name: true, email: true } },
    items: { include: { files: { select: { id: true, name: true } } } },
  } as const;

  const [mine, usage, pending, approved, pendingCount, readyCount, banks] = await Promise.all([
    prisma.reimbursement.findMany({ where: { userId: user.id }, include, orderBy: { createdAt: "desc" }, take: 200 }),
    claimedByMonth(user.id, { since: yearAgo }),
    admin && tab === "approvals"
      ? prisma.reimbursement.findMany({ where: { status: "PENDING" }, include, orderBy: { createdAt: "asc" }, take: 300 })
      : Promise.resolve([]),
    admin && tab === "payouts"
      ? prisma.reimbursement.findMany({ where: { status: "APPROVED" }, include, orderBy: [{ decidedAt: "desc" }], take: 300 })
      : Promise.resolve([]),
    admin ? prisma.reimbursement.count({ where: { status: "PENDING" } }) : Promise.resolve(0),
    admin ? prisma.reimbursement.count({ where: { status: "APPROVED", payoutStatus: { in: ["READY", "FAILED"] } } }) : Promise.resolve(0),
    admin && tab === "payouts" ? prisma.employeeKyc.findMany({ select: { userId: true, accountNumber: true, ifsc: true } }) : Promise.resolve([]),
  ]);
  const deciderIds = [...new Set([...mine, ...approved].map((c) => c.decidedById).filter((x): x is string => !!x))];
  const deciders = deciderIds.length
    ? await prisma.user.findMany({ where: { id: { in: deciderIds } }, select: { id: true, name: true, email: true } })
    : [];
  const deciderName = new Map(deciders.map((d) => [d.id, d.name?.trim() || d.email]));
  const hasBank = new Set(banks.filter((b) => b.accountNumber && b.ifsc).map((b) => b.userId));

  const toRow = (c: (typeof mine)[number]): ClaimRow => {
    const item = c.items[0];
    const status = c.status as ClaimRow["status"];
    const payout = (c.payoutStatus as PayoutStatus | null) ?? null;
    return {
      id: c.id,
      kind: c.kind as ClaimRow["kind"],
      person: c.user.name?.trim() || c.user.email,
      personId: c.user.id,
      category: categoryLabel(item?.category ?? ""),
      description: item?.description ?? "",
      expenseDate: item?.expenseDate ? fmtDate(item.expenseDate) : fmtDate(c.forMonth),
      filedOn: fmtDate(c.createdAt),
      spend: item?.spend ?? 0,
      claimable: c.items.reduce((s, i) => s + i.claimable, 0),
      status,
      statusLabel: status === "PENDING" ? "Waiting for approval" : status === "DENIED" ? "Not approved" : payout ? PAYOUT_LABEL[payout] : "Approved",
      payoutStatus: payout,
      payoutError: c.payoutError,
      payoutUtr: c.payoutUtr,
      paidOn: c.paidAt ? fmtDate(c.paidAt) : null,
      decisionNote: c.decisionNote,
      decidedBy: c.decidedById ? deciderName.get(c.decidedById) ?? null : null,
      edited: c.editedByApprover,
      files: c.items.flatMap((i) => i.files),
      hasBank: hasBank.has(c.user.id),
    };
  };

  // This month's limits, for the meters at the top of the Reimbursements tab.
  const thisMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const categories: CategoryOption[] = CATEGORIES.map((c) => ({ key: c.key, label: c.label, rate: c.rate, budget: c.budget, limitLabel: c.limitLabel }));
  const meters = CATEGORIES.filter((c) => c.budget !== null).map((c) => ({
    label: c.label, budget: c.budget!, used: usage[`${thisMonth}|${c.key}`] ?? 0,
  }));

  const rz = razorpaySetup();
  const kindRows = (k: "REIMBURSEMENT" | "PAYMENT") => mine.filter((c) => c.kind === k).map(toRow);
  const TAB_LABEL: Record<Tab, string> = { reimbursements: "Reimbursements", payments: "Payments", approvals: "Approvals", payouts: "Payouts" };
  const counts: Partial<Record<Tab, number>> = { approvals: pendingCount, payouts: readyCount };

  return (
    <div className="pg">
      <header className="adm2-head has-tabs">
        <div className="adm2-head-row">
          <div className="adm2-head-titles">
            <h1 className="pg-title">Reimbursements</h1>
            <p className="adm2-head-sub">
              {tab === "payments"
                ? "Money you spent for Aydus that isn't one of the reimbursement categories, or an invoice to be paid. Paid in full once an admin approves it."
                : tab === "approvals"
                  ? "Claims waiting for a decision. Approved ones move to Payouts."
                  : tab === "payouts"
                    ? "Approved claims, ready to be paid through Razorpay."
                    : "Health and wellness, reading and other expenses the company covers. An admin approves each claim before it's paid."}
            </p>
          </div>
          {(tab === "reimbursements" || tab === "payments") && (
            <div className="adm2-head-acts">
              <NewClaimButton kind={tab === "payments" ? "PAYMENT" : "REIMBURSEMENT"} categories={categories} usage={usage} />
            </div>
          )}
        </div>
        <nav className="adm2-tabs" aria-label="Sections">
          {tabs.map((t) => (
            <Link key={t} href={`/reimbursements?tab=${t}`} className={`adm2-tab${t === tab ? " on" : ""}`} aria-current={t === tab ? "page" : undefined}>
              {TAB_LABEL[t]}
              {!!counts[t] && <span className="adm2-tab-count">{counts[t]}</span>}
            </Link>
          ))}
        </nav>
      </header>
      <div className="pg-body">
        {tab === "reimbursements" && (
          <>
            <BudgetMeters meters={meters} />
            <MyClaims rows={kindRows("REIMBURSEMENT")} kind="REIMBURSEMENT" focus={sp.focus} />
          </>
        )}
        {tab === "payments" && <MyClaims rows={kindRows("PAYMENT")} kind="PAYMENT" focus={sp.focus} />}
        {tab === "approvals" && admin && <ApprovalQueue rows={pending.map(toRow)} meId={user.id} superAdmin={user.role === "SUPER_ADMIN"} focus={sp.focus} />}
        {tab === "payouts" && admin && (
          <PayoutQueue rows={approved.map(toRow)} razorpay={{ connected: rz.connected, testMode: rz.testMode, webhook: rz.webhook, missing: rz.missing }} />
        )}
      </div>
    </div>
  );
}

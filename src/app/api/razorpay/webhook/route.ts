import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notify, audit, sendClaimPaidEmail } from "@/lib/core";
import { verifyWebhook, fromRazorpay } from "@/lib/razorpay";

// RazorpayX tells the portal when a payout moves on (processed, failed,
// reversed...). Set this URL as a webhook in RazorpayX, with the same secret
// as RAZORPAYX_WEBHOOK_SECRET. Unsigned or wrongly signed calls are refused.
// Razorpay can send the same event more than once, so an update that doesn't
// change anything is ignored.

type PayoutEntity = { id?: string; status?: string; utr?: string | null; reference_id?: string; failure_reason?: string | null; status_details?: { description?: string } | null };

export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifyWebhook(raw, req.headers.get("x-razorpay-signature"))) {
    return new NextResponse("Bad signature.", { status: 401 });
  }
  let event: { event?: string; payload?: { payout?: { entity?: PayoutEntity } } };
  try { event = JSON.parse(raw); } catch { return new NextResponse("Bad body.", { status: 400 }); }
  const p = event.payload?.payout?.entity;
  if (!p?.id || !p.status) return NextResponse.json({ ok: true, ignored: true });

  const claim = await prisma.reimbursement.findFirst({
    where: { OR: [{ payoutId: p.id }, ...(p.reference_id ? [{ id: p.reference_id }] : [])] },
    include: { user: { select: { email: true } }, items: { select: { claimable: true, description: true } } },
  });
  if (!claim) return NextResponse.json({ ok: true, ignored: true });

  const status = fromRazorpay(p.status);
  if (claim.payoutStatus === status && (claim.payoutUtr ?? null) === (p.utr ?? null)) return NextResponse.json({ ok: true, duplicate: true });
  // A paid claim stays paid unless Razorpay reverses it.
  if (claim.payoutStatus === "PAID" && status !== "REVERSED") return NextResponse.json({ ok: true, ignored: true });

  const error = status === "FAILED" || status === "REVERSED" ? (p.status_details?.description || p.failure_reason || `Razorpay: ${p.status}`) : null;
  await prisma.reimbursement.update({
    where: { id: claim.id },
    data: {
      payoutId: p.id, payoutStatus: status, payoutUtr: p.utr ?? claim.payoutUtr, payoutError: error, payoutUpdatedAt: new Date(),
      ...(status === "PAID" ? { paidAt: new Date() } : {}),
    },
  });
  await audit({ actorId: null, actorEmail: "razorpay", action: `claim.payout_${status.toLowerCase()}`, target: claim.id, meta: { payoutId: p.id, event: event.event } });

  const amount = claim.items.reduce((s, i) => s + i.claimable, 0);
  if (status === "PAID") {
    await notify([claim.userId], `Your ${claim.kind === "PAYMENT" ? "payment request" : "reimbursement"} of ₹${amount.toLocaleString("en-IN")} has been paid.`, { href: "/reimbursements" });
    await sendClaimPaidEmail(claim.user.email, { kind: claim.kind, description: claim.items[0]?.description ?? "-", amount, utr: p.utr ?? null }).catch(() => {});
  }
  return NextResponse.json({ ok: true });
}

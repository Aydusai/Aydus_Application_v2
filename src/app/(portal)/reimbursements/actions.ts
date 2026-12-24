"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import {
  requireUser, notify, audit, fmtDate,
  sendClaimFiledEmail, sendClaimDecidedEmail, sendClaimPaidEmail,
} from "@/lib/core";
import { category, categoryLabel, claimableFor, money, PAYMENT_CATEGORY, REIMBURSEMENTS_ENABLED, type ClaimKind } from "@/lib/reimbursement";
import { isClaimsAdmin, claimsAdmins, claimedByMonth, monthKey, monthStart, payoutBankFor } from "@/lib/claims";
import { putReceipt, deleteReceipt, allowedReceiptType } from "@/lib/storage";
import { razorpaySetup, createPayout } from "@/lib/razorpay";

type Result = { ok: boolean; message?: string };

const MAX_FILES = 5;
const MAX_FILE_MB = 5;
const MAX_AMOUNT = 1_000_000; // ₹10 lakh: anything larger is a typo, or not a claim

const text = (f: FormData, k: string) => { const v = f.get(k); return typeof v === "string" ? v.trim() : ""; };

/** "2026-12-14" → UTC midnight, or null. */
function isoDay(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCDate() === +m[3] ? d : null;
}

const personName = (u: { name: string | null; email: string }) => u.name?.trim() || u.email;

/**
 * File a reimbursement (one of the policy categories) or a payment request
 * (anything else, paid in full). Budgets count against the month the money
 * was spent in, not the month it's filed.
 */
export async function submitClaimAction(form: FormData): Promise<Result & { claimable?: number }> {
  const user = await requireUser();
  if (!REIMBURSEMENTS_ENABLED) return { ok: false, message: "Reimbursements aren't open yet." };
  if (user.userType === "EXTERNAL") return { ok: false, message: "External logins can't file claims." };

  const kind = text(form, "kind") as ClaimKind;
  if (kind !== "REIMBURSEMENT" && kind !== "PAYMENT") return { ok: false, message: "Choose what you're claiming for." };
  const cat = kind === "PAYMENT" ? PAYMENT_CATEGORY : text(form, "category");
  if (kind === "REIMBURSEMENT" && !category(cat)) return { ok: false, message: "Please pick a type of reimbursement." };

  const expenseDate = isoDay(text(form, "expenseDate"));
  if (!expenseDate) return { ok: false, message: "Choose the expense date." };
  const today = new Date();
  if (expenseDate.getTime() > Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()) + 86_400_000) {
    return { ok: false, message: "The expense date can't be in the future." };
  }
  const description = text(form, "description").slice(0, 2000);
  if (description.length < 3) return { ok: false, message: "Add a short description of what this was for." };

  const spend = money(Number(text(form, "amount").replace(/[,₹\s]/g, "")));
  if (!(spend > 0)) return { ok: false, message: "Enter the amount on the invoice." };
  if (spend > MAX_AMOUNT) return { ok: false, message: "That amount looks too large. Check it and try again." };

  const files = form.getAll("files").filter((v): v is File => v instanceof File && v.size > 0);
  if (files.length === 0) return { ok: false, message: "Attach the invoice or receipt." };
  if (files.length > MAX_FILES) return { ok: false, message: `Attach up to ${MAX_FILES} files.` };
  for (const f of files) {
    if (!allowedReceiptType(f.type)) return { ok: false, message: `${f.name}: attach a JPG, PNG, WebP or PDF.` };
    if (f.size > MAX_FILE_MB * 1024 * 1024) return { ok: false, message: `${f.name} is larger than ${MAX_FILE_MB} MB.` };
  }

  const me = await prisma.user.findUnique({ where: { id: user.id }, select: { name: true, email: true } });
  if (!me) return { ok: false, message: "Your account wasn't found." };

  // What the company pays: the policy rate, then whatever budget is left in that month.
  let claimable = spend;
  if (kind === "REIMBURSEMENT") {
    const used = await claimedByMonth(user.id, { since: monthStart(expenseDate) });
    claimable = claimableFor(cat, spend, used[`${monthKey(expenseDate)}|${cat}`] ?? 0).claimable;
  }

  // Receipts go to storage first; if saving the claim fails they're removed again.
  const stored: { key: string; name: string }[] = [];
  for (const f of files) {
    const put = await putReceipt({
      bytes: new Uint8Array(await f.arrayBuffer()), contentType: f.type, originalName: f.name, personName: personName(me), on: expenseDate,
    });
    if (!put.ok) {
      await Promise.all(stored.map((s) => deleteReceipt(s.key)));
      return { ok: false, message: put.message };
    }
    stored.push({ key: put.key, name: f.name.slice(0, 200) || put.fileName });
  }

  let claimId: string;
  try {
    const claim = await prisma.reimbursement.create({
      data: {
        userId: user.id,
        kind,
        forMonth: monthStart(expenseDate),
        items: {
          create: [{
            category: cat, spend, claimable, description, expenseDate,
            receiptKey: stored[0]?.key ?? null, receiptName: stored[0]?.name ?? null,
            files: { create: stored.map((s) => ({ key: s.key, name: s.name })) },
          }],
        },
      },
      select: { id: true },
    });
    claimId = claim.id;
  } catch (err) {
    console.error("[claims] save failed:", err);
    await Promise.all(stored.map((s) => deleteReceipt(s.key)));
    return { ok: false, message: "Couldn't save your claim. Please try again." };
  }

  const who = personName(me);
  after(async () => {
    const admins = await claimsAdmins();
    const label = kind === "PAYMENT" ? "a payment request" : `a ${categoryLabel(cat).toLowerCase()} reimbursement`;
    await notify(admins.map((a) => a.id), `${who} filed ${label} for ₹${claimable.toLocaleString("en-IN")}. Approve or deny it.`, {
      href: `/reimbursements?tab=approvals&focus=${claimId}`, exceptUserId: user.id,
    });
    await sendClaimFiledEmail(admins.filter((a) => a.id !== user.id).map((a) => a.email), {
      id: claimId, kind, personName: who, category: categoryLabel(cat), description, spend, claimable, expenseDate: fmtDate(expenseDate),
    }).catch((e) => console.error("sendClaimFiledEmail failed:", e));
    await audit({ actorId: user.id, actorEmail: user.email, action: "claim.filed", target: claimId, meta: { kind, category: cat, spend, claimable } });
  });

  revalidatePath("/reimbursements");
  return { ok: true, claimable };
}

/** The claimant takes back a claim nobody has decided yet. */
export async function withdrawClaimAction(id: string): Promise<Result> {
  const user = await requireUser();
  const claim = await prisma.reimbursement.findUnique({
    where: { id },
    select: { userId: true, status: true, items: { select: { receiptKey: true, files: { select: { key: true } } } } },
  });
  if (!claim || claim.userId !== user.id) return { ok: false, message: "Claim not found." };
  if (claim.status !== "PENDING") return { ok: false, message: "This claim has already been decided, so it can't be withdrawn." };
  const del = await prisma.reimbursement.deleteMany({ where: { id, status: "PENDING", userId: user.id } });
  if (del.count !== 1) return { ok: false, message: "This claim has already been decided." };
  const keys = new Set(claim.items.flatMap((i) => [i.receiptKey, ...i.files.map((f) => f.key)]).filter((k): k is string => !!k));
  after(() => Promise.all([...keys].map((k) => deleteReceipt(k))).then(() => undefined));
  await audit({ actorId: user.id, actorEmail: user.email, action: "claim.withdrawn", target: id });
  revalidatePath("/reimbursements");
  return { ok: true };
}

/**
 * Approve or deny. An approver may lower the amount to pay (never raise it
 * above what the policy allows); a denial needs a reason the claimant sees.
 * Approved claims become "Ready to pay".
 */
export async function decideClaimAction(input: { id: string; approve: boolean; note?: string; amount?: number }): Promise<Result> {
  const actor = await requireUser();
  if (!isClaimsAdmin(actor)) return { ok: false, message: "Only admins can approve claims." };
  const note = (input.note ?? "").trim().slice(0, 1000);
  if (!input.approve && note.length < 3) return { ok: false, message: "Say why it's being denied: the person will see this." };

  const claim = await prisma.reimbursement.findUnique({
    where: { id: input.id },
    include: { user: { select: { id: true, name: true, email: true } }, items: true },
  });
  if (!claim) return { ok: false, message: "Claim not found." };
  if (claim.status !== "PENDING") return { ok: false, message: "This claim was already decided." };
  if (claim.userId === actor.id && actor.role !== "SUPER_ADMIN") return { ok: false, message: "Another admin has to decide your own claim." };

  const item = claim.items[0];
  if (!item) return { ok: false, message: "This claim has nothing on it." };
  let payable = item.claimable;
  let edited = false;
  if (input.approve && typeof input.amount === "number" && Number.isFinite(input.amount)) {
    const asked = money(input.amount);
    if (!(asked > 0)) return { ok: false, message: "The amount to pay must be more than ₹0. Deny the claim instead." };
    if (asked > item.claimable) return { ok: false, message: `The most this claim can pay is ₹${item.claimable.toLocaleString("en-IN")}.` };
    if (asked !== item.claimable) { payable = asked; edited = true; }
  }

  const done = await prisma.reimbursement.updateMany({
    where: { id: claim.id, status: "PENDING" },
    data: {
      status: input.approve ? "APPROVED" : "DENIED",
      decidedById: actor.id, decidedAt: new Date(), decisionNote: note || null, editedByApprover: edited,
      ...(input.approve ? { payoutStatus: "READY", payoutUpdatedAt: new Date() } : {}),
    },
  });
  if (done.count !== 1) return { ok: false, message: "This claim was already decided." };
  if (edited) await prisma.reimbursementItem.update({ where: { id: item.id }, data: { claimable: payable } });

  const deciderName = actor.name?.trim() || actor.email || "An admin";
  const what = claim.kind === "PAYMENT" ? "payment request" : "reimbursement";
  after(async () => {
    await notify([claim.userId], input.approve
      ? `${deciderName} approved your ${what} of ₹${payable.toLocaleString("en-IN")}.`
      : `${deciderName} didn't approve your ${what}: ${note}`, { href: `/reimbursements?tab=${claim.kind === "PAYMENT" ? "payments" : "reimbursements"}` });
    await sendClaimDecidedEmail(claim.user.email, {
      kind: claim.kind, approved: input.approve, category: categoryLabel(item.category), description: item.description ?? "-",
      amount: payable, note: note || null, deciderName,
    }).catch((e) => console.error("sendClaimDecidedEmail failed:", e));
    await audit({ actorId: actor.id, actorEmail: actor.email, action: input.approve ? "claim.approved" : "claim.denied", target: claim.id,
      meta: { payable, edited, note: note || undefined } });
  });
  revalidatePath("/reimbursements");
  return { ok: true };
}

/**
 * Send an approved claim's money through RazorpayX. Uses the bank account on
 * the person's KYC record. Safe to press twice: Razorpay de-duplicates on the
 * claim id.
 */
export async function sendPayoutAction(id: string): Promise<Result> {
  const actor = await requireUser();
  if (!isClaimsAdmin(actor)) return { ok: false, message: "Only admins can send payments." };
  if (!razorpaySetup().connected) return { ok: false, message: "Razorpay isn't connected yet. Mark it paid by hand, or connect Razorpay first." };

  const claim = await prisma.reimbursement.findUnique({
    where: { id },
    include: { user: { select: { id: true, name: true, email: true } }, items: { select: { claimable: true, description: true } } },
  });
  if (!claim || claim.status !== "APPROVED") return { ok: false, message: "Only approved claims can be paid." };
  if (claim.payoutStatus && !["READY", "FAILED"].includes(claim.payoutStatus)) return { ok: false, message: "This claim has already been sent for payment." };
  const amount = money(claim.items.reduce((s, i) => s + i.claimable, 0));
  const bank = await payoutBankFor(claim.userId);
  if (!bank) return { ok: false, message: `${personName(claim.user)} has no bank details on file. Add them on their profile (KYC) first.` };

  // Claim the row first, so two admins pressing at once can't both send it.
  const lock = await prisma.reimbursement.updateMany({
    where: { id, status: "APPROVED", OR: [{ payoutStatus: "READY" }, { payoutStatus: "FAILED" }] },
    data: { payoutStatus: "QUEUED", payoutMode: "RAZORPAY", payoutError: null, payoutUpdatedAt: new Date() },
  });
  if (lock.count !== 1) return { ok: false, message: "This claim has already been sent for payment." };

  const res = await createPayout({
    claimId: claim.id, amountRupees: amount,
    person: { id: claim.user.id, name: personName(claim.user), email: claim.user.email },
    bank, note: claim.kind === "PAYMENT" ? "Aydus payment" : "Aydus reimbursement",
  });
  if (!res.ok) {
    await prisma.reimbursement.update({ where: { id }, data: { payoutStatus: "FAILED", payoutError: res.message, payoutUpdatedAt: new Date() } });
    await audit({ actorId: actor.id, actorEmail: actor.email, action: "claim.payout_failed", target: id, meta: { message: res.message } });
    revalidatePath("/reimbursements");
    return { ok: false, message: res.message };
  }
  await prisma.reimbursement.update({
    where: { id },
    data: {
      payoutId: res.payoutId, payoutStatus: res.status, payoutUtr: res.utr, payoutUpdatedAt: new Date(),
      ...(res.status === "PAID" ? { paidAt: new Date() } : {}),
    },
  });
  await audit({ actorId: actor.id, actorEmail: actor.email, action: "claim.payout_sent", target: id, meta: { payoutId: res.payoutId, amount } });
  revalidatePath("/reimbursements");
  return { ok: true, message: `Sent to Razorpay: ₹${amount.toLocaleString("en-IN")} to ${bank.masked}.` };
}

/** Paid outside the portal (bank transfer, or Razorpay's own dashboard): record it. */
export async function markClaimPaidAction(input: { id: string; utr?: string }): Promise<Result> {
  const actor = await requireUser();
  if (!isClaimsAdmin(actor)) return { ok: false, message: "Only admins can mark claims paid." };
  const utr = (input.utr ?? "").trim().replace(/[^A-Za-z0-9-]/g, "").slice(0, 40) || null;
  const claim = await prisma.reimbursement.findUnique({
    where: { id: input.id },
    include: { user: { select: { email: true } }, items: { select: { claimable: true, description: true } } },
  });
  if (!claim || claim.status !== "APPROVED") return { ok: false, message: "Only approved claims can be marked paid." };
  const done = await prisma.reimbursement.updateMany({
    where: { id: claim.id, status: "APPROVED", OR: [{ payoutStatus: "READY" }, { payoutStatus: "FAILED" }, { payoutStatus: null }] },
    data: { payoutStatus: "PAID", payoutMode: "MANUAL", payoutUtr: utr, paidAt: new Date(), payoutError: null, payoutUpdatedAt: new Date() },
  });
  if (done.count !== 1) return { ok: false, message: "This claim is already with Razorpay or paid." };
  const amount = money(claim.items.reduce((s, i) => s + i.claimable, 0));
  after(async () => {
    await notify([claim.userId], `Your ${claim.kind === "PAYMENT" ? "payment request" : "reimbursement"} of ₹${amount.toLocaleString("en-IN")} has been paid.`, { href: "/reimbursements" });
    await sendClaimPaidEmail(claim.user.email, { kind: claim.kind, description: claim.items[0]?.description ?? "-", amount, utr })
      .catch((e) => console.error("sendClaimPaidEmail failed:", e));
    await audit({ actorId: actor.id, actorEmail: actor.email, action: "claim.marked_paid", target: claim.id, meta: { utr } });
  });
  revalidatePath("/reimbursements");
  return { ok: true };
}

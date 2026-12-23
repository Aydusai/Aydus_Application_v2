import { createHmac, timingSafeEqual } from "crypto";

/**
 * RazorpayX Payouts: sending an approved claim's money to the person's bank.
 *
 * Nothing here runs until the keys exist. They are never typed into the portal:
 * they live in AWS Secrets Manager (like the Google sign-in keys) and reach the
 * app as environment variables:
 *
 *   RAZORPAYX_KEY_ID          rzp_live_... (or rzp_test_... for test mode)
 *   RAZORPAYX_KEY_SECRET      the matching secret
 *   RAZORPAYX_ACCOUNT_NUMBER  the RazorpayX business account the money leaves from
 *   RAZORPAYX_WEBHOOK_SECRET  the secret set on the webhook in RazorpayX
 *                             (webhook URL: <portal>/api/razorpay/webhook)
 *   RAZORPAYX_MODE            optional: IMPS (default), NEFT or RTGS
 *   RAZORPAYX_PURPOSE         optional: the payout purpose, default "payout"
 *
 * Once they're set, the Payments tab says "Connected" and approved claims get
 * a "Send to Razorpay" button. Until then approved claims wait as "Ready to
 * pay" and can be marked paid by hand.
 *
 * API reference: https://razorpay.com/docs/api/x/payout-composite/create/bank-account/
 */

const API = "https://api.razorpay.com/v1";

export type RazorpaySetup = {
  connected: boolean;
  /** Test keys (rzp_test_): payouts are simulated by Razorpay, no money moves. */
  testMode: boolean;
  /** Which settings are still missing, by env var name. */
  missing: string[];
  /** Status updates arrive by themselves only when the webhook secret is set. */
  webhook: boolean;
};

export function razorpaySetup(): RazorpaySetup {
  const need = ["RAZORPAYX_KEY_ID", "RAZORPAYX_KEY_SECRET", "RAZORPAYX_ACCOUNT_NUMBER"];
  const missing = need.filter((k) => !process.env[k]?.trim());
  return {
    connected: missing.length === 0,
    testMode: (process.env.RAZORPAYX_KEY_ID || "").startsWith("rzp_test_"),
    missing,
    webhook: !!process.env.RAZORPAYX_WEBHOOK_SECRET?.trim(),
  };
}

/** Our payout states. Razorpay's are mapped onto these by fromRazorpay. */
export type PayoutStatus = "READY" | "QUEUED" | "PROCESSING" | "PAID" | "FAILED" | "REVERSED";

export const PAYOUT_LABEL: Record<PayoutStatus, string> = {
  READY: "Ready to pay",
  QUEUED: "Sent to Razorpay",
  PROCESSING: "Processing",
  PAID: "Paid",
  FAILED: "Payment failed",
  REVERSED: "Payment reversed",
};

/**
 * Razorpay payout status → ours. "pending" means it's waiting for someone to
 * approve it inside RazorpayX (if approvals are switched on there), which is
 * still "sent" from the portal's side.
 */
export function fromRazorpay(status: string): PayoutStatus {
  switch (status) {
    case "processed": return "PAID";
    case "processing": return "PROCESSING";
    case "reversed": return "REVERSED";
    case "rejected":
    case "cancelled":
    case "failed": return "FAILED";
    default: return "QUEUED"; // queued, pending, scheduled
  }
}

/** Rupees to paise, as Razorpay counts. */
export const toPaise = (rupees: number) => Math.round(rupees * 100);

/** Razorpay allows letters, digits and spaces, up to 30 characters, in a narration. */
export function narration(text: string): string {
  return text.replace(/[^A-Za-z0-9 ]/g, " ").replace(/\s+/g, " ").trim().slice(0, 30);
}

export type PayoutRequest = {
  /** The claim id: Razorpay's reference and the idempotency key, so a retry never pays twice. */
  claimId: string;
  amountRupees: number;
  person: { id: string; name: string; email: string };
  bank: { holderName: string; ifsc: string; accountNumber: string };
  note: string;
};

export type PayoutResult =
  | { ok: true; payoutId: string; status: PayoutStatus; utr: string | null }
  | { ok: false; message: string };

/**
 * Create one payout to a bank account (contact, fund account and payout in a
 * single call). Safe to call again for the same claim: the idempotency key is
 * the claim id, so Razorpay returns the first payout instead of a second one.
 */
export async function createPayout(req: PayoutRequest): Promise<PayoutResult> {
  const setup = razorpaySetup();
  if (!setup.connected) return { ok: false, message: "Razorpay isn't connected yet." };
  if (!(req.amountRupees > 0)) return { ok: false, message: "There's nothing to pay on this claim." };

  const body = {
    account_number: process.env.RAZORPAYX_ACCOUNT_NUMBER,
    amount: toPaise(req.amountRupees),
    currency: "INR",
    mode: (process.env.RAZORPAYX_MODE || "IMPS").toUpperCase(),
    purpose: process.env.RAZORPAYX_PURPOSE || "payout",
    queue_if_low_balance: true,
    reference_id: req.claimId.slice(0, 40),
    narration: narration(req.note) || "Aydus payout",
    notes: { claim_id: req.claimId, person: req.person.email },
    fund_account: {
      account_type: "bank_account",
      bank_account: { name: req.bank.holderName.slice(0, 120), ifsc: req.bank.ifsc, account_number: req.bank.accountNumber },
      contact: { name: req.person.name.slice(0, 50), email: req.person.email, type: "employee", reference_id: req.person.id.slice(0, 40) },
    },
  };

  const auth = Buffer.from(`${process.env.RAZORPAYX_KEY_ID}:${process.env.RAZORPAYX_KEY_SECRET}`).toString("base64");
  try {
    const res = await fetch(`${API}/payouts`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/json",
        "X-Payout-Idempotency": req.claimId,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
      cache: "no-store",
    });
    const data = (await res.json().catch(() => ({}))) as { id?: string; status?: string; utr?: string | null; error?: { description?: string } };
    if (!res.ok || !data.id) {
      return { ok: false, message: data.error?.description || `Razorpay refused the payout (HTTP ${res.status}).` };
    }
    return { ok: true, payoutId: data.id, status: fromRazorpay(data.status || "queued"), utr: data.utr ?? null };
  } catch (err) {
    console.error("[razorpay] payout failed:", err);
    return { ok: false, message: "Couldn't reach Razorpay. Try again in a minute." };
  }
}

/**
 * Whether a webhook really came from Razorpay: its X-Razorpay-Signature is an
 * HMAC-SHA256 of the raw body, keyed with the webhook secret.
 */
export function verifyWebhook(rawBody: string, signature: string | null, secret = process.env.RAZORPAYX_WEBHOOK_SECRET || ""): boolean {
  if (!secret || !signature) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

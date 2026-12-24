/**
 * The reimbursement policy, in one place.
 *
 * Two independent limits apply to every claim: the share of the bill the company
 * pays, and the budget for the period. The claimable amount is whichever is
 * smaller - spending more than the budget doesn't raise it, and a category with
 * a 90% rate never pays more than 90% even when there's budget to spare.
 */
export type CategoryKey = "WELLNESS" | "READING" | "OTHER";
export type BudgetPeriod = "MONTH" | "CYCLE" | "NONE";

export const CATEGORIES: {
  key: CategoryKey;
  label: string;
  /** Share of the bill the company pays, 0–1. */
  rate: number;
  /** Rupees per period, or null when the category has no ceiling. */
  budget: number | null;
  period: BudgetPeriod;
  /** How the limit reads on screen. */
  limitLabel: string;
}[] = [
  // Policy confirmed 2026-12-23: three categories, both capped ones monthly.
  // (AI tooling was dropped; "CYCLE" stays supported in budgetWindow below.)
  { key: "WELLNESS", label: "Health and wellness",       rate: 0.9, budget: 5000, period: "MONTH", limitLabel: "90% of the bill, up to ₹5,000 a month" },
  { key: "READING",  label: "Reading and self-learning", rate: 0.9, budget: 2000, period: "MONTH", limitLabel: "90% of the bill, up to ₹2,000 a month" },
  { key: "OTHER",    label: "Others",                    rate: 1,   budget: null, period: "NONE",  limitLabel: "100% of the bill, no limit" },
];

/** A claim is either a policy reimbursement or a separate payment request. */
export type ClaimKind = "REIMBURSEMENT" | "PAYMENT";
export const CLAIM_KINDS: ClaimKind[] = ["REIMBURSEMENT", "PAYMENT"];
/** Payments carry no category: this is what their one line is filed under. */
export const PAYMENT_CATEGORY = "PAYMENT";

/** A category's label, including ones no longer offered (older claims keep theirs). */
export function categoryLabel(key: string): string {
  if (key === PAYMENT_CATEGORY) return "Payment";
  if (key === "AI_TOOLING") return "AI tooling";
  return category(key)?.label ?? key;
}

/**
 * What the claimant is told while filling in the form: how much of this bill
 * the company pays, and whether the budget cut it down. `warning` is set when
 * they're asking for more than is left, so they can lower the amount.
 */
export function claimPreview(
  categoryKey: string,
  spend: number,
  alreadyClaimed: number
): { claimable: number; remainingBudget: number | null; cappedByBudget: boolean; warning: string | null } {
  const cat = category(categoryKey);
  const r = claimableFor(categoryKey, spend, alreadyClaimed);
  let warning: string | null = null;
  if (cat && cat.budget !== null && spend > 0 && r.cappedByBudget) {
    const left = r.remainingBudget ?? 0;
    // The bill that uses up exactly what's left, at this category's rate.
    const maxBill = money(left / cat.rate);
    warning = left <= 0
      ? `You've used this month's ${inr(cat.budget)} ${cat.label.toLowerCase()} budget, so this claim would pay ₹0. Try again next month, or file it under Others if it fits there.`
      : `This is over your limit. You have ${inr(left)} left this month, so only ${inr(r.claimable)} will be paid. Bills up to ${inr(maxBill)} are covered in full at ${Math.round(cat.rate * 100)}%.`;
  }
  return { ...r, warning };
}

export const CATEGORY_KEYS = CATEGORIES.map((c) => c.key);

export function category(key: string) {
  return CATEGORIES.find((c) => c.key === key) ?? null;
}

/** Money to two decimals - rupees and paise, without float noise. */
export const money = (n: number): number => Math.round(n * 100) / 100;

/** "₹4,500.00" */
export function inr(n: number): string {
  return `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * What one line can actually be claimed for.
 *
 * `alreadyClaimed` is what this person has already committed in the same period
 * and category - approved plus still-pending, so two claims in a month can't
 * each take the whole budget.
 */
export function claimableFor(
  categoryKey: string,
  spend: number,
  alreadyClaimed: number
): { claimable: number; cappedByBudget: boolean; remainingBudget: number | null } {
  const cat = category(categoryKey);
  if (!cat || !(spend > 0)) return { claimable: 0, cappedByBudget: false, remainingBudget: null };

  const byRate = money(spend * cat.rate);
  if (cat.budget === null) {
    return { claimable: byRate, cappedByBudget: false, remainingBudget: null };
  }

  const remaining = money(Math.max(0, cat.budget - alreadyClaimed));
  const claimable = money(Math.min(byRate, remaining));
  return { claimable, cappedByBudget: claimable < byRate, remainingBudget: remaining };
}

/**
 * The window a claim counts against: the calendar month for monthly categories,
 * the person's own joining-date year for annual ones.
 *
 * Returned as UTC midnight bounds so it compares cleanly against stored dates.
 */
export function budgetWindow(
  categoryKey: string,
  on: Date,
  joinDate: Date | null
): { start: Date; end: Date } | null {
  const cat = category(categoryKey);
  if (!cat || cat.period === "NONE") return null;

  if (cat.period === "MONTH") {
    const start = new Date(Date.UTC(on.getUTCFullYear(), on.getUTCMonth(), 1));
    // Day 0 of next month is the last day of this one.
    const end = new Date(Date.UTC(on.getUTCFullYear(), on.getUTCMonth() + 1, 0));
    return { start, end };
  }

  // CYCLE - a year from the joining anniversary. Without a join date there's no
  // anniversary to count from, so it falls back to the calendar year rather than
  // silently granting an unlimited budget.
  if (!joinDate) {
    return {
      start: new Date(Date.UTC(on.getUTCFullYear(), 0, 1)),
      end: new Date(Date.UTC(on.getUTCFullYear(), 11, 31)),
    };
  }

  const jm = joinDate.getUTCMonth();
  const jd = joinDate.getUTCDate();
  let start = new Date(Date.UTC(on.getUTCFullYear(), jm, jd));
  if (start > on) start = new Date(Date.UTC(on.getUTCFullYear() - 1, jm, jd));
  const end = new Date(Date.UTC(start.getUTCFullYear() + 1, jm, jd));
  end.setUTCDate(end.getUTCDate() - 1); // inclusive last day
  return { start, end };
}

/**
 * Reimbursements are hidden from everyone until RazorpayX is connected
 * (asked 2026-12-24: employees were confused by a page that can't pay out yet).
 * Flip to true to bring back the menu link and the page.
 */
export const REIMBURSEMENTS_ENABLED = false;

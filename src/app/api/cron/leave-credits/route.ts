import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { runMonthlyLeaveCredits } from "@/lib/leave-engine";

/**
 * Runs the monthly leave-accrual job (EL/SL quarterly credits, ML reset,
 * months-worked +1) for every active full-time employee. Meant to be called
 * once, on the 1st of the month IST, by an external scheduler — same
 * pattern and auth as /api/cron/weekly-goals, duplicated rather than shared
 * so this module stays self-contained.
 *
 * Safe to call more than once on the same day: every effect (SL +3, EL
 * credit, ML reset to 1, months-worked +1) is idempotent in the sense that
 * running it twice on the SAME day double-credits, so the caller (the
 * scheduler) is what's trusted to run it once a day, not this route.
 */
export const dynamic = "force-dynamic";

function authorised(req: Request): boolean {
  const secret = process.env.CRON_SECRET || process.env.RELAY_API_TOKEN || "";
  if (!secret) return false;
  const header = req.headers.get("authorization") || "";
  const given = Buffer.from(header.startsWith("Bearer ") ? header.slice(7) : "");
  const want = Buffer.from(secret);
  return given.length === want.length && timingSafeEqual(given, want);
}

async function handle(req: Request) {
  if (!authorised(req)) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  const results = await runMonthlyLeaveCredits();
  return NextResponse.json({ ok: true, count: results.length, results });
}

export const GET = handle;
export const POST = handle;

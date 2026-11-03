import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { runMonthlyLeaveCredits } from "@/lib/leave-engine";

/**
 * Catches every active full-time employee's leave account up to the current
 * month (EL/SL quarterly credits, ML reset, months-worked). Call it on the
 * 1st of the month IST, same pattern and auth as /api/cron/weekly-goals,
 * duplicated rather than shared so this module stays self-contained.
 *
 * Safe to call any number of times: each account records the month it was
 * last credited for, so a repeat is a no-op and a missed month is made up
 * on the next call. Accounts also catch themselves up when opened, so the
 * balances are right even if this is never scheduled.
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
  const processed = await runMonthlyLeaveCredits();
  return NextResponse.json({ ok: true, processed });
}

export const GET = handle;
export const POST = handle;

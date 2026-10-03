import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { sendDueWeeklyGoalDigests } from "@/lib/weekly-goal-digest";

/**
 * Sends the weekly-goal emails/notifications that are due. Called once a minute
 * by the Slack relay (always on, unlike this serverless app), authenticated with
 * the token the portal and relay already share.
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
  const result = await sendDueWeeklyGoalDigests();
  return NextResponse.json({ ok: true, ...result });
}

export const GET = handle;
export const POST = handle;

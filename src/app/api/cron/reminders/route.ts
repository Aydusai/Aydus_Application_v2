import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { runReminders, SCHEDULE, type ReminderKind } from "@/lib/daily-reminders";

/**
 * Daily status and approval reminders. Called once a minute by the Slack
 * relay, same auth as /api/cron/weekly-goals; it does nothing outside the
 * scheduled times and never sends the same reminder twice in a day.
 *
 * ?dry=1&kind=status (or approvals-am, approvals-pm) lists who would be
 * reminded right now, without sending anything.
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
  const q = new URL(req.url).searchParams;
  let preview: ReminderKind | undefined;
  if (q.has("dry")) {
    preview = SCHEDULE.find((s) => s.kind === q.get("kind"))?.kind;
    if (!preview) return NextResponse.json({ error: "add kind=status, approvals-am or approvals-pm" }, { status: 400 });
  }
  return NextResponse.json({ ok: true, ...(await runReminders({ preview })) });
}

export const GET = handle;
export const POST = handle;

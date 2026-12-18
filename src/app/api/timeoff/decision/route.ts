import { NextRequest } from "next/server";
import { decideLeaveRequest } from "@/lib/core";

/**
 * Approve/Deny from the approver's email. Public (no login) but secured by the
 * request's unguessable token. Renders a branded page.
 *
 * Opening the link (GET) only asks to confirm; the decision happens on the
 * POST the confirm button sends. Mail security scanners (Outlook Safe Links
 * and the like) open every link in an email by themselves, so a GET that
 * decided would let a scanner approve or deny leave before anyone read it.
 */
type Action = "approve" | "deny";

function readParams(p: URLSearchParams | FormData) {
  const id = p.get("id");
  const token = p.get("token");
  const action = p.get("action");
  if (typeof id !== "string" || typeof token !== "string" || (action !== "approve" && action !== "deny")) return null;
  return { id, token, action: action as Action };
}

export async function GET(req: NextRequest) {
  const params = readParams(req.nextUrl.searchParams);
  if (!params) return html(page("Invalid link", "This link is missing or malformed.", false));
  const verb = params.action === "approve" ? "Approve" : "Deny";
  const form =
    `<form method='post' action='/api/timeoff/decision' style='margin-top:26px'>` +
    `<input type='hidden' name='id' value='${esc(params.id)}'>` +
    `<input type='hidden' name='token' value='${esc(params.token)}'>` +
    `<input type='hidden' name='action' value='${params.action}'>` +
    `<button type='submit'>${verb} leave</button></form>`;
  return html(page(`${verb} this leave?`, "Confirm to record your decision. The employee will be emailed.", params.action === "approve", form));
}

export async function POST(req: NextRequest) {
  const params = readParams(await req.formData().catch(() => new FormData()));
  if (!params) return html(page("Invalid link", "This link is missing or malformed.", false));

  const res = await decideLeaveRequest({ requestId: params.id, token: params.token, action: params.action, via: "Email link" });

  if (!res.ok) {
    return html(page("Couldn’t process", res.message, false));
  }

  const positive = res.status === "APPROVED";
  const title = res.alreadyDecided
    ? `Already ${res.status.toLowerCase()}`
    : `Leave ${positive ? "Approved" : "Denied"}`;
  const body = res.alreadyDecided ? res.message : `${res.message} The employee has been notified.`;
  return html(page(title, body, positive));
}

function html(markup: string) {
  return new Response(markup, { headers: { "content-type": "text/html; charset=utf-8" } });
}

function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/'/g, "&#39;").replace(/"/g, "&quot;");
}

function page(title: string, message: string, positive: boolean, extra = "") {
  const accent = positive ? "#7F56D9" : "#8a8578";
  return (
    "<!doctype html><html><head><meta charset='utf-8'>" +
    "<meta name='viewport' content='width=device-width, initial-scale=1'>" +
    `<title>${esc(title)}</title>` +
    "<link href='https://fonts.googleapis.com/css2?family=Newsreader:opsz,wght@6..72,400;6..72,500&family=Inter:wght@500;600&display=swap' rel='stylesheet'>" +
    "<style>" +
    "body{margin:0;font-family:'Inter',-apple-system,Helvetica,Arial,sans-serif;background:#FAFAFA;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px;}" +
    ".card{background:#FFFFFF;max-width:460px;width:100%;padding:48px 44px;border-radius:18px;border:1px solid #e2ddd1;}" +
    ".eyebrow{font-size:11px;letter-spacing:2.6px;text-transform:uppercase;color:#8a8578;font-weight:600;}" +
    ".rule{height:1px;background:#e2ddd1;margin:18px 0 26px;}" +
    `h1{font-family:'Newsreader',Georgia,serif;font-weight:500;font-size:34px;line-height:1.08;margin:0 0 14px;color:${accent};}` +
    "p{color:#737373;font-family:'Newsreader',Georgia,serif;font-size:18px;line-height:1.55;margin:0;}" +
    `button{font-family:'Inter',Helvetica,Arial,sans-serif;font-size:14px;font-weight:600;padding:13px 32px;border-radius:999px;cursor:pointer;border:1.5px solid #171717;background:${positive ? "#171717" : "#FFFFFF"};color:${positive ? "#FFFFFF" : "#171717"};}` +
    "</style></head><body>" +
    `<div class='card'><div class='eyebrow'>aydus &nbsp;·&nbsp; Time Off</div><div class='rule'></div><h1>${esc(title)}</h1><p>${esc(message)}</p>${extra}</div>` +
    "</body></html>"
  );
}

import { NextRequest } from "next/server";
import { decideLeaveRequest } from "@/lib/core";

/**
 * One-click Approve/Deny from the approver's email. Public (no login) but
 * secured by the request's unguessable token. Renders a branded page.
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const id = sp.get("id");
  const token = sp.get("token");
  const action = sp.get("action");

  if (!id || !token || (action !== "approve" && action !== "deny")) {
    return html(page("Invalid link", "This link is missing or malformed.", false));
  }

  const res = await decideLeaveRequest({ requestId: id, token, action, via: "Email link" });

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
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function page(title: string, message: string, positive: boolean) {
  const accent = positive ? "#4b3fd6" : "#8a8578";
  return (
    "<!doctype html><html><head><meta charset='utf-8'>" +
    "<meta name='viewport' content='width=device-width, initial-scale=1'>" +
    `<title>${esc(title)}</title>` +
    "<link href='https://fonts.googleapis.com/css2?family=Newsreader:opsz,wght@6..72,400;6..72,500&family=Inter:wght@500;600&display=swap' rel='stylesheet'>" +
    "<style>" +
    "body{margin:0;font-family:'Inter',-apple-system,Helvetica,Arial,sans-serif;background:#f4f1ea;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px;}" +
    ".card{background:#faf8f3;max-width:460px;width:100%;padding:48px 44px;border-radius:18px;border:1px solid #e2ddd1;}" +
    ".eyebrow{font-size:11px;letter-spacing:2.6px;text-transform:uppercase;color:#8a8578;font-weight:600;}" +
    ".rule{height:1px;background:#e2ddd1;margin:18px 0 26px;}" +
    `h1{font-family:'Newsreader',Georgia,serif;font-weight:500;font-size:34px;line-height:1.08;margin:0 0 14px;color:${accent};}` +
    "p{color:#6b675d;font-family:'Newsreader',Georgia,serif;font-size:18px;line-height:1.55;margin:0;}" +
    "</style></head><body>" +
    `<div class='card'><div class='eyebrow'>aydus &nbsp;·&nbsp; Time Off</div><div class='rule'></div><h1>${esc(title)}</h1><p>${esc(message)}</p></div>` +
    "</body></html>"
  );
}

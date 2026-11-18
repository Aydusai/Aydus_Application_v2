import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { decideLeaveWfh, checkLeaveDecisionToken, LEAVE_TYPE_LABEL } from "@/lib/leave-wfh-decide";
import type { LeaveType } from "@/lib/leave-engine";

/**
 * Approve / Deny a Leave or WFH request from the manager's email. No login
 * needed: the link carries a signature for that one manager and request.
 *
 * One click in the email decides: the page the link opens submits the
 * decision by itself, straight away. It's done by a small script on that page
 * rather than by the link alone because mail security scanners open every
 * link in an email by themselves, and a link that decided on opening would
 * let a scanner approve or deny leave before anyone read it. Scanners don't
 * run the script; a person's browser does. Without scripts, the page shows
 * the button to press instead.
 */
type Action = "approve" | "deny";

function readParams(p: URLSearchParams | FormData) {
  const id = p.get("id"), m = p.get("m"), t = p.get("t"), action = p.get("action");
  if (typeof id !== "string" || typeof m !== "string" || typeof t !== "string" || (action !== "approve" && action !== "deny")) return null;
  return { id, m, t, action: action as Action };
}

const day = (d: Date) => d.toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });

export async function GET(req: NextRequest) {
  const p = readParams(req.nextUrl.searchParams);
  if (!p || !checkLeaveDecisionToken(p.id, p.m, p.t)) return html(page("Link not valid", "This link is broken or isn't meant for you. Open Attendance in the portal instead."));
  const r = await prisma.leaveWfhRequest.findUnique({ where: { id: p.id }, include: { user: { select: { name: true, email: true } } } });
  if (!r) return html(page("Request not found", "It may have been removed."));
  const who = r.user.name?.trim() || r.user.email;
  const type = LEAVE_TYPE_LABEL[r.type as LeaveType] ?? "Leave";
  const dates = r.startDate.getTime() === r.endDate.getTime() ? day(r.startDate) : `${day(r.startDate)} – ${day(r.endDate)}`;
  const facts = `<dl>${row("Employee", who)}${row("Type", type)}${row("Dates", dates)}${r.reason ? row("Reason", r.reason) : ""}</dl>`;
  if (r.status !== "PENDING") return html(page(`Already ${r.status.toLowerCase()}`, "Nothing more to do here.", facts));
  const verb = p.action === "approve" ? "Approve" : "Deny";
  const form =
    `<form id="decide" method="post" action="/api/leave/decision">` +
    `<input type="hidden" name="id" value="${esc(p.id)}"><input type="hidden" name="m" value="${esc(p.m)}">` +
    `<input type="hidden" name="t" value="${esc(p.t)}"><input type="hidden" name="action" value="${p.action}">` +
    `<noscript><button type="submit" class="${p.action === "approve" ? "primary" : "ghost"}">${verb}</button></noscript></form>` +
    `<script>document.getElementById("decide").submit();</script>`;
  return html(page(p.action === "approve" ? "Approving…" : "Denying…", `One moment. ${who} will be emailed your decision.`, facts + form));
}

export async function POST(req: NextRequest) {
  const p = readParams(await req.formData().catch(() => new FormData()));
  if (!p || !checkLeaveDecisionToken(p.id, p.m, p.t)) return html(page("Link not valid", "This link is broken or isn't meant for you. Open Attendance in the portal instead."));
  const manager = await prisma.user.findUnique({ where: { id: p.m }, select: { id: true, email: true, role: { select: { name: true } }, status: true } });
  if (!manager || manager.status !== "ACTIVE") return html(page("Couldn't do that", "Your account isn't active."));
  const res = await decideLeaveWfh({
    requestId: p.id, action: p.action, via: "Email link",
    actor: { id: manager.id, email: manager.email, role: manager.role?.name ?? "" },
  });
  if (!res.ok) return html(page("Couldn't do that", res.message));
  return html(page(res.status === "APPROVED" ? "Approved" : "Denied", `${res.who}'s ${res.type} request was ${res.status.toLowerCase()}. They've been emailed.`));
}

function html(markup: string) {
  return new Response(markup, { headers: { "content-type": "text/html; charset=utf-8" } });
}
function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/'/g, "&#39;").replace(/"/g, "&quot;");
}
function row(k: string, v: string) {
  return `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`;
}
function page(title: string, message: string, extra = "") {
  return (
    "<!doctype html><html lang='en'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width, initial-scale=1'>" +
    `<title>${esc(title)}</title>` +
    "<link href='https://fonts.googleapis.com/css2?family=Figtree:wght@400;500;600&display=swap' rel='stylesheet'>" +
    "<style>" +
    "body{margin:0;font-family:Figtree,system-ui,sans-serif;background:#F6F5F3;color:#1C1B1A;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:16px;box-sizing:border-box}" +
    ".card{background:#FCFCFB;max-width:440px;width:100%;padding:28px 26px;border-radius:16px;box-shadow:0 0 0 1px #ECEAE6;box-sizing:border-box}" +
    ".brand{font-size:20px;font-weight:600;letter-spacing:-.02em;margin-bottom:18px}" +
    "h1{font-size:22px;font-weight:600;margin:0 0 6px}p{margin:0;color:#6B6862;font-size:14.5px;line-height:1.5}" +
    "dl{margin:18px 0 0;padding:12px 14px;border-radius:12px;background:#F3F2EF}dl div{display:flex;gap:12px;padding:4px 0;font-size:14px}dt{width:84px;color:#8A867F;flex:none}dd{margin:0}" +
    "form{margin-top:20px}button{font:inherit;font-size:14px;font-weight:500;height:40px;padding:0 20px;border-radius:10px;cursor:pointer}" +
    ".primary{background:#1C1B1A;color:#fff;border:0}.ghost{background:#fff;color:#1C1B1A;border:1px solid #E6E3DE}" +
    "</style></head><body>" +
    `<div class='card'><div class='brand'>aydus</div><h1>${esc(title)}</h1><p>${esc(message)}</p>${extra}</div>` +
    "</body></html>"
  );
}

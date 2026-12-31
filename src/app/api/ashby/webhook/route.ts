import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notify, audit } from "@/lib/core";
import { verifyAshbySignature, parseAshbyEvent, ashbyIntent, completeFromApi } from "@/lib/ashby";

// Ashby calls this when an offer changes or a candidate is hired. Set it up in
// Ashby (Admin › Integrations › Webhooks) for offerUpdate, candidateHire and
// offerDelete, with the same secret as ASHBY_WEBHOOK_SECRET. Unsigned or wrongly
// signed calls are refused (401, which Ashby doesn't retry). Ashby can send the
// same event more than once; the card is keyed on the application, so a repeat
// changes nothing.

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const label = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

async function admins(): Promise<string[]> {
  const rows = await prisma.user.findMany({
    where: { deletedAt: null, status: "ACTIVE", OR: [{ role: { name: "SUPER_ADMIN" } }, { userPermissions: { some: { permission: { key: "admin.access" } } } }] },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifyAshbySignature(raw, req.headers.get("ashby-signature"), process.env.ASHBY_WEBHOOK_SECRET)) {
    return new NextResponse("Bad signature.", { status: 401 });
  }
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return new NextResponse("Bad body.", { status: 400 }); }

  const { action, fields } = parseAshbyEvent(body);
  if (action === "ping") return NextResponse.json({ ok: true });
  const intent = ashbyIntent(action, fields);
  if (intent === "ignore") return NextResponse.json({ ok: true, ignored: true });

  const applicationId = fields.applicationId!;
  const now = new Date();
  const existing = await prisma.ashbyHire.findUnique({ where: { applicationId } });

  if (intent === "cancel") {
    if (!existing || existing.status === "CANCELLED") return NextResponse.json({ ok: true, ignored: true });
    await prisma.ashbyHire.update({ where: { id: existing.id }, data: { status: "CANCELLED", note: "Offer declined or withdrawn in Ashby", lastEvent: action, lastEventAt: now } });
    await audit({ actorId: null, actorEmail: "ashby", action: "ashby.offer_cancelled", target: existing.name, meta: { applicationId, event: action } });
    await notify(await admins(), `${existing.name}'s offer was declined or withdrawn in Ashby.${existing.status !== "OFFER_ACCEPTED" ? " Their joining link was already sent: revoke it if needed." : ""}`, { href: "/admin/joining" });
    return NextResponse.json({ ok: true });
  }

  if (intent === "update") {
    // Only an offer we already have: keep its start date in step with Ashby.
    if (!existing || !fields.startDate || day(fields.startDate) === day(existing.startDate)) return NextResponse.json({ ok: true, ignored: true });
    await prisma.ashbyHire.update({ where: { id: existing.id }, data: { startDate: fields.startDate, note: `Start date moved to ${label(fields.startDate)} in Ashby`, lastEvent: action, lastEventAt: now } });
    await notify(await admins(), `${existing.name}'s start date moved to ${label(fields.startDate)} in Ashby.`, { href: "/admin/joining" });
    return NextResponse.json({ ok: true });
  }

  // Accepted (or Hired): make the card, or bring an existing one up to date.
  const f = await completeFromApi(fields);
  const data = {
    candidateId: f.candidateId ?? existing?.candidateId ?? null,
    offerId: f.offerId ?? existing?.offerId ?? null,
    name: f.name ?? existing?.name ?? "Name not sent by Ashby",
    email: f.email ?? existing?.email ?? null,
    phone: f.phone ?? existing?.phone ?? null,
    jobTitle: f.jobTitle ?? existing?.jobTitle ?? null,
    department: f.department ?? existing?.department ?? null,
    startDate: f.startDate ?? existing?.startDate ?? null,
    lastEvent: action,
    lastEventAt: now,
  };
  if (!existing) {
    const made = await prisma.ashbyHire.create({ data: { applicationId, ...data } });
    await audit({ actorId: null, actorEmail: "ashby", action: "ashby.offer_accepted", target: made.name, meta: { applicationId, event: action, startDate: day(made.startDate) } });
    await notify(await admins(), `${made.name} accepted the offer${made.jobTitle ? ` for ${made.jobTitle}` : ""}${made.startDate ? `, starting ${label(made.startDate)}` : ""}. Send their joining link from Joining.`, { href: "/admin/joining" });
    return NextResponse.json({ ok: true });
  }
  const moved = !!f.startDate && day(f.startDate) !== day(existing.startDate) && !!existing.startDate;
  await prisma.ashbyHire.update({
    where: { id: existing.id },
    data: {
      ...data,
      // A withdrawn offer that's accepted again comes back.
      ...(existing.status === "CANCELLED" ? { status: existing.inviteId ? "LINK_SENT" : "OFFER_ACCEPTED", note: "Offer accepted again in Ashby" } : {}),
      ...(moved ? { note: `Start date moved to ${label(f.startDate!)} in Ashby` } : {}),
    },
  });
  if (moved) await notify(await admins(), `${existing.name}'s start date moved to ${label(f.startDate!)} in Ashby.`, { href: "/admin/joining" });
  return NextResponse.json({ ok: true });
}

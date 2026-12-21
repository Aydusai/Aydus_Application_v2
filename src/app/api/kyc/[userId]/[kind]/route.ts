import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentUser, can, isAdminAccess, audit } from "@/lib/core";
import { getKycFile } from "@/lib/storage";

// Streams one KYC document (Aadhaar, PAN or photo) to an admin, from the
// private bucket, so it opens inside the portal. Checked and logged on every
// open; nothing is cached by the browser or shared through a link.

const KINDS = { aadhaar: "aadhaarFileKey", pan: "panFileKey", photo: "photoFileKey" } as const;
// Only these ever open in the browser; anything else is downloaded, never rendered.
const INLINE = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

export async function GET(req: Request, { params }: { params: Promise<{ userId: string; kind: string }> }) {
  const user = await currentUser();
  if (!user || (user.status && user.status !== "ACTIVE")) return new NextResponse("Sign in first.", { status: 401 });
  if (!can(user, "users.manage") || !isAdminAccess(user)) return new NextResponse("Admins only.", { status: 403 });

  const { userId, kind } = await params;
  if (!(kind in KINDS)) return new NextResponse("Not found.", { status: 404 });
  const kyc = await prisma.employeeKyc.findUnique({ where: { userId }, include: { user: { select: { email: true } } } });
  if (!kyc) return new NextResponse("Not found.", { status: 404 });

  // Filled in by an admin without this document: nothing to show.
  const key = kyc[KINDS[kind as keyof typeof KINDS]];
  if (!key) return new NextResponse("Not found.", { status: 404 });
  const file = await getKycFile(key);
  if (!file) return new NextResponse("This document can't be loaded right now.", { status: 502 });

  // The photo thumbnail on the page isn't a deliberate "open", so it isn't logged.
  if (!new URL(req.url).searchParams.has("thumb")) {
    await audit({ actorId: user.id, actorEmail: user.email, action: "user.kyc_doc_view", target: `${kyc.user.email} · ${kind}` }).catch(() => {});
  }
  const inline = INLINE.includes(file.contentType);
  return new NextResponse(Buffer.from(file.bytes), {
    headers: {
      "Content-Type": inline ? file.contentType : "application/octet-stream",
      "Content-Disposition": inline ? "inline" : "attachment",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

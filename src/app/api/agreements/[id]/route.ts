import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentUser, can, isAdminAccess, audit } from "@/lib/core";
import { getKycFile } from "@/lib/storage";

// Opens one signed joining agreement, for admins who manage employees.
// Streamed from the private bucket; every open is logged.

const INLINE = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user || (user.status && user.status !== "ACTIVE")) return new NextResponse("Sign in first.", { status: 401 });
  if (!can(user, "users.manage") || !isAdminAccess(user)) return new NextResponse("Admins only.", { status: 403 });
  const { id } = await params;
  const row = await prisma.signedAgreement.findUnique({ where: { id }, select: { fileKey: true, fileName: true, user: { select: { email: true } } } });
  if (!row) return new NextResponse("Not found.", { status: 404 });
  const file = await getKycFile(row.fileKey);
  if (!file) return new NextResponse("This agreement can't be loaded right now.", { status: 502 });
  await audit({ actorId: user.id, actorEmail: user.email, action: "agreement.view", target: row.user.email }).catch(() => {});
  const inline = INLINE.includes(file.contentType);
  return new NextResponse(Buffer.from(file.bytes), {
    headers: {
      "Content-Type": inline ? file.contentType : "application/octet-stream",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${row.fileName.replace(/[^\w.-]/g, "_")}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

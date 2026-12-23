import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/core";
import { isClaimsAdmin } from "@/lib/claims";
import { getKycFile } from "@/lib/storage";

// Streams one receipt or invoice from the private bucket, to the person who
// filed the claim or to an admin. Never a shareable link.

const INLINE = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

export async function GET(_req: Request, { params }: { params: Promise<{ fileId: string }> }) {
  const user = await currentUser();
  if (!user || (user.status && user.status !== "ACTIVE")) return new NextResponse("Sign in first.", { status: 401 });
  const { fileId } = await params;
  const file = await prisma.reimbursementFile.findUnique({
    where: { id: fileId },
    select: { key: true, item: { select: { claim: { select: { userId: true } } } } },
  });
  if (!file) return new NextResponse("Not found.", { status: 404 });
  if (file.item.claim.userId !== user.id && !isClaimsAdmin(user)) return new NextResponse("Not found.", { status: 404 });
  const obj = await getKycFile(file.key);
  if (!obj) return new NextResponse("This file can't be loaded right now.", { status: 502 });
  const inline = INLINE.includes(obj.contentType);
  return new NextResponse(Buffer.from(obj.bytes), {
    headers: {
      "Content-Type": inline ? obj.contentType : "application/octet-stream",
      "Content-Disposition": inline ? "inline" : "attachment",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

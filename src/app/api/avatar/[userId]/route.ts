import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/core";
import { avatarFileUrl } from "@/lib/storage";

// One person's profile photo, for anyone signed in to the portal. Uploaded
// photos sit in the private bucket: this checks the viewer, then redirects to
// a signed link that lasts an hour. The redirect itself is cached by the
// browser for a little less than that, so a page full of avatars costs one
// request per person, not one per render.
export async function GET(_req: Request, { params }: { params: Promise<{ userId: string }> }) {
  const viewer = await currentUser();
  if (!viewer || (viewer.status && viewer.status !== "ACTIVE")) return new NextResponse("Sign in first.", { status: 401 });

  const { userId } = await params;
  const person = await prisma.user.findUnique({ where: { id: userId }, select: { image: true } });
  const image = person?.image;
  if (!image) return new NextResponse("No photo.", { status: 404, headers: { "Cache-Control": "private, max-age=60" } });

  const target = /^https:\/\//i.test(image) ? image : await avatarFileUrl(image);
  if (!target) return new NextResponse("This photo can't be loaded right now.", { status: 404, headers: { "Cache-Control": "private, no-store" } });

  return new NextResponse(null, {
    status: 302,
    headers: { Location: target, "Cache-Control": "private, max-age=3000" },
  });
}

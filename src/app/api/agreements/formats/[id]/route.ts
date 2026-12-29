import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentUser, can, isAdminAccess } from "@/lib/core";
import { agreementBlocks, parseCustomFields, sampleValues, COMPANY_LEGAL_NAME } from "@/lib/agreements";
import { agreementPdf } from "@/lib/agreement-pdf";
import { formatName, pngBytes } from "@/lib/agreement-formats";

// Export PDF: one agreement format (its saved text, or ?v=<n> from History),
// filled with sample details and unsigned, for admins to review or share.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user || (user.status && user.status !== "ACTIVE")) return new NextResponse("Sign in first.", { status: 401 });
  if (!can(user, "users.manage") || !isAdminAccess(user)) return new NextResponse("Admins only.", { status: 403 });
  const { id } = await params;
  const t = await prisma.agreementTemplate.findUnique({ where: { id } });
  if (!t) return new NextResponse("Not found.", { status: 404 });
  const v = Number(new URL(req.url).searchParams.get("v"));
  const old = v && v !== t.version ? await prisma.agreementTemplateVersion.findFirst({ where: { templateId: id, version: v } }) : null;
  const src = old ?? t;
  const custom = parseCustomFields(src.customFields);
  const sig = await prisma.agreementSignature.findUnique({ where: { userId: user.id } });
  const pdf = await agreementPdf({
    title: src.title,
    blocks: agreementBlocks(src.title, src.body, sampleValues(custom)),
    employeeName: "Priya Sharma (sample)",
    company: {
      name: COMPANY_LEGAL_NAME,
      signatory: sig?.name || src.signatoryName,
      title: sig ? sig.title : src.signatoryTitle,
      mark: sig ? { png: pngBytes(sig.image), typedName: sig.name } : null,
    },
    reference: `${formatName(t)} v${old?.version ?? t.version} (sample)`,
  });
  const file = `${formatName(t)} v${old?.version ?? t.version}.pdf`.replace(/[^\w. -]/g, "_");
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${file}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

import { prisma } from "@/lib/prisma";

/** What a format is called in lists: its own name, else its document title. */
export const formatName = (t: { name: string; title: string }) => t.name.trim() || t.title;

/**
 * The agreement a joining link asks them to sign. Links carry the format the
 * sender picked ("" = none). Links sent before formats existed carry nothing
 * and use their employment type's agreement, as they did then. A format
 * deleted after the link went out still applies to that link.
 */
export async function templateForInvite(invite: { agreementTemplateId: string | null; employmentType: string }) {
  if (invite.agreementTemplateId === "") return null;
  if (invite.agreementTemplateId) return prisma.agreementTemplate.findUnique({ where: { id: invite.agreementTemplateId } });
  return prisma.agreementTemplate.findFirst({ where: { employmentType: invite.employmentType, archived: false }, orderBy: { createdAt: "asc" } });
}

/** Aydus's signature on one joining link, as it was when the link was sent. */
export type CompanySignature = { name: string; title: string; email: string; method: string; image: string | null; signedAt: string };

export function parseCompanySignature(raw: string | null | undefined): CompanySignature | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<CompanySignature>;
    if (!v || typeof v.name !== "string" || typeof v.signedAt !== "string") return null;
    return { name: v.name, title: v.title ?? "", email: v.email ?? "", method: v.method ?? "TYPED", image: typeof v.image === "string" ? v.image : null, signedAt: v.signedAt };
  } catch {
    return null;
  }
}

/** "29 Dec 2026, 16:05 IST": how signing times are written on agreements and certificates. */
export function istLabel(d: Date | string | null | undefined): string {
  if (!d) return "-";
  const date = typeof d === "string" ? new Date(d) : d;
  if (Number.isNaN(date.getTime())) return "-";
  const s = date.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
  return `${s} IST`;
}

/** "Edge on Windows" from a browser's user agent. */
export function deviceOf(ua: string | null | undefined): string {
  if (!ua) return "-";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /SamsungBrowser/.test(ua) ? "Samsung Internet"
    : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows"
    : /Mac OS X|Macintosh/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "an unknown system";
  return `${browser} on ${os}`;
}

/** The bytes of a PNG data URL, or null if it isn't one. */
export function pngBytes(dataUrl: string | null | undefined): Uint8Array | null {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl ?? "");
  if (!m) return null;
  const bytes = new Uint8Array(Buffer.from(m[1], "base64"));
  return bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 ? bytes : null;
}

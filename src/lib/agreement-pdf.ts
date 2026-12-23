import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { Block } from "@/lib/agreements";

/**
 * The signed copy of a joining agreement, as a PDF: the filled text, then both
 * signatures, then a line saying when, how and from where it was signed.
 *
 * Built with the standard PDF fonts, which only know Western characters, so
 * the rupee sign is written "Rs." and anything else they can't draw is dropped.
 */

const KEEP = new Set("“”‘’–—…•€".split(""));
export function pdfSafe(s: string): string {
  return s
    .replace(/₹\s?/g, "Rs. ")
    .replace(/[   ]/g, " ")
    .split("")
    .filter((c) => c === "\n" || (c >= " " && c <= "ÿ") || KEEP.has(c))
    .join("");
}

const A4 = { w: 595.28, h: 841.89 };
const MARGIN = 56;
const INK = rgb(0.06, 0.09, 0.16);
const SOFT = rgb(0.39, 0.45, 0.55);

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const raw of text.split("\n")) {
    const words = raw.split(/\s+/).filter(Boolean);
    let line = "";
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (font.widthOfTextAtSize(next, size) <= width) { line = next; continue; }
      if (line) out.push(line);
      // A single word wider than the line (a long email) is broken by characters.
      let word = w;
      while (font.widthOfTextAtSize(word, size) > width) {
        let n = word.length;
        while (n > 1 && font.widthOfTextAtSize(word.slice(0, n), size) > width) n--;
        out.push(word.slice(0, n));
        word = word.slice(n);
      }
      line = word;
    }
    out.push(line);
  }
  return out;
}

export type SignatureInput =
  | { method: "DRAWN"; png: Uint8Array; name: string }
  | { method: "TYPED"; name: string };

export async function agreementPdf(opts: {
  title: string;
  blocks: Block[];
  employee: SignatureInput;
  company: { name: string; signatory: string; title: string };
  signedAtLabel: string;
  ip: string | null;
  reference: string;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(pdfSafe(opts.title));
  doc.setCreator("Team Aydus");
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const script = await doc.embedFont(StandardFonts.TimesRomanItalic);
  const width = A4.w - MARGIN * 2;

  let page: PDFPage = doc.addPage([A4.w, A4.h]);
  let y = A4.h - MARGIN;
  const need = (h: number) => {
    if (y - h < MARGIN + 24) { page = doc.addPage([A4.w, A4.h]); y = A4.h - MARGIN; }
  };
  const write = (text: string, font: PDFFont, size: number, gapAfter: number, color = INK) => {
    const lh = size * 1.45;
    for (const line of wrap(pdfSafe(text), font, size, width)) {
      need(lh);
      page.drawText(line, { x: MARGIN, y: y - size, size, font, color });
      y -= lh;
    }
    y -= gapAfter;
  };

  for (const b of opts.blocks) {
    const text = b.segments.map((s) => ("text" in s ? s.text : s.value ?? `[${s.field}]`)).join("");
    if (b.kind === "h1") write(text, bold, 17, 10);
    else if (b.kind === "h2") { y -= 6; write(text, bold, 12, 4); }
    else write(text, regular, 10.5, 8);
  }

  // Signatures, side by side.
  need(130);
  y -= 24;
  const colW = (width - 32) / 2;
  const top = y;
  const sigLine = (x: number, label: string, name: string, sub: string) => {
    page.drawLine({ start: { x, y: top - 64 }, end: { x: x + colW, y: top - 64 }, thickness: 0.7, color: SOFT });
    page.drawText(pdfSafe(label), { x, y: top - 80, size: 8.5, font: regular, color: SOFT });
    page.drawText(pdfSafe(name).slice(0, 60), { x, y: top - 94, size: 10.5, font: bold, color: INK });
    if (sub) page.drawText(pdfSafe(sub).slice(0, 70), { x, y: top - 108, size: 9, font: regular, color: SOFT });
  };
  // Company: the signatory's name in script (no stored image of their signature).
  page.drawText(pdfSafe(opts.company.signatory || opts.company.name).slice(0, 40), { x: MARGIN, y: top - 54, size: 20, font: script, color: INK });
  sigLine(MARGIN, `For ${opts.company.name}`, opts.company.signatory || opts.company.name, opts.company.title);
  const ex = MARGIN + colW + 32;
  if (opts.employee.method === "DRAWN") {
    const img = await doc.embedPng(opts.employee.png);
    const scale = Math.min(colW / img.width, 50 / img.height, 1);
    page.drawImage(img, { x: ex, y: top - 60, width: img.width * scale, height: img.height * scale });
  } else {
    page.drawText(pdfSafe(opts.employee.name).slice(0, 40), { x: ex, y: top - 54, size: 20, font: script, color: INK });
  }
  sigLine(ex, "Signed by", opts.employee.name, opts.signedAtLabel);
  y = top - 130;

  // How it was signed, on the last page.
  need(40);
  write(
    `Signed electronically on ${opts.signedAtLabel} (India time)` +
      `${opts.employee.method === "DRAWN" ? " with a drawn signature" : " with a typed signature"}` +
      `${opts.ip ? ` from ${opts.ip}` : ""} on the Aydus joining link. Reference ${opts.reference}.`,
    regular, 8, 0, SOFT,
  );
  return doc.save();
}

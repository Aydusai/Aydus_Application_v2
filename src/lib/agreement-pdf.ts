import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type PDFImage } from "pdf-lib";
import type { Block } from "@/lib/agreements";

/**
 * A joining agreement as a PDF: the filled text with its formatting, both
 * signatures with the time each was made, and (once signed) a signing
 * certificate page saying who signed, when, how and from where, with a
 * SHA-256 fingerprint of the text.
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
const LINE = rgb(0.82, 0.85, 0.89);

type Fonts = { r: PDFFont; b: PDFFont; i: PDFFont; bi: PDFFont; script: PDFFont; mono: PDFFont };
type Tok = { t: string; font: PDFFont; size: number; u?: boolean; s?: boolean; space?: boolean; br?: boolean; w: number };

/** A signature: an image (drawn or uploaded), or a name written in script. */
export type SignatureMark = { png?: Uint8Array | null; typedName?: string };

export type SignatureInput =
  | { method: "DRAWN"; png: Uint8Array; name: string }
  | { method: "TYPED"; name: string };

export async function agreementPdf(opts: {
  title: string;
  blocks: Block[];
  /** The new joiner's signature; absent for an unsigned copy. */
  employee?: SignatureInput | null;
  employeeName?: string;
  employeeSignedAt?: string;
  company: { name: string; signatory: string; title: string; mark?: SignatureMark | null; signedAt?: string };
  /** Rows of the signing certificate page, when signed. */
  certificate?: [string, string][];
  reference?: string;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(pdfSafe(opts.title));
  doc.setCreator("Team Aydus");
  const f: Fonts = {
    r: await doc.embedFont(StandardFonts.Helvetica),
    b: await doc.embedFont(StandardFonts.HelveticaBold),
    i: await doc.embedFont(StandardFonts.HelveticaOblique),
    bi: await doc.embedFont(StandardFonts.HelveticaBoldOblique),
    script: await doc.embedFont(StandardFonts.TimesRomanItalic),
    mono: await doc.embedFont(StandardFonts.Courier),
  };
  const width = A4.w - MARGIN * 2;

  let page: PDFPage = doc.addPage([A4.w, A4.h]);
  let y = A4.h - MARGIN;
  const newPage = () => { page = doc.addPage([A4.w, A4.h]); y = A4.h - MARGIN; };
  const need = (h: number) => { if (y - h < MARGIN + 24) newPage(); };

  /** Lay out styled runs: wrap to the width, align, underline/strike, page breaks. */
  const paragraph = (toks: Tok[], o: { size: number; indent?: number; align?: string; gapAfter: number; bullet?: string }) => {
    const x0 = MARGIN + (o.indent ?? 0);
    const w = width - (o.indent ?? 0);
    const lh = o.size * 1.5;
    const lines: { toks: Tok[]; hard: boolean }[] = [];
    let cur: Tok[] = [];
    let cw = 0;
    const push = (hard: boolean) => {
      while (cur.length && cur[cur.length - 1].space) cw -= cur.pop()!.w;
      lines.push({ toks: cur, hard });
      cur = []; cw = 0;
    };
    for (const t of toks) {
      if (t.br) { push(true); continue; }
      if (t.space && !cur.length) continue;
      if (!t.space && cw + t.w > w && cur.length) push(false);
      if (!t.space && t.w > w) {
        // A single word wider than the line (a long email) is broken by characters.
        let word = t.t;
        while (word) {
          let n = word.length;
          while (n > 1 && t.font.widthOfTextAtSize(word.slice(0, n), t.size) > w) n--;
          const piece = { ...t, t: word.slice(0, n), w: t.font.widthOfTextAtSize(word.slice(0, n), t.size) };
          word = word.slice(n);
          cur.push(piece); cw += piece.w;
          if (word) push(false);
        }
        continue;
      }
      cur.push(t); cw += t.w;
    }
    push(true);
    lines.forEach((line, li) => {
      need(lh);
      const used = line.toks.reduce((a, t) => a + t.w, 0);
      const spaces = line.toks.filter((t) => t.space).length;
      const justify = o.align === "justify" && !line.hard && spaces > 0;
      const extra = justify ? (w - used) / spaces : 0;
      let x = o.align === "center" ? x0 + (w - used) / 2 : o.align === "right" ? x0 + w - used : x0;
      if (li === 0 && o.bullet) page.drawText(pdfSafe(o.bullet), { x: x0 - 16, y: y - o.size, size: o.size, font: f.r, color: INK });
      for (const t of line.toks) {
        const tw = t.w + (t.space ? extra : 0);
        if (!t.space) page.drawText(t.t, { x, y: y - o.size, size: t.size, font: t.font, color: INK });
        if (t.u) page.drawLine({ start: { x, y: y - o.size - 1.6 }, end: { x: x + tw, y: y - o.size - 1.6 }, thickness: 0.6, color: INK });
        if (t.s) page.drawLine({ start: { x, y: y - o.size * 0.68 }, end: { x: x + tw, y: y - o.size * 0.68 }, thickness: 0.6, color: INK });
        x += tw;
      }
      y -= lh;
    });
    y -= o.gapAfter;
  };

  const tokens = (b: Block, size: number, heading: boolean): Tok[] => {
    const out: Tok[] = [];
    for (const s of b.segments) {
      const isField = !("text" in s);
      const raw = "text" in s ? s.text : s.value ?? `[${s.field}]`;
      const bold = heading || s.b || (isField && s.value !== null);
      const font = bold && s.i ? f.bi : bold ? f.b : s.i ? f.i : f.r;
      for (const part of pdfSafe(raw).split(/(\n|\s+)/)) {
        if (!part) continue;
        if (part === "\n") { out.push({ t: "", font, size, br: true, w: 0 }); continue; }
        const space = /^\s+$/.test(part);
        const t = space ? " " : part;
        out.push({ t, font, size, u: s.u, s: s.s, space, w: font.widthOfTextAtSize(t, size) });
      }
    }
    return out;
  };

  for (const b of opts.blocks) {
    if (b.kind === "hr") {
      need(16); y -= 6;
      page.drawLine({ start: { x: MARGIN, y }, end: { x: MARGIN + width, y }, thickness: 0.6, color: LINE });
      y -= 10; continue;
    }
    if (!b.segments.length) { y -= 8; continue; }
    if (b.kind === "h1") paragraph(tokens(b, 17, true), { size: 17, align: b.align, gapAfter: 8 });
    else if (b.kind === "h2") { y -= 6; need(40); paragraph(tokens(b, 12.5, true), { size: 12.5, align: b.align, gapAfter: 3 }); }
    else if (b.kind === "h3") { y -= 4; need(36); paragraph(tokens(b, 11, true), { size: 11, align: b.align, gapAfter: 2 }); }
    else if (b.kind === "li") paragraph(tokens(b, 10.5, false), { size: 10.5, indent: (b.depth ?? 1) * 18, align: b.align, gapAfter: 3, bullet: b.bullet });
    else paragraph(tokens(b, 10.5, false), { size: 10.5, align: b.align, gapAfter: 7 });
  }

  // Signatures, side by side, each with when it was made.
  need(150);
  y -= 26;
  const colW = (width - 32) / 2;
  const top = y;
  const drawMark = async (x: number, mark: SignatureMark | null | undefined, fallback: string) => {
    if (mark?.png) {
      let img: PDFImage | null = null;
      try { img = await doc.embedPng(mark.png); } catch { img = null; }
      if (img) {
        const scale = Math.min(colW / img.width, 50 / img.height, 1);
        page.drawImage(img, { x, y: top - 60, width: img.width * scale, height: img.height * scale });
        return;
      }
    }
    const name = mark?.typedName ?? fallback;
    if (name) page.drawText(pdfSafe(name).slice(0, 40), { x, y: top - 54, size: 20, font: f.script, color: INK });
  };
  const sigLine = (x: number, label: string, name: string, sub: string, when?: string) => {
    page.drawLine({ start: { x, y: top - 64 }, end: { x: x + colW, y: top - 64 }, thickness: 0.7, color: SOFT });
    page.drawText(pdfSafe(label).slice(0, 70), { x, y: top - 80, size: 8.5, font: f.r, color: SOFT });
    page.drawText(pdfSafe(name).slice(0, 60), { x, y: top - 94, size: 10.5, font: f.b, color: INK });
    if (sub) page.drawText(pdfSafe(sub).slice(0, 70), { x, y: top - 108, size: 9, font: f.r, color: SOFT });
    if (when) page.drawText(pdfSafe(when).slice(0, 70), { x, y: top - (sub ? 122 : 108), size: 9, font: f.r, color: SOFT });
  };
  await drawMark(MARGIN, opts.company.mark, opts.company.signatory || opts.company.name);
  sigLine(MARGIN, `For ${opts.company.name}`, opts.company.signatory || opts.company.name, opts.company.title, opts.company.signedAt);
  const ex = MARGIN + colW + 32;
  if (opts.employee) {
    await drawMark(ex, opts.employee.method === "DRAWN" ? { png: opts.employee.png } : { typedName: opts.employee.name }, opts.employee.name);
  }
  sigLine(ex, "Signed by", opts.employee?.name ?? opts.employeeName ?? "", "", opts.employee ? opts.employeeSignedAt : undefined);
  y = top - 140;

  if (opts.certificate?.length) {
    newPage();
    paragraph(tokens({ kind: "h1", segments: [{ text: "Signing certificate" }] }, 16, true), { size: 16, gapAfter: 6 });
    const intro = "This page records how this agreement was signed. The fingerprint is the SHA-256 hash of the agreement text both parties signed; any change to the text gives a different fingerprint.";
    paragraph(tokens({ kind: "p", segments: [{ text: intro }] }, 9.5, false), { size: 9.5, gapAfter: 10 });
    const labelW = 150;
    const pad = 6;
    for (const [label, value] of opts.certificate) {
      const font = label.startsWith("Fingerprint") ? f.mono : f.r;
      const size = label.startsWith("Fingerprint") ? 8.5 : 9.5;
      const valW = width - labelW - pad * 2;
      const lines: string[] = [];
      let line = "";
      for (const word of pdfSafe(value || "-").split(/\s+/)) {
        let wd = word;
        while (font.widthOfTextAtSize(wd, size) > valW) {
          let n = wd.length;
          while (n > 1 && font.widthOfTextAtSize(wd.slice(0, n), size) > valW) n--;
          if (line) { lines.push(line); line = ""; }
          lines.push(wd.slice(0, n)); wd = wd.slice(n);
        }
        const next = line ? `${line} ${wd}` : wd;
        if (font.widthOfTextAtSize(next, size) <= valW) line = next; else { lines.push(line); line = wd; }
      }
      if (line) lines.push(line);
      const h = Math.max(1, lines.length) * size * 1.45 + pad * 2;
      need(h);
      page.drawRectangle({ x: MARGIN, y: y - h, width, height: h, borderColor: LINE, borderWidth: 0.6 });
      page.drawLine({ start: { x: MARGIN + labelW, y }, end: { x: MARGIN + labelW, y: y - h }, thickness: 0.6, color: LINE });
      page.drawText(pdfSafe(label), { x: MARGIN + pad, y: y - pad - size, size: 9.5, font: f.r, color: SOFT });
      lines.forEach((l, i) => page.drawText(l, { x: MARGIN + labelW + pad, y: y - pad - size - i * size * 1.45, size, font, color: INK }));
      y -= h;
    }
  }

  // Page numbers and the reference, on every page.
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    const label = `${i + 1} / ${pages.length}`;
    p.drawText(label, { x: A4.w - MARGIN - f.r.widthOfTextAtSize(label, 8), y: 28, size: 8, font: f.r, color: SOFT });
    if (opts.reference) p.drawText(pdfSafe(`Ref. ${opts.reference}`), { x: MARGIN, y: 28, size: 8, font: f.r, color: SOFT });
  });
  return doc.save();
}

/**
 * Joining agreements: one template per employment type, filled in with what
 * the new joiner typed on the joining form, then signed on screen or on paper.
 *
 * Pure (no prisma, no next): the joining form, the editor and the server all
 * fill templates with the same code, so what someone sees is what's stored.
 *
 * Template syntax, kept plain so HR can edit it in a text box:
 *   # Title            a heading
 *   ## 1. Section      a section heading
 *   {{full_name}}      a field, filled in when shown
 *   blank line         a new paragraph
 */

import { FULL_TIME_TITLE, FULL_TIME_BODY } from "./agreement-templates/full-time";

export type EmploymentType = "FULL_TIME" | "INTERNSHIP" | "FREELANCE";
export const EMPLOYMENT_TYPES: EmploymentType[] = ["FULL_TIME", "INTERNSHIP", "FREELANCE"];
export const EMPLOYMENT_LABEL: Record<EmploymentType, string> = { FULL_TIME: "Full time", INTERNSHIP: "Internship", FREELANCE: "Freelance" };

/** Where a field's value comes from, shown next to it in the editor. */
export type FieldSource = "Joining form" | "Joining link" | "Settings" | "Signing";
export type FieldDef = { key: string; label: string; source: FieldSource; sample: string };

/** Fields every template can use. */
export const BUILTIN_FIELDS: FieldDef[] = [
  { key: "full_name", label: "Full name", source: "Joining form", sample: "Priya Sharma" },
  { key: "personal_email", label: "Personal email", source: "Joining form", sample: "priya@gmail.com" },
  { key: "date_of_birth", label: "Date of birth", source: "Joining form", sample: "4 March 2000" },
  { key: "joining_date", label: "Joining date", source: "Joining form", sample: "5 January 2027" },
  { key: "pan_number", label: "PAN", source: "Joining form", sample: "ABCPS1234F" },
  { key: "aadhaar_number", label: "Aadhaar", source: "Joining form", sample: "2345 6789 0123" },
  { key: "permanent_address", label: "Permanent address", source: "Joining form", sample: "12 MG Road, Bengaluru, Karnataka 560001" },
  { key: "designation", label: "Role", source: "Joining link", sample: "Video Editor" },
  { key: "employment_type", label: "Employment type", source: "Joining link", sample: "Full time" },
  { key: "company_name", label: "Company name", source: "Settings", sample: "Aydus" },
  { key: "company_signatory", label: "Signs for Aydus", source: "Settings", sample: "Sathya Bhargav" },
  { key: "signatory_title", label: "Their title", source: "Settings", sample: "Founder" },
  { key: "agreement_date", label: "Date signed", source: "Signing", sample: "23 December 2026" },
  { key: "agreement_day", label: "Day signed", source: "Signing", sample: "23rd" },
  { key: "agreement_month_year", label: "Month and year signed", source: "Signing", sample: "December 2026" },
  { key: "work_email", label: "Work email", source: "Signing", sample: "priya.sharma@aydus.co" },
];

/** Printed by the company’s signature. */
export const COMPANY_LEGAL_NAME = "AYDUSAI TECHSOLUTIONS PRIVATE LIMITED";

/**
 * A value typed by whoever sends the joining link. "amount" fields are rupees:
 * they are printed with Indian digit grouping, and {{<key>_words}} gives the
 * same amount in words ("Rupees Six Lakh Only"). "long" fields get a text box.
 */
export type CustomFieldKind = "text" | "amount" | "long";
export type CustomField = { key: string; label: string; kind?: CustomFieldKind };

/** Every field a template may use: built-in, custom, and the in-words twin of each amount. */
export function knownFieldKeys(custom: CustomField[]): Set<string> {
  return new Set([...BUILTIN_FIELDS.map((f) => f.key), ...custom.map((f) => f.key), ...custom.filter((f) => f.kind === "amount").map((f) => `${f.key}_words`)]);
}

/** "Monthly stipend" → "monthly_stipend". */
export function fieldKey(label: string): string {
  return label.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
}

/** Custom fields as stored (JSON text), cleaned; anything unreadable reads as none. */
export function parseCustomFields(raw: string | null | undefined): CustomField[] {
  try {
    const v = JSON.parse(raw || "[]");
    if (!Array.isArray(v)) return [];
    const seen = new Set(BUILTIN_FIELDS.map((f) => f.key));
    const out: CustomField[] = [];
    for (const f of v) {
      if (!f || typeof f.label !== "string") continue;
      const key = typeof f.key === "string" && /^[a-z0-9_]{1,40}$/.test(f.key) ? f.key : fieldKey(f.label);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const kind: CustomFieldKind = f.kind === "amount" || f.kind === "long" ? f.kind : "text";
      out.push({ key, label: f.label.trim().slice(0, 60), kind });
    }
    return out.slice(0, 20);
  } catch {
    return [];
  }
}

/** The custom values an admin typed when sending the joining link. */
export function parseValues(raw: string | null | undefined): Record<string, string> {
  try {
    const v = JSON.parse(raw || "{}");
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out: Record<string, string> = {};
    for (const [k, val] of Object.entries(v)) if (typeof val === "string" && /^[a-z0-9_]{1,40}$/.test(k)) out[k] = val.slice(0, 500);
    return out;
  } catch {
    return {};
  }
}

/** Every {{field}} a template uses, in order, without repeats. */
export function fieldsUsed(body: string): string[] {
  const out: string[] = [];
  for (const m of body.matchAll(/\{\{\s*([a-z0-9_]+)\s*\}\}/g)) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

/** Text styling carried through to the page and the PDF. */
export type Marks = { b?: boolean; i?: boolean; u?: boolean; s?: boolean };
/** A piece of a filled paragraph: plain text, or a field (with its value, or missing). */
export type Segment = ({ text: string } | { field: string; value: string | null }) & Marks;
export type Align = "left" | "center" | "right" | "justify";
/**
 * One line-level piece of the agreement. List items carry their own bullet
 * ("•" or "3.") and depth, so every renderer lays lists out the same way.
 */
export type Block = { kind: "h1" | "h2" | "h3" | "p" | "li" | "hr"; segments: Segment[]; align?: Align; bullet?: string; depth?: number };

/** Agreements written in the editor are stored as its document (JSON); older ones are plain text with ## headings. */
export function isRichBody(body: string): boolean {
  return body.trimStart().startsWith('{"type":"doc"');
}

type PMNode = { type: string; attrs?: Record<string, unknown>; content?: PMNode[]; text?: string; marks?: { type: string }[] };

/**
 * The template as headings and paragraphs, with every field looked up in
 * `values`. A field with no value stays visible as missing rather than
 * silently disappearing from the text.
 */
export function fillTemplate(body: string, values: Record<string, string>): Block[] {
  if (isRichBody(body)) {
    try { return docBlocks(JSON.parse(body) as PMNode, values); } catch { /* fall through: shown as text */ }
  }
  const blocks: Block[] = [];
  const paras = body.replace(/\r\n/g, "\n").split(/\n{2,}/);
  for (const para of paras) {
    const lines = para.split("\n");
    let buffer: string[] = [];
    const flush = () => {
      if (buffer.length) blocks.push({ kind: "p", segments: segmentsOf(buffer.join("\n"), values) });
      buffer = [];
    };
    for (const line of lines) {
      const h = /^(#{1,3})\s+(.*)$/.exec(line.trim());
      if (h) {
        flush();
        blocks.push({ kind: (["h1", "h2", "h3"] as const)[h[1].length - 1], segments: segmentsOf(h[2], values) });
      } else if (line.trim()) {
        buffer.push(line.trimEnd());
      }
    }
    flush();
  }
  return blocks;
}

function alignOf(n: PMNode): Align | undefined {
  const a = n.attrs?.textAlign;
  return a === "center" || a === "right" || a === "justify" ? a : undefined;
}

function inline(nodes: PMNode[] | undefined, values: Record<string, string>): Segment[] {
  const out: Segment[] = [];
  for (const n of nodes ?? []) {
    if (n.type === "hardBreak") { out.push({ text: "\n" }); continue; }
    if (n.type !== "text" || !n.text) continue;
    const m: Marks = {};
    for (const k of n.marks ?? []) {
      if (k.type === "bold") m.b = true;
      else if (k.type === "italic") m.i = true;
      else if (k.type === "underline") m.u = true;
      else if (k.type === "strike") m.s = true;
    }
    for (const s of segmentsOf(n.text, values)) out.push({ ...s, ...m });
  }
  return out;
}

function docBlocks(doc: PMNode, values: Record<string, string>): Block[] {
  const out: Block[] = [];
  const walk = (nodes: PMNode[] | undefined, depth: number, bullet: { next: string | null }) => {
    for (const n of nodes ?? []) {
      if (n.type === "paragraph" || n.type === "heading") {
        const segments = inline(n.content, values);
        const kind: Block["kind"] = n.type === "heading" ? (["h1", "h2", "h3"] as const)[Math.min(3, Math.max(1, Number(n.attrs?.level) || 2)) - 1] : depth ? "li" : "p";
        if (!segments.length && !depth) { out.push({ kind: "p", segments: [] }); continue; }
        out.push({ kind, segments, align: alignOf(n), ...(depth ? { depth, bullet: bullet.next ?? "" } : {}) });
        bullet.next = null;
      } else if (n.type === "bulletList" || n.type === "orderedList") {
        const start = Number(n.attrs?.start) || 1;
        (n.content ?? []).forEach((item, i) => walk(item.content, depth + 1, { next: n.type === "bulletList" ? "•" : `${start + i}.` }));
      } else if (n.type === "horizontalRule") {
        out.push({ kind: "hr", segments: [] });
      } else if (n.content) {
        walk(n.content, depth, bullet);
      }
    }
  };
  walk(doc.content, 0, { next: null });
  // Empty paragraphs only space things out: keep none at the ends, at most one in a row.
  return out.filter((b, i, a) => !(b.kind === "p" && !b.segments.length && (i === 0 || i === a.length - 1 || (a[i - 1].kind === "p" && !a[i - 1].segments.length))));
}

/** Plain-text agreement bodies (## headings, blank lines) as an editor document. */
export function textToDoc(body: string): object {
  const content: PMNode[] = [];
  for (const para of body.replace(/\r\n/g, "\n").split(/\n{2,}/)) {
    let buffer: string[] = [];
    const flush = () => {
      if (!buffer.length) return;
      const parts: PMNode[] = [];
      buffer.forEach((l, i) => { if (i) parts.push({ type: "hardBreak" }); if (l) parts.push({ type: "text", text: l }); });
      content.push({ type: "paragraph", content: parts });
      buffer = [];
    };
    for (const line of para.split("\n")) {
      const h = /^(#{1,3})\s+(.*)$/.exec(line.trim());
      if (h) { flush(); content.push({ type: "heading", attrs: { level: h[1].length }, content: h[2] ? [{ type: "text", text: h[2] }] : [] }); }
      else if (line.trim()) buffer.push(line.trimEnd());
    }
    flush();
  }
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}

function segmentsOf(text: string, values: Record<string, string>): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  for (const m of text.matchAll(/\{\{\s*([a-z0-9_]+)\s*\}\}/g)) {
    if (m.index! > last) out.push({ text: text.slice(last, m.index) });
    const v = values[m[1]];
    out.push({ field: m[1], value: v && v.trim() ? v.trim() : null });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

/** The whole agreement, title first, filled with `values`. */
export function agreementBlocks(title: string, body: string, values: Record<string, string>): Block[] {
  return [{ kind: "h1", segments: segmentsOf(title.trim(), values) }, ...fillTemplate(body, values)];
}

/** The filled agreement as plain text: what gets stored with the signature. */
export function filledText(blocks: Block[]): string {
  return blocks.map((b) => {
    const t = b.segments.map((s) => ("text" in s ? s.text : s.value ?? `[${s.field}]`)).join("");
    if (b.kind === "hr") return "---";
    if (b.kind === "li") return `${"  ".repeat((b.depth ?? 1) - 1)}${b.bullet ? `${b.bullet} ` : "  "}${t}`;
    return b.kind === "h1" ? `# ${t}` : b.kind === "h2" ? `## ${t}` : b.kind === "h3" ? `### ${t}` : t;
  }).join("\n\n");
}

/** Fields the template uses that have no value: signing stays locked until these are filled. */
export function missingFields(blocks: Block[]): string[] {
  const out: string[] = [];
  for (const b of blocks) for (const s of b.segments) if ("field" in s && s.value === null && !out.includes(s.field)) out.push(s.field);
  return out;
}

/** "2027-01-05" → "5 January 2027" (dates on agreements are written out). */
export function longDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/** Today in India, written out. */
export function todayLong(now = new Date()): string {
  return now.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
}

/**
 * The values a joining agreement is filled with: what the new joiner typed,
 * what the joining link carries, and who signs for Aydus. Used by the form
 * (to show it) and by the server (to store and print it), so both match.
 */
export function joinValues(p: {
  name: string; personalEmail: string; dateOfBirth: string; joinDate: string; pan: string;
  designation: string | null; employmentType: string; signatoryName: string; signatoryTitle: string;
  custom: Record<string, string>; now?: Date;
  /** The template's custom fields, so amounts get grouping and words. */
  customFields?: CustomField[];
  aadhaar?: string; permanentAddress?: string;
  /** Their new @aydus.co address. Known only when they submit; the form shows a note instead. */
  workEmail?: string;
}): Record<string, string> {
  const custom: Record<string, string> = { ...p.custom };
  for (const f of p.customFields ?? []) {
    if (f.kind !== "amount") continue;
    const n = parseAmount(custom[f.key] ?? "");
    if (n === null) continue;
    custom[f.key] = n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
    custom[`${f.key}_words`] = rupeesInWords(n);
  }
  const now = p.now ?? new Date();
  const day = Number(now.toLocaleDateString("en-IN", { day: "numeric", timeZone: "Asia/Kolkata" }));
  const aadhaar = (p.aadhaar ?? "").replace(/\D/g, "");
  return {
    ...custom,
    aadhaar_number: aadhaar.length === 12 ? aadhaar.replace(/(\d{4})(?=\d)/g, "$1 ") : aadhaar,
    permanent_address: (p.permanentAddress ?? "").trim().replace(/\s*\n\s*/g, ", "),
    work_email: p.workEmail ?? "",
    agreement_day: ordinal(day),
    agreement_month_year: now.toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "Asia/Kolkata" }),
    full_name: p.name.trim(),
    personal_email: p.personalEmail.trim().toLowerCase(),
    date_of_birth: p.dateOfBirth ? longDate(p.dateOfBirth) : "",
    joining_date: p.joinDate ? longDate(p.joinDate) : "",
    pan_number: p.pan.trim().toUpperCase(),
    designation: p.designation?.trim() ?? "",
    employment_type: EMPLOYMENT_LABEL[p.employmentType as EmploymentType] ?? p.employmentType,
    company_name: "Aydus",
    company_signatory: p.signatoryName,
    signatory_title: p.signatoryTitle,
    agreement_date: todayLong(p.now),
  };
}

/** "₹6,50,000" / "650000" / "6.5 lakh"-free plain numbers → 650000; anything else null. */
export function parseAmount(raw: string): number | null {
  const s = raw.replace(/[₹,\s]|\/-|rs\.?|inr/gi, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** 1 → "1st", 22 → "22nd", 13 → "13th". */
export function ordinal(n: number): string {
  const t = n % 100;
  if (t >= 11 && t <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
function below100(n: number): string { return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ""}`; }
function below1000(n: number): string {
  const h = Math.floor(n / 100), r = n % 100;
  return [h ? `${ONES[h]} Hundred` : "", r ? below100(r) : ""].filter(Boolean).join(" ");
}
/** Whole rupees in the Indian system: 650000 → "Six Lakh Fifty Thousand". */
function indianWords(n: number): string {
  if (n === 0) return "Zero";
  const parts: string[] = [];
  const crore = Math.floor(n / 10_000_000); n %= 10_000_000;
  const lakh = Math.floor(n / 100_000); n %= 100_000;
  const thousand = Math.floor(n / 1000); n %= 1000;
  if (crore) parts.push(`${indianWords(crore)} Crore`);
  if (lakh) parts.push(`${below100(lakh)} Lakh`);
  if (thousand) parts.push(`${below100(thousand)} Thousand`);
  if (n) parts.push(below1000(n));
  return parts.join(" ");
}
/** 650000 → "Rupees Six Lakh Fifty Thousand Only"; paise are added when there are any. */
export function rupeesInWords(amount: number): string {
  const rupees = Math.floor(amount);
  const paise = Math.round((amount - rupees) * 100);
  return `Rupees ${indianWords(rupees)}${paise ? ` and ${below100(paise)} Paise` : ""} Only`;
}

/** Sample values, for the editor's preview. */
export function sampleValues(custom: CustomField[]): Record<string, string> {
  const v: Record<string, string> = {};
  for (const f of BUILTIN_FIELDS) v[f.key] = f.sample;
  for (const f of custom) {
    if (f.kind === "amount") { v[f.key] = "6,00,000"; v[`${f.key}_words`] = rupeesInWords(600000); }
    else v[f.key] = `[${f.label}]`;
  }
  return v;
}

/**
 * The text a new template starts from. A starting point for HR to rewrite
 * with their own (legally reviewed) wording: nobody signs it until an admin
 * saves it in Administration › Agreements.
 */
export const DEFAULT_TEMPLATES: Record<EmploymentType, { title: string; body: string; customFields: CustomField[]; signatoryName?: string; signatoryTitle?: string }> = {
  // The real Aydus employment agreement (fte-employment-agreement-template.docx).
  FULL_TIME: {
    title: FULL_TIME_TITLE,
    body: FULL_TIME_BODY,
    signatoryName: "Eashan Shetty",
    signatoryTitle: "CEO",
    customFields: [
      { key: "duties", label: "Duties (clause 3.1.1)", kind: "long" },
      { key: "annual_compensation", label: "Annual compensation (₹ per year)", kind: "amount" },
      { key: "fixed_wages", label: "Fixed wages (₹ per year)", kind: "amount" },
      { key: "variable_pay", label: "Variable pay, up to (₹ per year)", kind: "amount" },
    ],
  },
  INTERNSHIP: {
    title: "Internship Agreement",
    customFields: [{ key: "monthly_stipend", label: "Monthly stipend" }, { key: "internship_end_date", label: "Internship end date" }],
    body: `This agreement is between {{company_name}} ("the Company") and {{full_name}} ("the Intern"), made on {{agreement_date}}.

## 1. Internship
The Intern joins the Company as {{designation}}, from {{joining_date}} until {{internship_end_date}}.

## 2. Stipend
The Company will pay the Intern a stipend of {{monthly_stipend}} per month.

## 3. Learning and conduct
The Intern will take part in the work assigned, follow the Company's policies and respect the team's time and tools.

## 4. Confidentiality
The Intern will keep the Company's and its clients' information confidential, during and after the internship.

## 5. Intellectual property
Work created by the Intern during the internship belongs to the Company.

## 6. Ending early
Either party may end the internship early with 7 days' written notice.

By signing below, both parties agree to these terms.`,
  },
  FREELANCE: {
    title: "Freelance Services Agreement",
    customFields: [{ key: "payment_terms", label: "Payment terms" }, { key: "scope_of_work", label: "Scope of work" }],
    body: `This agreement is between {{company_name}} ("the Company") and {{full_name}} ("the Freelancer"), PAN {{pan_number}}, made on {{agreement_date}}.

## 1. Services
The Freelancer will provide the following services as {{designation}}, starting {{joining_date}}: {{scope_of_work}}

## 2. Payment
The Company will pay the Freelancer as follows: {{payment_terms}}. The Freelancer raises an invoice for each payment through the Aydus portal.

## 3. Independent contractor
The Freelancer is an independent contractor, not an employee, and is responsible for their own taxes.

## 4. Confidentiality
The Freelancer will keep the Company's and its clients' information confidential, during and after this engagement.

## 5. Intellectual property
Work delivered under this agreement belongs to the Company once paid for.

## 6. Ending the agreement
Either party may end this agreement with 14 days' written notice.

By signing below, both parties agree to these terms.`,
  },
};

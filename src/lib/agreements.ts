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
  { key: "designation", label: "Designation", source: "Joining link", sample: "Video Editor" },
  { key: "employment_type", label: "Employment type", source: "Joining link", sample: "Full time" },
  { key: "company_name", label: "Company name", source: "Settings", sample: "Aydus" },
  { key: "company_signatory", label: "Signs for Aydus", source: "Settings", sample: "Sathya Bhargav" },
  { key: "signatory_title", label: "Their title", source: "Settings", sample: "Founder" },
  { key: "agreement_date", label: "Date signed", source: "Signing", sample: "23 December 2026" },
];

export type CustomField = { key: string; label: string };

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
      out.push({ key, label: f.label.trim().slice(0, 60) });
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

/** A piece of a filled paragraph: plain text, or a field (with its value, or missing). */
export type Segment = { text: string } | { field: string; value: string | null };
export type Block = { kind: "h1" | "h2" | "p"; segments: Segment[] };

/**
 * The template as headings and paragraphs, with every field looked up in
 * `values`. A field with no value stays visible as missing rather than
 * silently disappearing from the text.
 */
export function fillTemplate(body: string, values: Record<string, string>): Block[] {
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
      const h = /^(#{1,2})\s+(.*)$/.exec(line.trim());
      if (h) {
        flush();
        blocks.push({ kind: h[1].length === 1 ? "h1" : "h2", segments: segmentsOf(h[2], values) });
      } else if (line.trim()) {
        buffer.push(line.trimEnd());
      }
    }
    flush();
  }
  return blocks;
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
  return fillTemplate(`# ${title.trim()}\n\n${body}`, values);
}

/** The filled agreement as plain text: what gets stored with the signature. */
export function filledText(blocks: Block[]): string {
  return blocks.map((b) => {
    const t = b.segments.map((s) => ("text" in s ? s.text : s.value ?? `[${s.field}]`)).join("");
    return b.kind === "h1" ? `# ${t}` : b.kind === "h2" ? `## ${t}` : t;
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
}): Record<string, string> {
  return {
    ...p.custom,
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

/** Sample values, for the editor's preview. */
export function sampleValues(custom: CustomField[]): Record<string, string> {
  const v: Record<string, string> = {};
  for (const f of BUILTIN_FIELDS) v[f.key] = f.sample;
  for (const f of custom) v[f.key] = `[${f.label}]`;
  return v;
}

/**
 * The text a new template starts from. A starting point for HR to rewrite
 * with their own (legally reviewed) wording: nobody signs it until an admin
 * saves it in Administration › Agreements.
 */
export const DEFAULT_TEMPLATES: Record<EmploymentType, { title: string; body: string; customFields: CustomField[] }> = {
  FULL_TIME: {
    title: "Employment Agreement",
    customFields: [{ key: "annual_ctc", label: "Annual CTC" }, { key: "notice_period", label: "Notice period" }],
    body: `This agreement is between {{company_name}} ("the Company") and {{full_name}} ("the Employee"), PAN {{pan_number}}, made on {{agreement_date}}.

## 1. Role
The Employee joins the Company as {{designation}} on a full-time basis, starting on {{joining_date}}.

## 2. Compensation
The Employee's annual cost to company is {{annual_ctc}}, paid monthly after applicable deductions.

## 3. Duties and conduct
The Employee will carry out the duties of the role diligently and follow the Company's policies as updated from time to time.

## 4. Confidentiality
The Employee will keep the Company's and its clients' information confidential, during and after employment.

## 5. Intellectual property
Work created by the Employee in the course of employment belongs to the Company.

## 6. Notice
Either party may end this agreement with {{notice_period}} written notice.

By signing below, both parties agree to these terms.`,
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

import { z } from "zod";

// KYC a new hire gives on the intake link (/join). Every field is required.
// Numbers are normalised here (spaces dropped, letters upper-cased) so what's
// stored is always one shape. The same schema runs in the browser (instant,
// per-field messages) and on the server (the real check).

const digits = (v: string) => v.replace(/[\s-]/g, "");
const upper = (v: string) => v.replace(/\s/g, "").toUpperCase();

// Verhoeff checksum: the last digit of every Aadhaar number is computed from
// the other eleven, so a typo or a made-up number almost always fails this.
const VD = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5], [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7], [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3], [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const VP = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4], [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7], [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];
export function verhoeffValid(num: string): boolean {
  let c = 0;
  const d = num.split("").reverse().map(Number);
  for (let i = 0; i < d.length; i++) c = VD[c][VP[i % 8][d[i]]];
  return c === 0;
}

/** Why an Aadhaar number is wrong, or null if it's fine. */
export function aadhaarProblem(raw: string): string | null {
  const v = digits(raw);
  if (v === "") return "Enter your Aadhaar number.";
  if (!/^\d+$/.test(v)) return "Aadhaar has numbers only.";
  if (v.length !== 12) return `Aadhaar is 12 digits - you've entered ${v.length}.`;
  if (/^[01]/.test(v)) return "Aadhaar numbers never start with 0 or 1. Check the number on your card.";
  if (!verhoeffValid(v)) return "This isn't a valid Aadhaar number. Check it against your card for a typo.";
  return null;
}

/** Why a PAN is wrong, or null if it's fine. */
export function panProblem(raw: string): string | null {
  const v = upper(raw);
  if (v === "") return "Enter your PAN.";
  if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(v)) return "PAN is 5 letters, 4 numbers, then 1 letter - like ABCPE1234F.";
  if (v[3] !== "P") return "That's not a personal PAN: the 4th letter of yours is P. Check your card.";
  return null;
}

/** Country codes offered next to phone numbers. India first; the rest cover where staff's families usually are. */
export const COUNTRY_CODES = [
  { code: "+91", label: "India (+91)" },
  { code: "+1", label: "US / Canada (+1)" },
  { code: "+44", label: "UK (+44)" },
  { code: "+971", label: "UAE (+971)" },
  { code: "+65", label: "Singapore (+65)" },
  { code: "+61", label: "Australia (+61)" },
  { code: "+977", label: "Nepal (+977)" },
  { code: "+880", label: "Bangladesh (+880)" },
] as const;
const CODES: readonly string[] = COUNTRY_CODES.map((c) => c.code);

// Phone numbers arrive as "+91 9876543210" (code, space, number). India numbers
// are 10 digits starting 6-9; elsewhere 6 to 12 digits. Stored without spaces.
/** Splits "+91 98765 43210" (or "+919876543210", or a bare number = India) into code and the rest. */
export function splitPhone(raw: string): { code: string | null; rest: string } {
  const t = raw.trim();
  if (!t.startsWith("+")) return { code: "+91", rest: t.replace(/[\s()-]/g, "") };
  const spaced = /^(\+\d{1,3})\s+(.*)$/.exec(t);
  if (spaced) return { code: spaced[1], rest: spaced[2].replace(/[\s()-]/g, "") };
  const compact = t.replace(/[\s()-]/g, "");
  const code = [...CODES].sort((x, y) => y.length - x.length).find((c) => compact.startsWith(c)) ?? null;
  return { code, rest: code ? compact.slice(code.length) : compact.slice(1) };
}

export function phoneProblem(raw: string, label: string): string | null {
  const { code, rest } = splitPhone(raw);
  if (rest === "") return "Enter a phone number.";
  if (!/^\d+$/.test(rest)) return `Phone numbers have digits only (${label}).`;
  if (!code || !CODES.includes(code)) return `Choose a country code for ${label}.`;
  if (code === "+91") {
    if (rest.length !== 10) return `Indian mobile numbers are 10 digits (${label}).`;
    if (!/^[6-9]/.test(rest)) return `Indian mobile numbers start with 6, 7, 8 or 9 (${label}).`;
  } else if (rest.length < 6 || rest.length > 12) {
    return `Enter a valid phone number for ${label}.`;
  }
  return null;
}
const normPhone = (raw: string) => { const { code, rest } = splitPhone(raw); return (code ?? "") + rest; };

const NAME_RE = /^[A-Za-z][A-Za-z .'-]*$/;
const personName = (label: string) =>
  z.string().trim().min(1, `Enter ${label}.`).max(120, "That name is too long.")
    .refine((v) => v.length >= 2, `Enter ${label}.`)
    .refine((v) => NAME_RE.test(v), "Names can only have letters, spaces, dots and hyphens.");
const relation = (n: 1 | 2) =>
  z.string().trim().min(1, "Enter the relationship.").max(40, "Keep the relationship short, like Mother.")
    .refine((v) => NAME_RE.test(v), "Relationship can only have letters, like Mother or Spouse.");
const placeName = (label: string) =>
  z.string().trim().min(1, `Enter ${label}.`).max(100, "That's too long.")
    .refine((v) => /^[A-Za-z0-9 .&'(),-]+$/.test(v) && /[A-Za-z]{2}/.test(v), `Enter a real ${label.replace(/^the |^your /, "")}.`);
const phone = (n: 1 | 2) => z.string()
  .superRefine((v, ctx) => { const p = phoneProblem(v, `emergency contact ${n}`); if (p) ctx.addIssue({ code: "custom", message: p }); })
  .transform(normPhone);

/** The fields on their own (no cross-field checks), so one field can be checked alone (admins' KYC edit). */
export const kycFields = z.object({
  aadhaarNumber: z.string()
    .superRefine((v, ctx) => { const p = aadhaarProblem(v); if (p) ctx.addIssue({ code: "custom", message: p }); })
    .transform(digits),
  panNumber: z.string()
    .superRefine((v, ctx) => { const p = panProblem(v); if (p) ctx.addIssue({ code: "custom", message: p }); })
    .transform(upper),
  // N/A (n/a, NA, N A) for someone who has never had a PF account.
  uan: z.string().transform((v) => (/^\s*n\s*\/?\s*a\s*$/i.test(v) ? "N/A" : digits(v)))
    .refine((v) => v !== "", "Enter your UAN (on your PF passbook or salary slip), or N/A if you don't have one.")
    .refine((v) => v === "" || v === "N/A" || /^\d{12}$/.test(v), "UAN is 12 digits, or N/A if you don't have one."),
  bankName: placeName("your bank's name"),
  accountNumber: z.string().transform(digits)
    .refine((v) => v !== "", "Enter your account number.")
    .refine((v) => v === "" || /^\d+$/.test(v), "Account numbers have digits only.")
    .refine((v) => !/^\d+$/.test(v) || (v.length >= 9 && v.length <= 18), "Account numbers are 9 to 18 digits."),
  accountNumberConfirm: z.string().transform(digits).refine((v) => v !== "", "Re-enter your account number."),
  ifsc: z.string().transform(upper)
    .refine((v) => v !== "", "Enter your branch's IFSC.")
    .refine((v) => v === "" || /^[A-Z]{4}0[A-Z0-9]{6}$/.test(v), "IFSC is 11 characters: 4 letters, a zero, then 6 letters or numbers - like HDFC0001234."),
  branchName: placeName("the branch name"),
  emergency1Name: personName("a name for emergency contact 1"),
  emergency1Relation: relation(1),
  emergency1Phone: phone(1),
  emergency2Name: personName("a name for emergency contact 2"),
  emergency2Relation: relation(2),
  emergency2Phone: phone(2),
});

export const kycSchema = kycFields.refine((d) => d.accountNumber === d.accountNumberConfirm, {
  path: ["accountNumberConfirm"], message: "The two account numbers don't match.",
}).refine((d) => d.emergency1Phone !== d.emergency2Phone, {
  path: ["emergency2Phone"], message: "Give two different emergency contact numbers.",
});

export type KycInput = z.input<typeof kycSchema>;
export type KycData = z.output<typeof kycSchema>;

/** "234567890123" → "2345 6789 0123", for reading on screen. */
export function formatAadhaar(v: string): string {
  return /^\d{12}$/.test(v) ? v.replace(/(\d{4})(?=\d)/g, "$1 ") : v;
}

import { z } from "zod";

// KYC a new hire gives on the intake link (/join). Numbers are normalised here
// (spaces dropped, letters upper-cased) so what's stored is always one shape.

const digits = (v: string) => v.replace(/[\s-]/g, "");
const upper = (v: string) => v.replace(/\s/g, "").toUpperCase();
const text = (label: string, max = 120) => z.string().trim().min(1, `Enter ${label}.`).max(max, `${label[0].toUpperCase()}${label.slice(1)} is too long.`);

/** 10 to 15 digits, with an optional leading + and spaces/dashes allowed while typing. */
const phone = (label: string) =>
  z.string().trim().transform((v) => v.replace(/[\s()-]/g, ""))
    .refine((v) => /^\+?\d{10,15}$/.test(v), `Enter a valid phone number for ${label}.`);

export const kycSchema = z.object({
  aadhaarNumber: z.string().transform(digits)
    .refine((v) => /^[2-9]\d{11}$/.test(v), "Enter your 12-digit Aadhaar number."),
  panNumber: z.string().transform(upper)
    .refine((v) => /^[A-Z]{5}\d{4}[A-Z]$/.test(v), "Enter a valid PAN, like ABCDE1234F."),
  // Not everyone has one yet: first jobs get a UAN from the employer.
  uan: z.string().optional().transform((v) => digits(v ?? ""))
    .refine((v) => v === "" || /^\d{12}$/.test(v), "A UAN is 12 digits. Leave it blank if you don't have one."),
  bankName: text("your bank's name", 100),
  accountNumber: z.string().transform(digits)
    .refine((v) => /^\d{9,18}$/.test(v), "Enter a valid bank account number (9 to 18 digits)."),
  accountNumberConfirm: z.string().transform(digits),
  ifsc: z.string().transform(upper)
    .refine((v) => /^[A-Z]{4}0[A-Z0-9]{6}$/.test(v), "Enter a valid IFSC, like HDFC0001234."),
  branchName: text("the branch name", 100),
  emergency1Name: text("a name for emergency contact 1"),
  emergency1Relation: text("how emergency contact 1 is related to you", 60),
  emergency1Phone: phone("emergency contact 1"),
  emergency2Name: text("a name for emergency contact 2"),
  emergency2Relation: text("how emergency contact 2 is related to you", 60),
  emergency2Phone: phone("emergency contact 2"),
}).refine((d) => d.accountNumber === d.accountNumberConfirm, {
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

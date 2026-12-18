import { describe, it, expect } from "vitest";
import { kycSchema, formatAadhaar } from "@/lib/kyc";
import { kycFileProblem } from "@/lib/storage";

const good = {
  aadhaarNumber: "2345 6789 0124", panNumber: "abcpe1234f", uan: "1001 2345 6789",
  bankName: "HDFC Bank", accountNumber: "50100123456789", accountNumberConfirm: "50100 123456789", ifsc: "hdfc0001234", branchName: "Indiranagar",
  emergency1Name: "Asha", emergency1Relation: "Mother", emergency1Phone: "+91 98765 43210",
  emergency2Name: "Ravi", emergency2Relation: "Father", emergency2Phone: "98765-43211",
};
const firstError = (over: Record<string, string>) => {
  const r = kycSchema.safeParse({ ...good, ...over });
  return r.success ? null : r.error.issues[0].message;
};

describe("kycSchema", () => {
  it("accepts and normalises a good submission", () => {
    const r = kycSchema.parse(good);
    expect(r.aadhaarNumber).toBe("234567890124");
    expect(r.panNumber).toBe("ABCPE1234F");
    expect(r.ifsc).toBe("HDFC0001234");
    expect(r.accountNumber).toBe("50100123456789");
    expect(r.emergency1Phone).toBe("+919876543210");
    expect(r.uan).toBe("100123456789");
  });
  it("rejects bad Aadhaar, PAN, IFSC and UAN", () => {
    expect(firstError({ aadhaarNumber: "1234 5678 9012" })).toMatch(/Aadhaar/);
    expect(firstError({ aadhaarNumber: "2345678" })).toMatch(/Aadhaar/);
    expect(firstError({ panNumber: "ABCD1234F" })).toMatch(/PAN/);
    expect(firstError({ ifsc: "HDFC1001234" })).toMatch(/IFSC/);
    expect(firstError({ uan: "12345" })).toMatch(/UAN/);
    expect(firstError({ uan: "1001 2345 6789" })).toBeNull();
    // No UAN yet: N/A is accepted in any common spelling and stored as N/A.
    for (const na of ["N/A", "n/a", "NA", "na"]) expect(kycSchema.parse({ ...good, uan: na }).uan).toBe("N/A");
    expect(firstError({ uan: "N/B" })).toMatch(/UAN/);
  });
  it("explains exactly what's wrong with an Aadhaar number", () => {
    expect(firstError({ aadhaarNumber: "" })).toMatch(/Enter your Aadhaar/);
    expect(firstError({ aadhaarNumber: "23456789012" })).toMatch(/12 digits - you've entered 11/);
    expect(firstError({ aadhaarNumber: "1234 5678 9012" })).toMatch(/never start with 0 or 1/);
    expect(firstError({ aadhaarNumber: "234567890123" })).toMatch(/typo/); // checksum fails
    expect(firstError({ aadhaarNumber: "2345abcd0124" })).toMatch(/numbers only/);
  });
  it("needs a personal PAN and every field filled", () => {
    expect(firstError({ panNumber: "ABCDE1234F" })).toMatch(/personal PAN/);
    expect(firstError({ uan: "" })).toMatch(/UAN/);
    expect(firstError({ bankName: "" })).toMatch(/bank/);
    expect(firstError({ ifsc: "" })).toMatch(/IFSC/);
    expect(firstError({ accountNumber: "", accountNumberConfirm: "" })).toMatch(/account number/);
  });
  it("only takes digits in phone numbers, sized for the country", () => {
    expect(firstError({ emergency1Phone: "+91 98765abcde" })).toMatch(/digits only/);
    expect(firstError({ emergency1Phone: "+91 98765" })).toMatch(/10 digits/);
    expect(firstError({ emergency1Phone: "+91 5876543210" })).toMatch(/start with 6, 7, 8 or 9/);
    expect(firstError({ emergency1Phone: "+44 7911123456" })).toBeNull();
    expect(kycSchema.parse({ ...good, emergency1Phone: "+44 7911 123456" }).emergency1Phone).toBe("+447911123456");
  });
  it("keeps names to letters", () => {
    expect(firstError({ emergency1Name: "Asha123" })).toMatch(/letters/);
    expect(firstError({ emergency1Relation: "M0ther" })).toMatch(/letters/);
  });
  it("requires the account number twice, matching", () => {
    expect(firstError({ accountNumberConfirm: "50100123456788" })).toMatch(/don't match/);
  });
  it("requires both emergency contacts, with different numbers", () => {
    expect(firstError({ emergency2Name: " " })).toMatch(/emergency contact 2/);
    expect(firstError({ emergency1Phone: "123" })).toMatch(/10 digits/);
    expect(firstError({ emergency2Phone: "+919876543210" })).toMatch(/different/);
  });
  it("formats Aadhaar for reading", () => {
    expect(formatAadhaar("234567890123")).toBe("2345 6789 0123");
  });
});

describe("kycFileProblem", () => {
  const mb = 1024 * 1024;
  it("needs a file, under 5 MB, of an allowed type", () => {
    expect(kycFileProblem("aadhaar", null)).toMatch(/Upload/);
    expect(kycFileProblem("pan", { size: 6 * mb, type: "application/pdf" })).toMatch(/5 MB/);
    expect(kycFileProblem("pan", { size: mb, type: "application/pdf" })).toBeNull();
    expect(kycFileProblem("photo", { size: mb, type: "application/pdf" })).toMatch(/JPG/);
    expect(kycFileProblem("photo", { size: mb, type: "image/jpeg" })).toBeNull();
    expect(kycFileProblem("aadhaar", { size: mb, type: "text/html" })).toMatch(/PDF/);
  });
});

describe("KYC encryption", () => {
  it("round-trips with its own key and leaves plain text readable", async () => {
    process.env.KYC_ENCRYPTION_KEY = "test-kyc-key";
    const { encryptKyc, decryptKyc, encryptField } = await import("@/lib/secret-box");
    const enc = encryptKyc("234567890123");
    expect(enc.startsWith("enc:kyc1:")).toBe(true);
    expect(enc).not.toContain("234567890123");
    expect(decryptKyc(enc)).toBe("234567890123");
    expect(decryptKyc("ABCDE1234F")).toBe("ABCDE1234F");
    // The shared key is untouched: without DATA_ENCRYPTION_KEY other fields stay as they were.
    delete process.env.DATA_ENCRYPTION_KEY;
    expect(encryptField("plain")).toBe("plain");
  });
});

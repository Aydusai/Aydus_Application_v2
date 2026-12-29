import { describe, it, expect } from "vitest";
import { createHmac } from "crypto";
import { CATEGORIES, claimableFor, claimPreview, categoryLabel, budgetWindow } from "@/lib/reimbursement";
import { fromRazorpay, narration, toPaise, verifyWebhook } from "@/lib/razorpay";
import {
  agreementBlocks, fillTemplate, filledText, missingFields, fieldsUsed, parseCustomFields, parseValues, joinValues, fieldKey, DEFAULT_TEMPLATES, knownFieldKeys,
  rupeesInWords, parseAmount, ordinal,
} from "@/lib/agreements";
import { agreementPdf, pdfSafe } from "@/lib/agreement-pdf";

describe("reimbursement policy", () => {
  it("has exactly the three agreed categories", () => {
    expect(CATEGORIES.map((c) => c.key)).toEqual(["WELLNESS", "READING", "OTHER"]);
    const w = CATEGORIES.find((c) => c.key === "WELLNESS")!;
    const r = CATEGORIES.find((c) => c.key === "READING")!;
    const o = CATEGORIES.find((c) => c.key === "OTHER")!;
    expect([w.rate, w.budget, w.period]).toEqual([0.9, 5000, "MONTH"]);
    expect([r.rate, r.budget, r.period]).toEqual([0.9, 2000, "MONTH"]);
    expect([o.rate, o.budget, o.period]).toEqual([1, null, "NONE"]);
  });

  it("pays 90% within the budget", () => {
    expect(claimableFor("WELLNESS", 1000, 0)).toMatchObject({ claimable: 900, cappedByBudget: false });
    expect(claimableFor("READING", 1500, 0)).toMatchObject({ claimable: 1350, cappedByBudget: false });
  });

  it("caps at what's left of the month", () => {
    // ₹4,000 already claimed this month: only ₹1,000 left of ₹5,000.
    expect(claimableFor("WELLNESS", 3000, 4000)).toMatchObject({ claimable: 1000, cappedByBudget: true, remainingBudget: 1000 });
    expect(claimableFor("READING", 5000, 0)).toMatchObject({ claimable: 2000, cappedByBudget: true });
  });

  it("pays Others in full with no cap", () => {
    expect(claimableFor("OTHER", 123456.78, 999999)).toMatchObject({ claimable: 123456.78, cappedByBudget: false, remainingBudget: null });
  });

  it("warns when a claim goes over the limit, and says how much is left", () => {
    const p = claimPreview("WELLNESS", 6000, 0);
    expect(p.claimable).toBe(5000);
    expect(p.warning).toMatch(/over your limit/i);
    expect(p.warning).toContain("₹5,000.00 left");
    expect(claimPreview("WELLNESS", 1000, 0).warning).toBeNull();
    expect(claimPreview("WELLNESS", 100, 5000).warning).toMatch(/used this month/i);
    expect(claimPreview("OTHER", 99999, 0).warning).toBeNull();
  });

  it("counts Reading per calendar month now", () => {
    const w = budgetWindow("READING", new Date(Date.UTC(2026, 11, 14)), new Date(Date.UTC(2025, 5, 3)))!;
    expect(w.start.toISOString().slice(0, 10)).toBe("2026-12-01");
    expect(w.end.toISOString().slice(0, 10)).toBe("2026-12-31");
  });

  it("still labels older categories", () => {
    expect(categoryLabel("AI_TOOLING")).toBe("AI tooling");
    expect(categoryLabel("PAYMENT")).toBe("Payment");
    expect(categoryLabel("WELLNESS")).toBe("Health and wellness");
  });
});

describe("razorpay", () => {
  it("maps payout statuses", () => {
    expect(fromRazorpay("processed")).toBe("PAID");
    expect(fromRazorpay("processing")).toBe("PROCESSING");
    expect(fromRazorpay("queued")).toBe("QUEUED");
    expect(fromRazorpay("pending")).toBe("QUEUED");
    expect(fromRazorpay("rejected")).toBe("FAILED");
    expect(fromRazorpay("failed")).toBe("FAILED");
    expect(fromRazorpay("reversed")).toBe("REVERSED");
  });

  it("counts in paise and keeps narrations within Razorpay's rules", () => {
    expect(toPaise(1234.56)).toBe(123456);
    expect(toPaise(0.1 + 0.2)).toBe(30);
    expect(narration("Aydus reimbursement: gym (Dec)!")).toBe("Aydus reimbursement gym Dec");
    expect(narration("x".repeat(50)).length).toBe(30);
  });

  it("accepts only correctly signed webhooks", () => {
    const body = JSON.stringify({ event: "payout.processed" });
    const sig = createHmac("sha256", "s3cret").update(body).digest("hex");
    expect(verifyWebhook(body, sig, "s3cret")).toBe(true);
    expect(verifyWebhook(body, sig, "other")).toBe(false);
    expect(verifyWebhook(body + " ", sig, "s3cret")).toBe(false);
    expect(verifyWebhook(body, null, "s3cret")).toBe(false);
    expect(verifyWebhook(body, sig, "")).toBe(false);
  });
});

describe("agreements", () => {
  const values = { full_name: "Priya Sharma", designation: "Video Editor" };

  it("fills fields and marks missing ones", () => {
    const blocks = fillTemplate("## 1. Role\nHi {{full_name}}, you join as {{designation}} on {{joining_date}}.", values);
    expect(blocks[0]).toMatchObject({ kind: "h2" });
    expect(filledText(blocks)).toBe("## 1. Role\n\nHi Priya Sharma, you join as Video Editor on [joining_date].");
    expect(missingFields(blocks)).toEqual(["joining_date"]);
  });

  it("puts the title first and keeps paragraphs apart", () => {
    const blocks = agreementBlocks("Offer", "One.\n\nTwo {{full_name}}.", values);
    expect(blocks.map((b) => b.kind)).toEqual(["h1", "p", "p"]);
    expect(filledText(blocks)).toBe("# Offer\n\nOne.\n\nTwo Priya Sharma.");
  });

  it("lists fields used once each", () => {
    expect(fieldsUsed("{{a}} {{ b }} {{a}}")).toEqual(["a", "b"]);
  });

  it("reads custom fields and values defensively", () => {
    expect(parseCustomFields('[{"label":"Monthly stipend"},{"key":"full_name","label":"Clash"},{"label":"Monthly stipend"}]'))
      .toEqual([{ key: "monthly_stipend", label: "Monthly stipend", kind: "text" }]);
    expect(parseCustomFields('[{"label":"CTC","kind":"amount"}]')).toEqual([{ key: "ctc", label: "CTC", kind: "amount" }]);
    expect(parseCustomFields("not json")).toEqual([]);
    expect(parseValues('{"monthly_stipend":"Rs 20,000","BAD KEY":"x","n":5}')).toEqual({ monthly_stipend: "Rs 20,000" });
    expect(fieldKey("Notice period (days)")).toBe("notice_period_days");
  });

  it("every default template only uses known fields, and fills completely", () => {
    for (const [type, t] of Object.entries(DEFAULT_TEMPLATES)) {
      const known = knownFieldKeys(t.customFields);
      for (const k of fieldsUsed(t.body)) expect(known.has(k), `${type}: ${k}`).toBe(true);
      const v = joinValues({
        name: "Priya Sharma", personalEmail: "Priya@Gmail.com", dateOfBirth: "2000-03-04", joinDate: "2027-01-05", pan: "abcps1234f",
        designation: "Video Editor", employmentType: type, signatoryName: "Sathya", signatoryTitle: "Founder",
        custom: Object.fromEntries(t.customFields.map((f) => [f.key, f.kind === "amount" ? "650000" : "x"])), customFields: t.customFields,
        aadhaar: "234567890123", permanentAddress: "12 MG Road,\nBengaluru 560001", workEmail: "priya.sharma@aydus.co",
        now: new Date(Date.UTC(2026, 11, 23, 6)),
      });
      expect(missingFields(agreementBlocks(t.title, t.body, v)), type).toEqual([]);
      expect(v.joining_date).toBe("5 January 2027");
      expect(v.pan_number).toBe("ABCPS1234F");
      expect(v.personal_email).toBe("priya@gmail.com");
      expect(v.agreement_date).toBe("23 December 2026");
    }
  });
});

describe("full-time employment agreement", () => {
  it("is the real Aydus agreement, with every blank a field", () => {
    const t = DEFAULT_TEMPLATES.FULL_TIME;
    expect(t.body).toContain("AYDUSAI TECHSOLUTIONS PRIVATE LIMITED");
    expect(t.body).not.toMatch(/<[^>]*>/);
    for (const n of ["1. DEFINITIONS", "5. WAGES", "14. TERMINATION", "16. MISCELLANEOUS"]) expect(t.body).toContain(`## ${n}`);
    expect(t.body).toContain("22. GOVERNING LAW AND JURISDICTION");
    const v = joinValues({
      name: "Priya Sharma", personalEmail: "p@gmail.com", dateOfBirth: "2000-03-04", joinDate: "2027-01-05", pan: "ABCPS1234F",
      designation: "Video Editor", employmentType: "FULL_TIME", signatoryName: "Eashan Shetty", signatoryTitle: "CEO",
      custom: { duties: "Edit videos", annual_compensation: "6,50,000", fixed_wages: "600000", variable_pay: "50000" }, customFields: t.customFields,
      aadhaar: "2345 6789 0123", permanentAddress: "12 MG Road, Bengaluru", workEmail: "priya.sharma@aydus.co", now: new Date(Date.UTC(2026, 11, 1, 6)),
    });
    const text = filledText(agreementBlocks(t.title, t.body, v));
    expect(text).toContain("on this 1st day of December 2026");
    expect(text).toContain("₹6,50,000/- (Rupees Six Lakh Fifty Thousand Only)");
    expect(text).toContain("₹50,000/- (Rupees Fifty Thousand Only)");
    expect(text).toContain("Aadhaar: 2345 6789 0123 and PAN: ABCPS1234F (hereinafter referred to as the “Employee”)");
    expect(text).toContain("(hereinafter referred to as the “Employer”)");
    expect(text).not.toContain("Employment Handbook");
    expect(text).toContain("Official Email ID: priya.sharma@aydus.co");
    expect(text).toContain("“Employee” shall mean Priya Sharma");
  });

  it("writes amounts in words, the Indian way", () => {
    expect(rupeesInWords(650000)).toBe("Rupees Six Lakh Fifty Thousand Only");
    expect(rupeesInWords(12500000)).toBe("Rupees One Crore Twenty Five Lakh Only");
    expect(rupeesInWords(1001.5)).toBe("Rupees One Thousand One and Fifty Paise Only");
    expect(parseAmount("₹6,50,000/-")).toBe(650000);
    expect(parseAmount("six lakh")).toBeNull();
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd"]);
  });
});

describe("rich agreement text", () => {
  it("reads the editor's document: headings, marks, lists, alignment, fields", () => {
    const doc = JSON.stringify({ type: "doc", content: [
      { type: "heading", attrs: { level: 2, textAlign: "center" }, content: [{ type: "text", text: "1. Role" }] },
      { type: "paragraph", content: [{ type: "text", text: "Hi " }, { type: "text", text: "{{full_name}}", marks: [{ type: "bold" }] }, { type: "hardBreak" }, { type: "text", text: "{{joining_date}}" }] },
      { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "One" }] }] }] },
      { type: "orderedList", attrs: { start: 3 }, content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Three" }] }] }] },
    ] });
    const blocks = fillTemplate(doc, { full_name: "Priya" });
    expect(blocks[0]).toMatchObject({ kind: "h2", align: "center" });
    expect(blocks[1].segments[1]).toMatchObject({ field: "full_name", value: "Priya", b: true });
    expect(blocks[2]).toMatchObject({ kind: "li", bullet: "•", depth: 1 });
    expect(blocks[3]).toMatchObject({ kind: "li", bullet: "3." });
    expect(missingFields(blocks)).toEqual(["joining_date"]);
    expect(fieldsUsed(doc)).toEqual(["full_name", "joining_date"]);
  });

  it("turns plain-text agreements into an editor document that reads the same", async () => {
    const { textToDoc } = await import("@/lib/agreements");
    const body = "## 1. Role\nHi {{full_name}}.\nSecond line.\n\nNext.";
    expect(filledText(fillTemplate(JSON.stringify(textToDoc(body)), { full_name: "A" }))).toBe(filledText(fillTemplate(body, { full_name: "A" })));
  });
});

describe("agreement pdf", () => {
  it("keeps text the standard fonts can draw", () => {
    expect(pdfSafe("₹20,000 a month — “ok”")).toBe("Rs. 20,000 a month — “ok”");
    expect(pdfSafe("Hi 😀 there")).toBe("Hi  there");
  });

  it("makes a PDF for a typed signature", async () => {
    const t = DEFAULT_TEMPLATES.INTERNSHIP;
    const blocks = agreementBlocks(t.title, t.body, { full_name: "Priya Sharma", monthly_stipend: "₹15,000" });
    const bytes = await agreementPdf({
      title: t.title, blocks, employee: { method: "TYPED", name: "Priya Sharma" },
      company: { name: "Aydus", signatory: "Sathya Bhargav", title: "Founder" },
      employeeSignedAt: "Signed 23 Dec 2026, 16:15 IST", reference: "v1-test",
    });
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe("%PDF-");
    expect(bytes.length).toBeGreaterThan(1500);
  });

  it("makes a formatted, signed PDF with a certificate page, and an unsigned copy", async () => {
    const doc = JSON.stringify({ type: "doc", content: [
      { type: "heading", attrs: { level: 2, textAlign: "center" }, content: [{ type: "text", text: "1. Terms" }] },
      { type: "paragraph", attrs: { textAlign: "justify" }, content: [{ type: "text", text: "Hello " }, { type: "text", text: "{{full_name}}", marks: [{ type: "bold" }] }, { type: "text", text: " and welcome to the team, this line is long enough to wrap and be justified across the page width.", marks: [{ type: "underline" }] }] },
      { type: "orderedList", attrs: { start: 1 }, content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "First", marks: [{ type: "italic" }, { type: "strike" }] }] }] }] },
      { type: "horizontalRule" },
    ] });
    const blocks = agreementBlocks("Offer", doc, { full_name: "Priya Sharma" });
    const signed = await agreementPdf({
      title: "Offer", blocks, employee: { method: "TYPED", name: "Priya Sharma" }, employeeSignedAt: "Signed 1 Jan 2027, 10:00 IST",
      company: { name: "Aydus", signatory: "Eashan", title: "CEO", mark: { typedName: "Eashan" }, signedAt: "Signed 1 Jan 2027, 09:00 IST" },
      certificate: [["Agreement", "Offer v1"], ["Fingerprint (SHA-256)", "a".repeat(64)]],
    });
    const plain = await agreementPdf({ title: "Offer", blocks, company: { name: "Aydus", signatory: "Eashan", title: "CEO" } });
    expect(Buffer.from(signed.slice(0, 5)).toString()).toBe("%PDF-");
    expect(signed.length).toBeGreaterThan(plain.length);
  });
});

describe("email sender", () => {
  it("always shows Aydus, keeping the configured address", async () => {
    const { mailFrom } = await import("@/lib/mail-from");
    expect(mailFrom("Aydus Time Off <notifications@aydus.co>")).toBe("Aydus <notifications@aydus.co>");
    expect(mailFrom("notifications@aydus.co")).toBe("Aydus <notifications@aydus.co>");
    expect(mailFrom(undefined)).toBe("Aydus <no-reply@aydus.co>");
  });
});

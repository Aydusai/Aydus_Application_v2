import { describe, it, expect } from "vitest";
import { createHmac } from "crypto";
import { verifyAshbySignature, parseAshbyEvent, ashbyIntent, ashbyDate } from "@/lib/ashby";

const SECRET = "test-secret";
const sign = (raw: string, secret = SECRET) => `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;

const hire = {
  action: "candidateHire",
  data: {
    application: {
      id: "app-1",
      status: "Hired",
      candidate: {
        id: "cand-1",
        name: "Riya Sharma",
        primaryEmailAddress: { value: "riya@work.example", type: "Work", isPrimary: true },
        emailAddresses: [{ value: "Riya@Gmail.com", type: "Personal", isPrimary: false }],
        primaryPhoneNumber: { value: "+91 98765 43210", type: "Mobile", isPrimary: true },
      },
      job: { id: "job-1", title: "Distribution Strategist", departmentId: "dep-1", locationId: "loc-1" },
    },
    offer: { id: "off-1", applicationId: "app-1", acceptanceStatus: "Accepted", latestVersion: { startDate: "2027-02-01", salary: { currencyCode: "INR", value: 600000 } } },
  },
};

describe("verifyAshbySignature", () => {
  const raw = JSON.stringify(hire);
  it("accepts Ashby's signature over the raw body", () => {
    expect(verifyAshbySignature(raw, sign(raw), SECRET)).toBe(true);
  });
  it("refuses a wrong secret, a changed body, a missing header, or no secret set", () => {
    expect(verifyAshbySignature(raw, sign(raw, "other"), SECRET)).toBe(false);
    expect(verifyAshbySignature(raw + " ", sign(raw), SECRET)).toBe(false);
    expect(verifyAshbySignature(raw, null, SECRET)).toBe(false);
    expect(verifyAshbySignature(raw, sign(raw), undefined)).toBe(false);
    expect(verifyAshbySignature(raw, "sha256=nothex", SECRET)).toBe(false);
  });
});

describe("parseAshbyEvent", () => {
  it("reads the person, job and start date from a hire", () => {
    const { action, fields } = parseAshbyEvent(hire);
    expect(action).toBe("candidateHire");
    expect(fields).toMatchObject({
      applicationId: "app-1", candidateId: "cand-1", offerId: "off-1", name: "Riya Sharma",
      email: "riya@gmail.com", phone: "+91 98765 43210", jobTitle: "Distribution Strategist", departmentId: "dep-1", acceptance: "Accepted",
    });
    expect(fields.startDate?.toISOString()).toBe("2027-02-01T00:00:00.000Z");
  });
  it("reads an offer update that carries only the offer", () => {
    const { fields } = parseAshbyEvent({ action: "offerUpdate", data: { offer: { id: "off-1", applicationId: "app-1", acceptanceStatus: "Declined", latestVersion: { startDate: "2027-02-01T00:00:00.000Z" } } } });
    expect(fields).toMatchObject({ applicationId: "app-1", name: null, email: null, acceptance: "Declined" });
    expect(fields.startDate?.toISOString()).toBe("2027-02-01T00:00:00.000Z");
  });
  it("copes with junk", () => {
    expect(parseAshbyEvent(null).fields.applicationId).toBeNull();
    expect(parseAshbyEvent({ action: "ping", data: { webhookActionType: "ping" } }).action).toBe("ping");
  });
});

describe("ashbyIntent", () => {
  const f = (acceptance: string | null) => ({ ...parseAshbyEvent(hire).fields, acceptance: acceptance as never });
  it("hire and accepted offers make the card", () => {
    expect(ashbyIntent("candidateHire", f(null))).toBe("accept");
    expect(ashbyIntent("offerUpdate", f("Accepted"))).toBe("accept");
  });
  it("declined, cancelled and deleted offers cancel it", () => {
    expect(ashbyIntent("offerUpdate", f("Declined"))).toBe("cancel");
    expect(ashbyIntent("offerUpdate", f("Cancelled"))).toBe("cancel");
    expect(ashbyIntent("offerDelete", f(null))).toBe("cancel");
  });
  it("other offer changes only update, and other events are ignored", () => {
    expect(ashbyIntent("offerUpdate", f("Pending"))).toBe("update");
    expect(ashbyIntent("interviewScheduleCreate", f(null))).toBe("ignore");
    expect(ashbyIntent("candidateHire", { ...f(null), applicationId: null })).toBe("ignore");
  });
});

describe("ashbyDate", () => {
  it("keeps the calendar day whatever the format", () => {
    expect(ashbyDate("2027-02-01")?.toISOString()).toBe("2027-02-01T00:00:00.000Z");
    expect(ashbyDate("2027-02-01T18:30:00.000Z")?.toISOString()).toBe("2027-02-01T00:00:00.000Z");
    expect(ashbyDate("soon")).toBeNull();
    expect(ashbyDate(undefined)).toBeNull();
  });
});

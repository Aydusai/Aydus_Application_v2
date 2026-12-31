import { createHmac, timingSafeEqual } from "crypto";

/**
 * Ashby (our hiring tool) tells the portal when an offer is accepted, so the
 * person shows up under Administration › Joining. Docs: https://developers.ashbyhq.com
 *
 * Nothing here runs until the keys exist. They are never typed into the portal:
 * they live in AWS Secrets Manager and reach the app as environment variables:
 *
 *   ASHBY_WEBHOOK_SECRET  the secret token set on the webhooks in Ashby
 *                         (Admin › Integrations › Webhooks, URL: <portal>/api/ashby/webhook,
 *                         types: offerUpdate, candidateHire, offerDelete)
 *   ASHBY_API_KEY         optional: an Ashby API key (candidatesRead, offersRead,
 *                         jobsRead, organizationRead). Fills in details a webhook
 *                         leaves out (the candidate on an offer update, department names).
 *
 * This file is pure apart from askAshby (no database), so it can be tested.
 */

const API = "https://api.ashbyhq.com";

export function ashbySetup(): { webhook: boolean; api: boolean } {
  return { webhook: !!process.env.ASHBY_WEBHOOK_SECRET?.trim(), api: !!process.env.ASHBY_API_KEY?.trim() };
}

/** Ashby signs the raw body: header "Ashby-Signature: sha256=<hex HMAC-SHA256 with the secret>". */
export function verifyAshbySignature(raw: string, header: string | null, secret: string | undefined): boolean {
  const key = secret?.trim();
  if (!key || !header) return false;
  const got = header.trim().replace(/^sha256=/i, "");
  if (!/^[0-9a-f]{64}$/i.test(got)) return false;
  const want = createHmac("sha256", key).update(raw, "utf8").digest("hex");
  return timingSafeEqual(Buffer.from(want, "hex"), Buffer.from(got.toLowerCase(), "hex"));
}

export type AshbyAcceptance = "Accepted" | "Declined" | "Pending" | "Created" | "Cancelled" | null;

export type AshbyHireFields = {
  applicationId: string | null;
  candidateId: string | null;
  offerId: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  jobTitle: string | null;
  departmentId: string | null;
  /** UTC midnight of the offer's start date. */
  startDate: Date | null;
  acceptance: AshbyAcceptance;
};

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** "2026-05-01" or "2026-05-01T00:00:00.000Z" → that calendar day at UTC midnight. */
export function ashbyDate(v: unknown): Date | null {
  const s = str(v);
  const m = s?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return isNaN(d.getTime()) ? null : d;
}

/** The candidate's email, a personal one first. */
function pickEmail(c: Obj | null): string | null {
  if (!c) return null;
  const all = [obj(c.primaryEmailAddress), ...(Array.isArray(c.emailAddresses) ? c.emailAddresses.map(obj) : [])].filter((e): e is Obj => !!e && !!str(e.value));
  const personal = all.find((e) => e.type === "Personal");
  return (str((personal ?? all[0])?.value) ?? null)?.toLowerCase() ?? null;
}

/**
 * What a webhook says about the hire. candidateHire carries the application
 * (candidate, job) and the accepted offer; offer events carry the offer only,
 * with its applicationId.
 */
export function parseAshbyEvent(body: unknown): { action: string; fields: AshbyHireFields } {
  const b = obj(body) ?? {};
  const action = str(b.action) ?? "";
  const data = obj(b.data) ?? {};
  const app = obj(data.application);
  const offer = obj(data.offer) ?? (action.startsWith("offer") ? data : null);
  const cand = obj(app?.candidate);
  const job = obj(app?.job);
  const latest = obj(offer?.latestVersion);
  const phone = obj(cand?.primaryPhoneNumber);
  const acc = str(offer?.acceptanceStatus);
  return {
    action,
    fields: {
      applicationId: str(app?.id) ?? str(offer?.applicationId),
      candidateId: str(cand?.id),
      offerId: str(offer?.id),
      name: str(cand?.name),
      email: pickEmail(cand),
      phone: str(phone?.value),
      jobTitle: str(job?.title),
      departmentId: str(job?.departmentId),
      startDate: ashbyDate(latest?.startDate),
      acceptance: acc && ["Accepted", "Declined", "Pending", "Created", "Cancelled"].includes(acc) ? (acc as AshbyAcceptance) : null,
    },
  };
}

/** What an event means for the person's Joining card. */
export function ashbyIntent(action: string, f: AshbyHireFields): "accept" | "cancel" | "update" | "ignore" {
  if (!f.applicationId) return "ignore";
  if (action === "candidateHire") return "accept";
  if (action === "offerDelete") return "cancel";
  if (action === "offerCreate" || action === "offerUpdate") {
    if (f.acceptance === "Accepted") return "accept";
    if (f.acceptance === "Declined" || f.acceptance === "Cancelled") return "cancel";
    return "update";
  }
  return "ignore";
}

/** One Ashby API call (POST, JSON, the key as the Basic-auth username). Null when there's no key or it fails. */
export async function askAshby(endpoint: string, body: Obj): Promise<Obj | null> {
  const key = process.env.ASHBY_API_KEY?.trim();
  if (!key) return null;
  try {
    const res = await fetch(`${API}/${endpoint}`, {
      method: "POST",
      headers: { Authorization: `Basic ${Buffer.from(`${key}:`).toString("base64")}`, "Content-Type": "application/json", Accept: "application/json; version=1" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    const json = obj(await res.json().catch(() => null));
    if (!res.ok || json?.success === false) { console.error(`[ashby] ${endpoint} failed:`, res.status, json?.errors ?? ""); return null; }
    return obj(json?.results);
  } catch (err) {
    console.error(`[ashby] ${endpoint} failed:`, err);
    return null;
  }
}

/** Fills what the webhook left out from the API (when a key is set): the candidate and job, and the department's name. */
export async function completeFromApi(f: AshbyHireFields): Promise<AshbyHireFields & { department: string | null }> {
  let out = { ...f };
  if (f.applicationId && (!f.name || !f.email || !f.jobTitle)) {
    const app = await askAshby("application.info", { applicationId: f.applicationId });
    if (app) {
      const parsed = parseAshbyEvent({ action: "candidateHire", data: { application: app } }).fields;
      out = {
        ...out,
        candidateId: out.candidateId ?? parsed.candidateId, name: out.name ?? parsed.name, email: out.email ?? parsed.email,
        phone: out.phone ?? parsed.phone, jobTitle: out.jobTitle ?? parsed.jobTitle, departmentId: out.departmentId ?? parsed.departmentId,
      };
    }
  }
  const dept = out.departmentId ? await askAshby("department.info", { departmentId: out.departmentId }) : null;
  return { ...out, department: str(dept?.name) };
}

// Checks an IFSC against the public bank-branch register (Razorpay's free
// IFSC service, no key needed). Only the IFSC code - a public branch code,
// nothing personal - is sent. If the service can't be reached the check is
// skipped ("unknown") rather than blocking a new hire's form.

export type IfscResult =
  | { status: "ok"; bank: string; branch: string }
  | { status: "notfound" }
  | { status: "unknown" };

const cache = new Map<string, IfscResult>();

export async function lookupIfsc(raw: string): Promise<IfscResult> {
  const ifsc = raw.replace(/\s/g, "").toUpperCase();
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) return { status: "notfound" };
  const hit = cache.get(ifsc);
  if (hit) return hit;
  try {
    const res = await fetch(`https://ifsc.razorpay.com/${ifsc}`, { signal: AbortSignal.timeout(5000), cache: "no-store" });
    let out: IfscResult;
    if (res.status === 404) out = { status: "notfound" };
    else if (!res.ok) return { status: "unknown" };
    else {
      const j = (await res.json()) as { BANK?: string; BRANCH?: string };
      out = { status: "ok", bank: String(j.BANK ?? "").trim(), branch: String(j.BRANCH ?? "").trim() };
    }
    cache.set(ifsc, out);
    return out;
  } catch {
    return { status: "unknown" };
  }
}

/**
 * Who emails come from. Always shown as the company ("Aydus"); MAIL_FROM only
 * supplies the address, so an old display name in it ("Aydus Time Off") no
 * longer shows on every email.
 */
export function mailFrom(raw = process.env.MAIL_FROM, company = process.env.COMPANY_NAME || "Aydus"): string {
  const address = (raw?.match(/<([^>]+)>/)?.[1] ?? raw ?? "").trim() || "no-reply@aydus.co";
  return `${company} <${address}>`;
}

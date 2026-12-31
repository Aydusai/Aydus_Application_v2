// The shared Aydus admin login (admin@aydus.co, "Aydus Admin") isn't a person:
// leave it out of people lists. Matched however its email or name is cased or spaced.
const SHARED_EMAILS = ["admin@aydus.co"];
const SHARED_NAMES = ["aydus admin"];

export function isSharedLogin(p: { email?: string | null; name?: string | null }): boolean {
  const email = (p.email ?? "").trim().toLowerCase();
  const name = (p.name ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  return SHARED_EMAILS.includes(email) || SHARED_NAMES.includes(name);
}

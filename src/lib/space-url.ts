/** Where a space lives: /campaigns/<slug> or /divisions/<slug>, or the id link until it has a slug. */
export function spaceHref(c: { id: string; slug?: string | null; kind: string }): string {
  if (!c.slug) return `/sheets?c=${c.id}`;
  return `/${c.kind === "CAMPAIGN" ? "campaigns" : "divisions"}/${c.slug}`;
}

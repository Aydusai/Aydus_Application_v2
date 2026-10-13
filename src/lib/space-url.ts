/**
 * Where a project (space) lives: /<slug>, like a person's Board - or the id
 * link until it has a slug. The older /projects/<slug>, /campaigns/<slug> and
 * /divisions/<slug> links forward here.
 */
export function spaceHref(c: { id: string; slug?: string | null; kind?: string }): string {
  if (!c.slug) return `/sheets?c=${c.id}`;
  return `/${c.slug}`;
}

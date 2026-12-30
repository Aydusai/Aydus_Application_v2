/**
 * The one list of roles, shared by Administration > Apps and roles and the
 * Role dropdown (RolePicker) so they always agree. Pure: no database here
 * (queries.ts loads the rows), so it can be tested and reused.
 */

/** "  Video   editor " → "video editor": how designations are matched to job roles. */
export const roleKey = (s: string | null | undefined) => (s ?? "").trim().replace(/\s+/g, " ").toLowerCase();
const tidy = (s: string) => s.trim().replace(/\s+/g, " ");

export type RoleRow<P> = {
  designation: string;
  jobRoleId: string | null;
  isDefault: boolean;
  people: number;
  members: P[];
  apps: { appId: string; level: string }[];
  /** Open joining links made out for this role (the person hasn't joined yet). */
  joining: number;
  /** On the list by default: see isRoleShown. */
  shown: boolean;
};

/**
 * A role is on the list when someone has it, it gives apps, or an open joining
 * link is for it. The built-in default role (the fallback for people with no
 * role) never is. Everything else is "unused": kept, and reachable on Apps and
 * roles under "Show unused roles", but not offered in the Role dropdown.
 * A role typed with "+ New role…" is created when the person (or their joining
 * link) is saved, so it counts straight away.
 */
export function isRoleShown(r: { isDefault: boolean; people: number; apps: unknown[]; joining: number }): boolean {
  return !r.isDefault && (r.people > 0 || r.apps.length > 0 || r.joining > 0);
}

/**
 * One row per role: every job role, plus every designation someone has or an
 * open joining link carries, merged by name (case and spaces ignored).
 */
export function buildRoleRows<P>(input: {
  people: { designation: string | null; person: P }[];
  jobRoles: { id: string; name: string; isDefault: boolean; apps: { appId: string; level: string }[] }[];
  joiningDesignations: (string | null)[];
}): RoleRow<P>[] {
  const rows = new Map<string, RoleRow<P>>();
  const blank = (designation: string): RoleRow<P> => ({ designation, jobRoleId: null, isDefault: false, people: 0, members: [], apps: [], joining: 0, shown: false });
  for (const p of input.people) {
    const key = roleKey(p.designation);
    if (!key) continue;
    const row = rows.get(key) ?? blank(tidy(p.designation!));
    row.people++;
    row.members.push(p.person);
    rows.set(key, row);
  }
  for (const r of input.jobRoles) {
    const key = roleKey(r.name);
    if (!key) continue;
    const row = rows.get(key);
    if (row) { row.jobRoleId = r.id; row.isDefault = r.isDefault; row.apps = r.apps; }
    else rows.set(key, { ...blank(r.name), jobRoleId: r.id, isDefault: r.isDefault, apps: r.apps });
  }
  for (const d of input.joiningDesignations) {
    const key = roleKey(d);
    if (!key) continue;
    const row = rows.get(key) ?? blank(tidy(d!));
    row.joining++;
    rows.set(key, row);
  }
  const out = [...rows.values()];
  for (const r of out) r.shown = isRoleShown(r);
  return out.sort((a, b) => a.designation.localeCompare(b.designation));
}

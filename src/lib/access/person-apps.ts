/**
 * One person's apps: their role's default apps, changed just for them
 * (Administration > Apps and roles > Edit role). Pure, so the onboarding plan,
 * the person's Access page and Apps and roles all agree and it can be tested.
 *
 *   person's apps = role apps
 *                   minus every app with an include = false override
 *                   plus every app with an include = true override
 *
 * An include = true override on an app the role already gives sets the level
 * for that person; the app still counts as coming from the role.
 */

export type RoleAppLike = { appId: string; level: string; params?: string };
export type AppOverride = { appId: string; include: boolean; level: string };
export type PersonApp = { appId: string; level: string; params: string; source: "role" | "person" };

export function mergePersonApps(roleApps: RoleAppLike[], overrides: AppOverride[]): PersonApp[] {
  const removed = new Set(overrides.filter((o) => !o.include).map((o) => o.appId));
  const added = new Map(overrides.filter((o) => o.include).map((o) => [o.appId, o]));
  const out: PersonApp[] = [];
  const seen = new Set<string>();
  for (const r of roleApps) {
    if (seen.has(r.appId)) continue;
    seen.add(r.appId);
    const add = added.get(r.appId);
    // A removal wins over a stray include for the same app (there can only be
    // one row per person and app, so this is belt and braces).
    if (removed.has(r.appId) && !add) continue;
    out.push({ appId: r.appId, level: add?.level ?? r.level, params: r.params ?? "{}", source: "role" });
  }
  for (const o of added.values()) {
    if (seen.has(o.appId)) continue;
    seen.add(o.appId);
    out.push({ appId: o.appId, level: o.level, params: "{}", source: "person" });
  }
  return out;
}

/**
 * The overrides worth keeping for a person in a role: an extra app only when
 * the role doesn't already give it, and a removal only for an app the role
 * gives. Anything else changes nothing, so it's dropped.
 */
export function tidyOverrides(roleAppIds: Iterable<string>, overrides: AppOverride[]): AppOverride[] {
  const role = new Set(roleAppIds);
  const seen = new Set<string>();
  return overrides.filter((o) => {
    if (seen.has(o.appId)) return false;
    seen.add(o.appId);
    return o.include ? !role.has(o.appId) : role.has(o.appId);
  });
}

// The roles and their apps from the onboarding tools design (shared by
// Sathya on 23 Dec; asked for by Anuj on 29 Dec). For each role: create it
// if it doesn't exist (matched without case), then give it exactly these
// apps at these levels. Gives nobody access by itself: onboarding uses it for
// new joiners. Apps that are switched off stay mapped but aren't handed out.
import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();

const ROLES: { name: string; apps: [string, string?][] }[] = [
  { name: "Account Manager", apps: [["Google Workspace"], ["Sephora"], ["Amazon.com"]] },
  { name: "Content Writer", apps: [["Google Workspace"], ["Campaign tools"], ["vidIQ"]] },
  { name: "Video Editor", apps: [["Google Workspace"], ["vidIQ"]] },
  { name: "Operations Manager", apps: [["Google Workspace", "admin"], ["RazorpayX", "admin"], ["GoDaddy"]] },
  { name: "Talent Lead", apps: [["Google Workspace"]] },
];

const keyOf = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "role";

async function main() {
  const apps = await db.accessApp.findMany({ select: { id: true, name: true, levels: true, enabled: true } });
  const roles = await db.jobRole.findMany({ select: { id: true, key: true, name: true } });
  for (const r of ROLES) {
    const wanted: { appId: string; level: string; name: string }[] = [];
    for (const [appName, lvl] of r.apps) {
      const app = apps.find((a) => keyOf(a.name) === keyOf(appName));
      if (!app) { console.log(`SKIPPED ${appName} for ${r.name}: no such app`); continue; }
      const levels = app.levels.split(",").map((l) => l.trim()).filter(Boolean);
      const level = lvl && levels.includes(lvl) ? lvl : levels[0] ?? "member";
      if (lvl && level !== lvl) console.log(`NOTE ${app.name} has no "${lvl}" level (has ${levels.join(", ")}); used ${level}`);
      wanted.push({ appId: app.id, level, name: `${app.name}${level !== (levels[0] ?? "member") ? ` (${level})` : ""}${app.enabled ? "" : " [off]"}` });
    }
    let role = roles.find((x) => keyOf(x.name) === keyOf(r.name));
    if (!role) {
      let key = slug(r.name);
      for (let i = 2; roles.some((x) => x.key === key); i++) key = `${slug(r.name)}-${i}`;
      role = await db.jobRole.create({ data: { key, name: r.name }, select: { id: true, key: true, name: true } });
      roles.push(role);
      console.log(`CREATED role ${r.name}`);
    }
    const id = role.id;
    await db.$transaction([
      db.jobRoleApp.deleteMany({ where: { jobRoleId: id, appId: { notIn: wanted.map((w) => w.appId) } } }),
      ...wanted.map((w) => db.jobRoleApp.upsert({
        where: { jobRoleId_appId: { jobRoleId: id, appId: w.appId } },
        create: { jobRoleId: id, appId: w.appId, level: w.level, params: "{}" },
        update: { level: w.level },
      })),
    ]);
    await db.auditLog.create({ data: { actorId: null, actorEmail: "db-task", action: "access.role_apps_set", target: role.key, meta: JSON.stringify({ role: role.name, apps: wanted.map((w) => w.name) }) } });
    console.log(`${role.name}: ${wanted.map((w) => w.name).join(", ")}`);
  }
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => db.$disconnect());

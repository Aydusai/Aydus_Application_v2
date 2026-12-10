/**
 * Sandbox data for the Access module: job roles (PDF §10.4 template), a tool
 * catalog wired to the simulator, the role matrix, and five fake hires.
 * Test DB only. Re-runnable (upserts by key / email).
 *
 *   $env:DATABASE_URL=...; $env:DATABASE_URL_UNPOOLED=...; $env:EXPECTED_DB_HOST=...; npx tsx scripts/access/seed-sandbox.ts
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function assertTarget() {
  const expected = (process.env.EXPECTED_DB_HOST || "").trim().toLowerCase();
  const host = new URL(process.env.DATABASE_URL || "postgres://missing").hostname.toLowerCase();
  if (!expected || host !== expected || !host.endsWith(".rds.amazonaws.com")) {
    throw new Error("Refusing: DATABASE_URL must be the ayd-sft-test RDS host (EXPECTED_DB_HOST).");
  }
}

const ROLES = [
  { key: "employee", name: "Employee (default)", description: "What everyone gets.", isDefault: true, sortOrder: 0 },
  { key: "talent-lead", name: "Talent lead", description: "People team lead: payroll admin, Talent collection.", isDefault: false, sortOrder: 1 },
  { key: "content-team", name: "Content team", description: "Content and campaign tools.", isDefault: false, sortOrder: 2 },
  { key: "manager", name: "Manager", description: "Team managers. To fill in with Mathew.", isDefault: false, sortOrder: 3 },
];

const APPS = [
  // Real connector, live-tested on the deployed AWS app against this same database.
  // Do not revert to "mock" - re-running this script must not silently undo that setup again.
  { key: "google-workspace", name: "Google Workspace", category: "Identity", tier: "A", connector: "google_workspace", identity: true, levels: "member", config: {}, ownerEmail: "it@aydus.test", sortOrder: 0 },
  // Disabled 2026-11-15 (Anuj's call): none of these are wired to anything real yet.
  // Re-enable once there's an actual connector for each - don't just flip them back on blind.
  { key: "google-groups", name: "Google Groups", category: "Identity", tier: "A", connector: "mock", identity: false, enabled: false, levels: "member", config: {}, ownerEmail: "it@aydus.test", sortOrder: 1 },
  { key: "slack", name: "Slack", category: "Communication", tier: "A", connector: "mock", identity: false, enabled: false, levels: "member,admin", config: { mockFlaky: true }, ownerEmail: "it@aydus.test", sortOrder: 2 },
  { key: "notion", name: "Notion", category: "Docs", tier: "A", connector: "mock", identity: false, enabled: false, levels: "member,admin", config: {}, ownerEmail: "it@aydus.test", sortOrder: 3 },
  { key: "razorpayx", name: "RazorpayX", category: "Finance", tier: "C", connector: "manual", identity: false, enabled: false, levels: "self_service,admin", config: {}, ownerEmail: "finance@aydus.test", sortOrder: 4 },
  // Leftover from before Bitwarden was split into one catalog row per real tool - superseded, not real.
  { key: "bitwarden", name: "Bitwarden", category: "Security", tier: "B", connector: "mock", identity: false, enabled: false, levels: "member", config: {}, ownerEmail: "it@aydus.test", sortOrder: 5 },
  { key: "campaign-tools", name: "Campaign tools", category: "Content", tier: "C", connector: "manual", identity: false, enabled: false, levels: "member", config: {}, ownerEmail: "content-lead@aydus.test", sortOrder: 6 },

  // Disabled 2026-11-15: Anuj's confirmed Bitwarden list is only the 17 rows further down
  // (Proton VPN, GoDaddy, AWS, app.instantdm.com, simbye.com, Framer, Leegality, Tally Forms,
  // Ashby, railway.com, Papermark, Instantly, OutFlo, CLAY, app.inboxkit.com, Apify, Treg).
  // These older rows and the App1/App2 placeholders are kept (not deleted) but turned off so
  // they stop showing in onboarding - re-enable only if one of these turns out to be real.
  { key: "sephora", name: "Sephora", category: "Shared login", tier: "B", connector: "bitwarden", identity: false, enabled: false, levels: "member", config: { collections: ["sephora-shared"] }, ownerEmail: "it@aydus.test", sortOrder: 10 },
  { key: "amazon-com", name: "Amazon.com", category: "Shared login", tier: "B", connector: "bitwarden", identity: false, enabled: false, levels: "member", config: { collections: ["amazon-com-shared"] }, ownerEmail: "it@aydus.test", sortOrder: 11 },
  { key: "amazon-business", name: "Amazon Business", category: "Shared login", tier: "B", connector: "bitwarden", identity: false, enabled: false, levels: "member", config: { collections: ["amazon-business-shared"] }, ownerEmail: "it@aydus.test", sortOrder: 12, notes: "Prefer Amazon Business's own per-person user roles once confirmed; Bitwarden is the fallback." },
  { key: "godaddy", name: "GoDaddy", category: "Shared login", tier: "B", connector: "bitwarden", identity: false, levels: "member", config: { collections: ["348d4cf5-ace6-4f5f-a1fe-b50200ce0928"] }, ownerEmail: "it@aydus.test", sortOrder: 13, notes: "Prefer GoDaddy Delegate Access (named per-person login) once set up; Bitwarden is the fallback." },
  { key: "tello", name: "Tello", category: "Shared login", tier: "B", connector: "bitwarden", identity: false, enabled: false, levels: "member", config: { collections: ["tello-shared"] }, ownerEmail: "it@aydus.test", sortOrder: 14 },
  { key: "vidiq", name: "vidIQ", category: "Shared login", tier: "B", connector: "bitwarden", identity: false, enabled: false, levels: "member", config: { collections: ["vidiq-shared"] }, ownerEmail: "it@aydus.test", sortOrder: 15 },
  // "sideshift" the Bitwarden placeholder was removed here: SideShift turned out to be
  // sideshift.app (creator/campaign marketing), with its own real OAuth connector below —
  // not a shared-login tool at all. Don't re-add it under this key.
  { key: "superprofile", name: "superprofile.bio", category: "Shared login", tier: "B", connector: "bitwarden", identity: false, enabled: false, levels: "member", config: { collections: ["superprofile-shared"] }, ownerEmail: "it@aydus.test", sortOrder: 17 },
  { key: "proton-vpn", name: "Proton VPN", category: "Shared login", tier: "B", connector: "bitwarden", identity: false, levels: "member", config: { collections: ["cf585b58-753d-4396-b414-b50200cdec39"] }, ownerEmail: "it@aydus.test", sortOrder: 18, notes: "Run as one shared account today, not per-person SCIM. Real SCIM would need Proton VPN Professional ($9.99/user/mo, 2-seat min) and moving everyone off the shared login — a bigger call than a plan purchase, so Bitwarden is the right fit unless that migration is wanted later." },
  { key: "instagram", name: "Instagram", category: "Shared login", tier: "B", connector: "bitwarden", identity: false, enabled: false, levels: "member", config: { collections: ["instagram-shared"] }, ownerEmail: "it@aydus.test", sortOrder: 18, notes: "Prefer Meta Business Suite's per-person login once set up; Bitwarden is the fallback." },
  { key: "tiktok", name: "TikTok", category: "Shared login", tier: "B", connector: "bitwarden", identity: false, enabled: false, levels: "member", config: { collections: ["tiktok-shared"] }, ownerEmail: "it@aydus.test", sortOrder: 19, notes: "Prefer TikTok Business Center's per-person login once set up; Bitwarden is the fallback." },
  // Placeholders from 2026-11-13, still unresolved to a real tool name: rename once known.
  { key: "app1", name: "App 1 (placeholder)", category: "Shared login", tier: "B", connector: "bitwarden", identity: false, enabled: false, levels: "member", config: { collections: ["83b3e350-b69d-4888-8111-b50100e69bad"] }, ownerEmail: "it@aydus.test", sortOrder: 20, notes: "PLACEHOLDER - rename once the real tool is known. Collection id is the real app1-shared collection in the Aydus Bitwarden org." },
  { key: "app2", name: "App 2 (placeholder)", category: "Shared login", tier: "B", connector: "bitwarden", identity: false, enabled: false, levels: "member", config: { collections: ["5eda5346-2e5b-42c1-bb23-b50100e6ba59"] }, ownerEmail: "it@aydus.test", sortOrder: 21, notes: "PLACEHOLDER - rename once the real tool is known. Collection id is the real app2-shared collection in the Aydus Bitwarden org." },

  // Bitwarden-only tools from Anuj's 2026-11-13/14 list. Each gets its own collection so
  // checking one tool in onboarding never grants any of the others.
  { key: "aws", name: "AWS", category: "Shared login", tier: "B", connector: "bitwarden", identity: false, levels: "member", config: { collections: ["054237b8-0c86-427b-9c15-b50200ce3579"] }, ownerEmail: "it@aydus.test", sortOrder: 30 },
  { key: "simbye", name: "simbye.com", category: "Shared login", tier: "B", connector: "bitwarden", identity: false, levels: "member", config: { collections: ["0678e98e-5cd2-4efa-87c7-b50200ce4317"] }, ownerEmail: "it@aydus.test", sortOrder: 31 },
  { key: "framer", name: "Framer", category: "Shared login", tier: "B", connector: "bitwarden", identity: false, levels: "member", config: { collections: ["e1263766-0f19-4cf1-b78c-b50200ce55ba"] }, ownerEmail: "it@aydus.test", sortOrder: 32 },
  { key: "tally-forms", name: "Tally Forms", category: "Shared login", tier: "B", connector: "bitwarden", identity: false, levels: "member", config: { collections: ["bba10e30-f207-445d-811d-b50200ce873a"] }, ownerEmail: "it@aydus.test", sortOrder: 33 },
  { key: "ashby", name: "Ashby", category: "Shared login", tier: "B", connector: "bitwarden", identity: false, levels: "member", config: { collections: ["1c7ab3a1-2151-4ee6-9f04-b50200ce943b"] }, ownerEmail: "it@aydus.test", sortOrder: 34 },
  { key: "railway", name: "railway.com", category: "Shared login", tier: "B", connector: "bitwarden", identity: false, levels: "member", config: { collections: ["35057884-820c-49b5-b7a3-b50200cea12b"] }, ownerEmail: "it@aydus.test", sortOrder: 35 },
  { key: "papermark", name: "Papermark", category: "Shared login", tier: "B", connector: "bitwarden", identity: false, levels: "member", config: { collections: ["8581b566-4436-4dd9-8ce1-b50200ceaf33"] }, ownerEmail: "it@aydus.test", sortOrder: 36 },
  { key: "outflo", name: "OutFlo", category: "Shared login", tier: "B", connector: "bitwarden", identity: false, levels: "member", config: { collections: ["f1f35eb5-0d70-4f53-84ef-b50200cec8cd"] }, ownerEmail: "it@aydus.test", sortOrder: 37 },
  { key: "clay", name: "CLAY", category: "Shared login", tier: "B", connector: "bitwarden", identity: false, levels: "member", config: { collections: ["f45fc4f3-9693-4c84-8382-b50200ced551"] }, ownerEmail: "it@aydus.test", sortOrder: 38 },
  { key: "inboxkit", name: "app.inboxkit.com", category: "Shared login", tier: "B", connector: "bitwarden", identity: false, levels: "member", config: { collections: ["1928afe0-04e8-4f16-a658-b50200ceedf0"] }, ownerEmail: "it@aydus.test", sortOrder: 39 },
  { key: "apify", name: "Apify", category: "Shared login", tier: "B", connector: "bitwarden", identity: false, levels: "member", config: { collections: ["6d1324c7-01c9-458f-8dec-b50200cefa5e"] }, ownerEmail: "it@aydus.test", sortOrder: 40 },
  { key: "treg", name: "Treg", category: "Shared login", tier: "B", connector: "bitwarden", identity: false, levels: "member", config: { collections: ["ca546d08-dea3-4642-8409-b50200cf073c"] }, ownerEmail: "it@aydus.test", sortOrder: 41 },

  // Real admin-API tools confirmed against the current 27-tool list (2026-11-06).
  { key: "sideshift", name: "SideShift", category: "Marketing", tier: "B", connector: "sideshift", identity: false, levels: "employee,admin,owner", config: {}, ownerEmail: "content-lead@aydus.test", sortOrder: 20, notes: "sideshift.app, the creator/campaign marketing platform — not the crypto exchange of the same name. Real OAuth team API, no shared password." },

  // Switched from the real Instantly API connector to Bitwarden on 2026-11-15 (Anuj's call):
  // one shared login in the instantly-shared collection instead of per-person accounts.
  // instantlyConnector itself is untouched/still registered if this is reverted later.
  { key: "instantly", name: "Instantly", category: "Marketing", tier: "B", connector: "bitwarden", identity: false, levels: "member", config: { collections: ["f418e2dd-0426-4bcb-9a47-b50200cebc19"] }, ownerEmail: "content-lead@aydus.test", sortOrder: 23 },

  { key: "instantdm", name: "app.instantdm.com", category: "Marketing", tier: "B", connector: "bitwarden", identity: false, levels: "member", config: { collections: ["eae173e2-d68c-447b-9090-b50200ce10f9"] }, ownerEmail: "content-lead@aydus.test", sortOrder: 21 },
  { key: "leegality", name: "Leegality", category: "Documents", tier: "B", connector: "bitwarden", identity: false, levels: "member", config: { collections: ["6107c838-774f-40da-913b-b50200ce7806"] }, ownerEmail: "it@aydus.test", sortOrder: 22 },
  // Disabled 2026-11-15 (Anuj's call): no real provisioning API, didn't count as "connected."
  { key: "apollo", name: "Apollo", category: "Sales", tier: "B", connector: "google_login", identity: false, enabled: false, levels: "member", config: { signInUrl: "https://app.apollo.io/#/login" }, ownerEmail: "content-lead@aydus.test", sortOrder: 24, notes: "No provisioning API (read-only). Self-serve via \"Continue with Google\" — restrict it to @aydus.co once, in Apollo's own Settings → Users and teams → Security → Single sign on → Google. Offboarding needs no step: access dies when Google Workspace is suspended." },
];

type Cell = { level: string; params?: Record<string, unknown> };
const BASE: Record<string, Cell> = {
  "google-workspace": { level: "member" },
  "google-groups": { level: "member", params: { groups: ["all-staff@aydus.test"] } },
  slack: { level: "member", params: { channels: ["#general", "#announcements"] } },
  notion: { level: "member" },
  razorpayx: { level: "self_service" },
};
const MATRIX: Record<string, Record<string, Cell>> = {
  employee: BASE,
  "talent-lead": {
    ...BASE,
    "google-groups": { level: "member", params: { groups: ["all-staff@aydus.test", "people@aydus.test"] } },
    razorpayx: { level: "admin" },
    bitwarden: { level: "member", params: { collections: ["talent"] } },
  },
  "content-team": {
    ...BASE,
    "google-groups": { level: "member", params: { groups: ["all-staff@aydus.test", "content@aydus.test"] } },
    bitwarden: { level: "member", params: { collections: ["campaign-tools"] } },
    "campaign-tools": { level: "member" },
    sideshift: { level: "employee" },
  },
  // Notion fails for this role on purpose, to exercise Retry / Waive in QA.
  manager: { ...BASE, notion: { level: "member", params: { mockFail: "grant" } } },
};

const HIRES = [
  { name: "Priya Fakename", email: "priya.fakename@aydus.test", role: "talent-lead", checks: true },
  { name: "Rahul Sample", email: "rahul.sample@aydus.test", role: "content-team", checks: true },
  { name: "Aisha Demo", email: "aisha.demo@aydus.test", role: "employee", checks: true },
  { name: "Vikram Testcase", email: "vikram.testcase@aydus.test", role: "manager", checks: true },
  { name: "Neha Pending", email: "neha.pending@aydus.test", role: "employee", checks: false },
];

async function main() {
  assertTarget();
  const roleIds = new Map<string, string>();
  for (const r of ROLES) {
    const row = await prisma.jobRole.upsert({ where: { key: r.key }, create: r, update: { name: r.name, description: r.description, isDefault: r.isDefault, sortOrder: r.sortOrder } });
    roleIds.set(r.key, row.id);
  }
  const appIds = new Map<string, string>();
  for (const a of APPS) {
    const data = { ...a, config: JSON.stringify(a.config) };
    const row = await prisma.accessApp.upsert({ where: { key: a.key }, create: data, update: data });
    appIds.set(a.key, row.id);
  }
  for (const [roleKey, cells] of Object.entries(MATRIX)) {
    const jobRoleId = roleIds.get(roleKey)!;
    for (const [appKey, cell] of Object.entries(cells)) {
      const appId = appIds.get(appKey)!;
      const params = JSON.stringify(cell.params ?? {});
      await prisma.jobRoleApp.upsert({
        where: { jobRoleId_appId: { jobRoleId, appId } },
        create: { jobRoleId, appId, level: cell.level, params },
        update: { level: cell.level, params },
      });
    }
  }
  const employeeRole = await prisma.role.findUnique({ where: { name: "EMPLOYEE" }, select: { id: true } });
  if (!employeeRole) throw new Error("EMPLOYEE role missing - run the app's seed first.");
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() + 7);
  for (const h of HIRES) {
    const at = h.checks ? new Date() : null;
    const local = h.email.split("@")[0];
    await prisma.user.upsert({
      where: { email: h.email },
      create: {
        email: h.email, name: h.name, roleId: employeeRole.id, userType: "EMPLOYEE", employmentType: "FULL_TIME",
        status: "ACTIVE", joinDate: start, personalEmail: `${local}.personal@example.test`,
        jobRoleId: roleIds.get(h.role)!, backgroundCheckAt: at, agreementSignedAt: at,
      },
      update: { name: h.name, jobRoleId: roleIds.get(h.role)!, backgroundCheckAt: at, agreementSignedAt: at },
    });
  }
  console.log(JSON.stringify({ roles: ROLES.length, apps: APPS.length, hires: HIRES.length }));
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

// Apps and roles redesign (31 Dec 2026): the starting departments, and the
// website each known app's logo is read from. Additive only: departments are
// created if missing, and an app's domain is filled in only where it is empty.
import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();

const DEPARTMENTS = ["Talent", "Content", "Finance", "General"];
// Matched on the app's name, case and spaces ignored.
const DOMAINS: Record<string, string> = {
  googleworkspace: "google.com", google: "google.com", gmail: "google.com",
  slack: "slack.com", bitwarden: "bitwarden.com", razorpayx: "razorpay.com", razorpay: "razorpay.com",
  vidiq: "vidiq.com", canva: "canva.com", zohobooks: "zoho.com", zoho: "zoho.com", godaddy: "godaddy.com",
  frameio: "frame.io", protonvpn: "protonvpn.com", sideshift: "sideshift.app", leegality: "leegality.com",
  appinstantdmcom: "instantdm.com", instantdm: "instantdm.com", notion: "notion.so", figma: "figma.com",
  github: "github.com", hubspot: "hubspot.com", zoom: "zoom.us", trello: "trello.com", asana: "asana.com",
};
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

async function main() {
  let made = 0;
  for (const [i, name] of DEPARTMENTS.entries()) {
    const has = await db.department.findUnique({ where: { name } });
    if (!has) { await db.department.create({ data: { name, sortOrder: i * 10 } }); made++; }
  }
  const apps = await db.accessApp.findMany({ where: { domain: null }, select: { id: true, name: true } });
  const set: string[] = [];
  for (const a of apps) {
    const d = DOMAINS[norm(a.name)];
    if (d) { await db.accessApp.update({ where: { id: a.id }, data: { domain: d } }); set.push(`${a.name}=${d}`); }
  }
  console.log(`Departments created: ${made}. App logos set: ${set.length} (${set.join(", ")}). Without a logo: ${apps.length - set.length}.`);
}
main().catch((e) => { console.error(e); process.exit(1); }).finally(() => db.$disconnect());

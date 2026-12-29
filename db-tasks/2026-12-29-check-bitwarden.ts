// Read-only health check of the Bitwarden setup (asked for by Anuj on
// 2026-12-29, before real passwords go in). Changes nothing in the database
// or in Bitwarden: it only lists. Prints, for every app given through
// Bitwarden: whether it's on, which collection(s) it points at, whether those
// collections exist in the Bitwarden organization, who has it, and recent
// failed steps. Then the organization's collections that no app uses.
import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();

const api = (process.env.BITWARDEN_API_URL ?? "https://api.bitwarden.com").replace(/\/+$/, "");
const identity = (process.env.BITWARDEN_IDENTITY_URL ?? "https://identity.bitwarden.com").replace(/\/+$/, "");

async function bw(): Promise<{ collections: { id: string; externalId?: string | null }[]; members: { email?: string; status?: number; collections?: { id: string }[] }[] } | string> {
  if (!process.env.BITWARDEN_CLIENT_ID || !process.env.BITWARDEN_CLIENT_SECRET) return "BITWARDEN_CLIENT_ID / BITWARDEN_CLIENT_SECRET not set";
  const t = await fetch(`${identity}/connect/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", scope: "api.organization", client_id: process.env.BITWARDEN_CLIENT_ID, client_secret: process.env.BITWARDEN_CLIENT_SECRET }).toString(),
  });
  const tj = (await t.json().catch(() => null)) as { access_token?: string; error?: string } | null;
  if (!tj?.access_token) return `sign-in to Bitwarden failed: HTTP ${t.status} ${tj?.error ?? ""}`;
  const h = { Authorization: `Bearer ${tj.access_token}` };
  const c = await fetch(`${api}/public/collections`, { headers: h });
  if (!c.ok) return `list collections failed: HTTP ${c.status}`;
  const collections = ((await c.json()) as { data?: { id: string; externalId?: string | null }[] }).data ?? [];
  const m = await fetch(`${api}/public/members`, { headers: h });
  if (!m.ok) return `list members failed: HTTP ${m.status}`;
  const list = ((await m.json()) as { data?: { id: string; email?: string; status?: number }[] }).data ?? [];
  // The list call has no collections; read each member (read-only).
  const members = [];
  for (const x of list) {
    const r = await fetch(`${api}/public/members/${x.id}`, { headers: h });
    members.push(r.ok ? ((await r.json()) as { email?: string; status?: number; collections?: { id: string }[] }) : { email: x.email, status: x.status });
  }
  return { collections, members };
}

const idsOf = (raw: unknown): string[] =>
  Array.isArray(raw) ? raw.map((c) => (typeof c === "string" ? c : String((c as { id?: unknown })?.id ?? ""))).filter(Boolean) : [];

async function main() {
  console.log(`ACCESS_LIVE_CONNECTORS=${process.env.ACCESS_LIVE_CONNECTORS ?? "(unset)"}`);
  const org = await bw();
  if (typeof org === "string") console.log(`BITWARDEN: ${org}`);
  else console.log(`BITWARDEN: signed in. ${org.collections.length} collections, ${org.members.length} members (status 0 invited, 1 accepted, 2 confirmed).`);
  const known = typeof org === "string" ? null : new Set(org.collections.map((c) => c.id));

  const apps = await db.accessApp.findMany({
    where: { connector: "bitwarden" },
    orderBy: { sortOrder: "asc" },
    include: {
      roles: { include: { jobRole: { select: { name: true } } } },
      grants: { include: { user: { select: { email: true } } } },
    },
  });
  const used = new Set<string>();
  for (const a of apps) {
    let cfg: Record<string, unknown> = {};
    try { cfg = JSON.parse(a.config || "{}"); } catch { console.log(`  ${a.name}: config is not valid JSON`); }
    const ids = idsOf(cfg.collections);
    ids.forEach((i) => used.add(i));
    const roleIds = a.roles.flatMap((r) => { try { return idsOf(JSON.parse(r.params || "{}").collections); } catch { return []; } });
    const col = ids.length === 0 ? "NO COLLECTION SET" : ids.map((i) => `${i.slice(0, 8)}…${known ? (known.has(i) ? " ok" : " MISSING IN BITWARDEN") : ""}`).join(", ");
    console.log(`\n${a.name} [${a.key}] ${a.enabled ? "on" : "OFF"} · collection: ${col}${roleIds.length ? ` · role overrides: ${roleIds.length}` : ""}`);
    console.log(`  roles: ${a.roles.map((r) => r.jobRole.name).join(", ") || "none"}`);
    for (const g of a.grants) {
      const inBw = typeof org === "string" ? "" : (() => {
        const m = org.members.find((x) => x.email?.toLowerCase() === g.user.email.toLowerCase());
        if (!m) return " · not in Bitwarden org";
        const has = ids.every((i) => (m.collections ?? []).some((c) => c.id === i));
        return ` · member status ${m.status}${ids.length ? (has ? ", has the collection" : ", MISSING the collection") : ""}`;
      })();
      console.log(`  grant: ${g.user.email} ${g.status}${g.lastError ? ` (${g.lastError.slice(0, 120)})` : ""}${inBw}`);
    }
    const fails = await db.accessRunStep.findMany({ where: { appId: a.id, status: "FAILED" }, orderBy: { startedAt: "desc" }, take: 2, select: { error: true, message: true, startedAt: true } });
    for (const f of fails) console.log(`  failed step ${f.startedAt?.toISOString().slice(0, 10) ?? ""}: ${(f.error || f.message || "").slice(0, 160)}`);
  }
  if (typeof org !== "string") {
    const spare = org.collections.filter((c) => !used.has(c.id));
    console.log(`\nCollections in Bitwarden that no app points at (${spare.length}): ${spare.map((c) => `${c.id.slice(0, 8)}…${c.externalId ? ` (${c.externalId})` : ""}`).join(", ") || "none"}`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => db.$disconnect());

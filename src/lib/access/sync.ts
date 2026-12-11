// Record access people already have, so offboarding can take it away later.
// Read-only towards the tool: it lists the Google group's members and only
// writes the portal's own records (AccessGrant rows).
import { prisma } from "@/lib/prisma";
import { DIRECTORY, SCOPES, googleHeaders } from "./connectors/googleAuth";

export type SyncResult =
  | { ok: false; message: string }
  | { ok: true; recorded: string[]; alreadyTracked: number; notInPortal: string[] };

function groupsFromConfig(config: string): string[] {
  try {
    const raw = (JSON.parse(config) as { groups?: unknown }).groups;
    return Array.isArray(raw) ? raw.map(String).filter(Boolean) : [];
  } catch {
    return [];
  }
}

async function groupMemberEmails(group: string): Promise<string[]> {
  const h = await googleHeaders([SCOPES.member]);
  const out: string[] = [];
  let pageToken = "";
  for (let i = 0; i < 50; i++) {
    const url = `${DIRECTORY}/groups/${encodeURIComponent(group)}/members?maxResults=200${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
    const res = await fetch(url, { headers: h });
    const json = (await res.json().catch(() => null)) as { members?: { email?: string; type?: string }[]; nextPageToken?: string; error?: { message?: string } } | null;
    if (!res.ok) throw new Error(`${group}: ${json?.error?.message ?? `Google returned ${res.status}`}`);
    for (const m of json?.members ?? []) if (m.email && (m.type ?? "USER") === "USER") out.push(m.email.toLowerCase());
    if (!json?.nextPageToken) break;
    pageToken = json.nextPageToken;
  }
  return out;
}

/** Mark everyone already in a google_group app's groups as having that app. */
export async function syncGroupMembers(appId: string): Promise<SyncResult> {
  const app = await prisma.accessApp.findUnique({ where: { id: appId }, select: { id: true, connector: true, config: true, levels: true } });
  if (!app) return { ok: false, message: "App not found." };
  if (app.connector !== "google_group") return { ok: false, message: "Only Google Groups tools can be checked this way." };
  const groups = groupsFromConfig(app.config);
  if (groups.length === 0) return { ok: false, message: 'This tool has no groups set in its config.' };

  let emails: string[];
  try {
    const lists = await Promise.all(groups.map(groupMemberEmails));
    // Someone counts as having the tool when they're in every group it grants.
    emails = lists[0].filter((e) => lists.every((l) => l.includes(e)));
  } catch (e) {
    return { ok: false, message: `Couldn't read the group from Google: ${e instanceof Error ? e.message : String(e)}` };
  }

  const people = await prisma.user.findMany({
    where: { email: { in: emails, mode: "insensitive" } },
    select: { id: true, email: true, accessGrants: { where: { appId }, select: { status: true } } },
  });
  const known = new Set(people.map((p) => p.email.toLowerCase()));
  const level = app.levels.split(",")[0]?.trim() || "member";
  const recorded: string[] = [];
  let alreadyTracked = 0;
  for (const p of people) {
    if (p.accessGrants[0]?.status === "ACTIVE") { alreadyTracked++; continue; }
    await prisma.accessGrant.upsert({
      where: { userId_appId: { userId: p.id, appId } },
      create: { userId: p.id, appId, status: "ACTIVE", level, externalId: groups.join(","), grantedAt: new Date() },
      update: { status: "ACTIVE", externalId: groups.join(","), lastError: null, grantedAt: new Date(), revokedAt: null },
    });
    recorded.push(p.email);
  }
  return { ok: true, recorded, alreadyTracked, notInPortal: emails.filter((e) => !known.has(e)).sort() };
}

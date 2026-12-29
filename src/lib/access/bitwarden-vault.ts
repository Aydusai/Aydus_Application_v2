import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";

/**
 * Saving logins into Bitwarden from the portal.
 *
 * The organization API key (connectors/bitwarden.ts) can only manage members:
 * Bitwarden encrypts vault items and collection names, so creating them needs
 * a real account. This drives the official Bitwarden CLI (`bw`, installed in
 * the image) signed in as that account, with its personal API key and master
 * password from the "aydus-v2/bitwarden-vault" secret in AWS Secrets Manager:
 *   { "BW_CLIENTID": "user.…", "BW_CLIENTSECRET": "…", "BW_PASSWORD": "…" }
 * (BW_* environment variables override it, for local use.)
 *
 * Passwords are piped to the CLI on stdin, never put on a command line, never
 * stored in the database and never logged.
 */

type Creds = { clientId: string; clientSecret: string; password: string };
export type VaultCollection = { id: string; name: string };
export type VaultLogin = { itemId: string; name: string; username: string; url: string };
type Fail = { ok: false; message: string };

const SECRET = process.env.BITWARDEN_VAULT_SECRET || "aydus-v2/bitwarden-vault";
const BIN = process.env.BW_BIN || "bw";
const APPDATA = process.env.BITWARDENCLI_APPDATA_DIR || path.join(os.tmpdir(), "bw-cli");
// Bitwarden cloud region, from the same setting the member connector uses.
const SERVER = /bitwarden\.eu/i.test(process.env.BITWARDEN_API_URL ?? "") ? "https://vault.bitwarden.eu" : null;

let credsCache: { at: number; creds: Creds | null } | null = null;
async function creds(): Promise<Creds | null> {
  if (process.env.BW_CLIENTID && process.env.BW_CLIENTSECRET && process.env.BW_PASSWORD) {
    return { clientId: process.env.BW_CLIENTID, clientSecret: process.env.BW_CLIENTSECRET, password: process.env.BW_PASSWORD };
  }
  if (credsCache && Date.now() - credsCache.at < 5 * 60_000) return credsCache.creds;
  let found: Creds | null = null;
  try {
    const { SecretsManagerClient, GetSecretValueCommand } = await import("@aws-sdk/client-secrets-manager");
    const sm = new SecretsManagerClient({ region: process.env.AWS_REGION || process.env.S3_REGION || "ap-south-1" });
    const res = await sm.send(new GetSecretValueCommand({ SecretId: SECRET }));
    const j = JSON.parse(res.SecretString || "{}") as Record<string, string>;
    const c = { clientId: (j.BW_CLIENTID ?? "").trim(), clientSecret: (j.BW_CLIENTSECRET ?? "").trim(), password: j.BW_PASSWORD ?? "" };
    if (c.clientId.startsWith("user.") && c.clientSecret && c.password) found = c;
  } catch (e) {
    console.warn("[bitwarden-vault] no vault credentials:", (e as Error).name || "error");
  }
  credsCache = { at: Date.now(), creds: found };
  return found;
}

/** Runs one CLI command. Errors never include the input (it may hold a password). */
function bw(args: string[], c: Creds, opts: { session?: string; input?: string; timeoutMs?: number } = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    // BW_BIN may point at a .js file (tests use a stand-in CLI).
    const [cmd, argv] = BIN.endsWith(".js") ? [process.execPath, [BIN, ...args]] : [BIN, args];
    const child = spawn(cmd, argv, {
      env: {
        PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? os.tmpdir(), NODE_ENV: "production",
        BITWARDENCLI_APPDATA_DIR: APPDATA, BW_NOINTERACTION: "true",
        BW_CLIENTID: c.clientId, BW_CLIENTSECRET: c.clientSecret, BW_PASSWORD: c.password,
        ...(opts.session ? { BW_SESSION: opts.session } : {}),
      },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let out = "", err = "";
    const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error(`bw ${args[0]} timed out`)); }, opts.timeoutMs ?? 60_000);
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    child.on("error", (e) => { clearTimeout(timer); reject(new Error((e as NodeJS.ErrnoException).code === "ENOENT" ? "The Bitwarden CLI isn't installed on the server." : e.message)); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out.trim());
      else reject(new Error(`bw ${args[0]}: ${(err || out).trim().split("\n")[0].slice(0, 200) || `exit ${code}`}`));
    });
    child.stdin.end(opts.input ?? "");
  });
}
const encode = (o: unknown) => Buffer.from(JSON.stringify(o), "utf8").toString("base64");

// One CLI session at a time: it keeps its state in one folder.
let chain: Promise<unknown> = Promise.resolve();
function locked<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.catch(() => {});
  return next;
}

let session: string | null = null;
let syncedAt = 0;
let me: { email: string; orgId: string } | null = null;

/** Signs in and unlocks (once), syncs, and returns the session to use. */
async function ready(c: Creds): Promise<string> {
  const status = async () => JSON.parse(await bw(["status"], c, { session: session ?? undefined })) as { status?: string; userEmail?: string; serverUrl?: string | null };
  let st = await status();
  if (st.status === "unauthenticated") {
    if (SERVER) await bw(["config", "server", SERVER], c);
    await bw(["login", "--apikey"], c, { timeoutMs: 90_000 });
    st = await status();
  }
  if (st.status !== "unlocked" || !session) {
    session = await bw(["unlock", "--passwordenv", "BW_PASSWORD", "--raw"], c, { timeoutMs: 90_000 });
    if (!session) throw new Error("bw unlock: no session");
  }
  // Sync at most every 30s; creating always syncs first (see createSharedLogin).
  if (Date.now() - syncedAt > 30_000) { await bw(["sync"], c, { session }); syncedAt = Date.now(); }
  if (!me) {
    const orgs = JSON.parse(await bw(["list", "organizations"], c, { session })) as { id: string; name: string }[];
    // The organization the member connector manages ("organization.<id>"), else the only one.
    const want = (process.env.BITWARDEN_CLIENT_ID ?? "").replace(/^organization\./, "").toLowerCase();
    const org = orgs.find((o) => o.id.toLowerCase() === want) ?? (orgs.length === 1 ? orgs[0] : null);
    if (!org) throw new Error(orgs.length ? "That Bitwarden account is in more than one organization; couldn't tell which to use." : "That Bitwarden account isn't in an organization.");
    me = { email: st.userEmail ?? "", orgId: org.id };
  }
  return session;
}

/** Runs fn with a ready CLI; signs in again once if the session went stale. */
async function withVault<T>(fn: (s: string, c: Creds, orgId: string) => Promise<T>): Promise<T | Fail> {
  const c = await creds();
  if (!c) return { ok: false, message: "Saving logins to Bitwarden isn't set up yet: the Bitwarden account's details aren't in AWS." };
  return locked(async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const s = await ready(c);
        return await fn(s, c, me!.orgId);
      } catch (e) {
        const msg = (e as Error).message || "error";
        console.error("[bitwarden-vault]", msg);
        if (attempt === 0 && /not logged in|locked|session|invalid_grant|unauthorized|401/i.test(msg)) {
          session = null; me = null; syncedAt = 0;
          await bw(["logout"], c).catch(() => {});
          continue;
        }
        return { ok: false as const, message: /isn't installed/.test(msg) ? msg : `Bitwarden said: ${msg.replace(/^bw \w[\w-]*: /, "")}` };
      }
    }
    return { ok: false as const, message: "Couldn't sign in to Bitwarden." };
  });
}

/** Whether logins can be saved from the portal (credentials are in AWS). */
export async function vaultConfigured(): Promise<boolean> {
  return !!(await creds());
}

/** The organization's collections, by name. */
export async function listCollections(): Promise<{ ok: true; collections: VaultCollection[] } | Fail> {
  return withVault(async (s, c, orgId) => {
    const list = JSON.parse(await bw(["list", "org-collections", "--organizationid", orgId], c, { session: s })) as { id: string; name: string }[];
    return { ok: true as const, collections: list.map((x) => ({ id: x.id, name: x.name })).sort((a, b) => a.name.localeCompare(b.name)) };
  });
}

/**
 * A new collection named after the app, holding one login. Whoever is later
 * given the app is added to this collection by the member connector.
 */
export async function createSharedLogin(input: { appName: string; url: string; username: string; password: string; notes?: string }): Promise<{ ok: true; collection: VaultCollection; itemId: string } | Fail> {
  const name = input.appName.trim();
  return withVault(async (s, c, orgId) => {
    await bw(["sync"], c, { session: s }); syncedAt = Date.now();
    const existing = JSON.parse(await bw(["list", "org-collections", "--organizationid", orgId], c, { session: s })) as { id: string; name: string }[];
    if (existing.some((x) => x.name.trim().toLowerCase() === name.toLowerCase())) {
      return { ok: false as const, message: `Bitwarden already has a collection called "${name}". Pick it under "Already in Bitwarden", or use another name.` };
    }
    // Give this account manage rights on it, so it can add the login and edit it later.
    const members = JSON.parse(await bw(["list", "org-members", "--organizationid", orgId], c, { session: s }).catch(() => "[]")) as { id: string; email: string }[];
    const mine = members.find((m) => m.email?.toLowerCase() === me!.email.toLowerCase());
    const col = JSON.parse(await bw(["create", "org-collection", "--organizationid", orgId], c, {
      session: s,
      input: encode({ organizationId: orgId, name, externalId: null, groups: [], users: mine ? [{ id: mine.id, readOnly: false, hidePasswords: false, manage: true }] : [] }),
    })) as { id: string; name: string };
    await bw(["sync"], c, { session: s });
    const item = JSON.parse(await bw(["create", "item"], c, {
      session: s,
      input: encode({
        organizationId: orgId, collectionIds: [col.id], folderId: null, type: 1, name,
        notes: input.notes?.trim() || null, favorite: false, fields: [], reprompt: 0,
        login: { uris: input.url.trim() ? [{ match: null, uri: input.url.trim() }] : [], username: input.username, password: input.password, totp: null },
        secureNote: null, card: null, identity: null,
      }),
    })) as { id: string };
    return { ok: true as const, collection: { id: col.id, name: col.name || name }, itemId: item.id };
  });
}

/** The login saved for an app (never its password). */
export async function readSharedLogin(itemId: string): Promise<{ ok: true; login: VaultLogin } | Fail> {
  return withVault(async (s, c) => {
    const it = JSON.parse(await bw(["get", "item", itemId], c, { session: s })) as { id: string; name: string; login?: { username?: string | null; uris?: { uri?: string }[] } };
    return { ok: true as const, login: { itemId: it.id, name: it.name, username: it.login?.username ?? "", url: it.login?.uris?.[0]?.uri ?? "" } };
  });
}

/** Changes the saved login. A blank password keeps the current one. */
export async function updateSharedLogin(itemId: string, input: { url: string; username: string; password?: string }): Promise<{ ok: true } | Fail> {
  return withVault(async (s, c) => {
    const it = JSON.parse(await bw(["get", "item", itemId], c, { session: s })) as Record<string, unknown> & { login?: Record<string, unknown> };
    const login = { ...(it.login ?? {}), username: input.username, uris: input.url.trim() ? [{ match: null, uri: input.url.trim() }] : [] } as Record<string, unknown>;
    if (input.password) login.password = input.password;
    await bw(["edit", "item", itemId], c, { session: s, input: encode({ ...it, login }) });
    return { ok: true as const };
  });
}

/** Undoes createSharedLogin: the login goes to Bitwarden's trash (restorable for 30 days) and its collection is removed. */
export async function deleteSharedLogin(itemId: string, collectionId: string): Promise<{ ok: true } | Fail> {
  return withVault(async (s, c, orgId) => {
    await bw(["delete", "item", itemId], c, { session: s });
    await bw(["delete", "org-collection", collectionId, "--organizationid", orgId], c, { session: s });
    syncedAt = 0;
    return { ok: true as const };
  });
}

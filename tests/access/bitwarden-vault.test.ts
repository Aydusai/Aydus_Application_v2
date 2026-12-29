import { describe, it, expect, beforeAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Drives src/lib/access/bitwarden-vault.ts against a stand-in CLI.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bw-vault-test-"));
process.env.BITWARDENCLI_APPDATA_DIR = dir;
process.env.BW_BIN = path.join(__dirname, "fixtures", "fake-bw.js");
process.env.BW_CLIENTID = "user.test";
process.env.BW_CLIENTSECRET = "secret-test";
process.env.BW_PASSWORD = "pw-test";
process.env.BITWARDEN_CLIENT_ID = "organization.99999999-9999-9999-9999-999999999999";

type Vault = typeof import("@/lib/access/bitwarden-vault");
let vault: Vault;
const calls = () => fs.readFileSync(path.join(dir, "calls.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { args: string[] });
const state = () => JSON.parse(fs.readFileSync(path.join(dir, "fake.json"), "utf8"));

beforeAll(async () => { vault = await import("@/lib/access/bitwarden-vault"); });

describe("saving logins into Bitwarden", () => {
  it("signs in, then lists collections by name", async () => {
    expect(await vault.vaultConfigured()).toBe(true);
    const res = await vault.listCollections();
    expect(res).toEqual({ ok: true, collections: [{ id: "11111111-1111-1111-1111-111111111111", name: "Framer" }] });
    const names = calls().map((c) => c.args.slice(0, 2).join(" "));
    expect(names).toContain("login --apikey");
    expect(names).toContain("unlock --passwordenv");
  });

  it("creates a collection named after the app with the login in it", async () => {
    const res = await vault.createSharedLogin({ appName: "Canva", url: "https://canva.com/login", username: "team@aydus.co", password: "S3cret!pw" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.collection.name).toBe("Canva");
    const s = state();
    const item = s.items[res.itemId];
    expect(item.collectionIds).toEqual([res.collection.id]);
    expect(item.organizationId).toBe("99999999-9999-9999-9999-999999999999");
    expect(item.login).toMatchObject({ username: "team@aydus.co", password: "S3cret!pw", uris: [{ uri: "https://canva.com/login" }] });
    expect(s.collections.find((c: { name: string }) => c.name === "Canva").users).toEqual([{ id: "m-1", readOnly: false, hidePasswords: false, manage: true }]);
    // The password only ever went over stdin.
    expect(calls().some((c) => c.args.join(" ").includes("S3cret"))).toBe(false);
  });

  it("refuses a name Bitwarden already has", async () => {
    const res = await vault.createSharedLogin({ appName: "framer", url: "", username: "x", password: "y" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.message).toMatch(/already has a collection called/);
  });

  it("reads the login back without the password, and changes it", async () => {
    const created = await vault.createSharedLogin({ appName: "Figma", url: "", username: "a@aydus.co", password: "old-pw" });
    if (!created.ok) throw new Error(created.message);
    const read = await vault.readSharedLogin(created.itemId);
    expect(read).toEqual({ ok: true, login: { itemId: created.itemId, name: "Figma", username: "a@aydus.co", url: "" } });
    expect(JSON.stringify(read)).not.toContain("old-pw");

    expect(await vault.updateSharedLogin(created.itemId, { url: "https://figma.com", username: "b@aydus.co" })).toEqual({ ok: true });
    expect(state().items[created.itemId].login).toMatchObject({ username: "b@aydus.co", password: "old-pw" });
    expect(await vault.updateSharedLogin(created.itemId, { url: "", username: "b@aydus.co", password: "new-pw" })).toEqual({ ok: true });
    expect(state().items[created.itemId].login.password).toBe("new-pw");
  });

  it("explains a Bitwarden error without echoing what was sent", async () => {
    const res = await vault.readSharedLogin("00000000-0000-0000-0000-000000000000");
    expect(res).toEqual({ ok: false, message: "Bitwarden said: Not found." });
  });

  it("deletes a login it saved: item to the trash, collection removed", async () => {
    const created = await vault.createSharedLogin({ appName: "Temp", url: "", username: "t", password: "p" });
    if (!created.ok) throw new Error(created.message);
    expect(await vault.deleteSharedLogin(created.itemId, created.collection.id)).toEqual({ ok: true });
    const s = state();
    expect(s.items[created.itemId].deletedDate).toBe("now");
    expect(s.collections.some((c: { id: string }) => c.id === created.collection.id)).toBe(false);
  });
});

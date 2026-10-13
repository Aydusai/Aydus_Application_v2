import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";

/**
 * Encryption at rest for the few values that are secrets in their own right:
 * creators' account logins, and staff bank details / PAN.
 *
 * AES-256-GCM, stored as "enc:v1:<iv>.<tag>.<ciphertext>" (base64url). The
 * prefix is what tells an encrypted value from one written before this
 * existed, so old plain-text rows still read, and the seed encrypts them.
 *
 * The key is DATA_ENCRYPTION_KEY, and nothing else: deriving one from
 * AUTH_SECRET would let a Preview build that shares the database but has its
 * own secret encrypt production data with a key Production doesn't have.
 * Until the key is set, values are stored as before (plain text), so no
 * environment breaks. Set it once, the same in every environment that shares
 * a database, and never change it.
 */
const PREFIX = "enc:v1:";

let cachedKey: Buffer | null = null;
function key(): Buffer | null {
  if (cachedKey) return cachedKey;
  const secret = process.env.DATA_ENCRYPTION_KEY;
  if (!secret) return null;
  cachedKey = createHash("sha256").update(secret).digest();
  return cachedKey;
}

/** Whether encryption is switched on in this environment. */
export function encryptionEnabled(): boolean {
  return key() !== null;
}

export function isEncrypted(value: string | null | undefined): boolean {
  return !!value && value.startsWith(PREFIX);
}

/**
 * Encrypt a value. Empty stays empty, an already-encrypted value is left alone,
 * and without DATA_ENCRYPTION_KEY the value is returned as it is.
 */
export function encryptField(plain: string): string {
  const k = key();
  if (!k || !plain || isEncrypted(plain)) return plain;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", k, iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString("base64url")}.${tag.toString("base64url")}.${body.toString("base64url")}`;
}

/**
 * Decrypt a stored value. Plain text from before encryption is returned as-is.
 * A value that won't decrypt (wrong key, tampered) throws rather than reading
 * as blank - a blank cell invites someone to save over the real secret.
 */
export function decryptField(stored: string): string {
  if (!isEncrypted(stored)) return stored;
  const k = key();
  if (!k) throw new Error("DATA_ENCRYPTION_KEY isn't set, so encrypted fields can't be read.");
  const [iv, tag, body] = stored.slice(PREFIX.length).split(".");
  const decipher = createDecipheriv("aes-256-gcm", k, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
}

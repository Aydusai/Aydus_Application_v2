import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "crypto";

/**
 * Encryption at rest for the few values that are secrets in their own right:
 * creators' account logins, and staff bank details / PAN.
 *
 * AES-256-GCM, stored as "enc:v1:<iv>.<tag>.<ciphertext>" (base64url). The
 * prefix is what tells an encrypted value from one written before this
 * existed, so old plain-text rows still read, and the seed encrypts them.
 *
 * The key is DATA_ENCRYPTION_KEY. Without it, one is derived from AUTH_SECRET
 * so a deploy doesn't break - but then rotating AUTH_SECRET makes every stored
 * value unreadable. Set DATA_ENCRYPTION_KEY once and never change it.
 */
const PREFIX = "enc:v1:";

let cachedKey: Buffer | null = null;
function key(): Buffer {
  if (cachedKey) return cachedKey;
  const explicit = process.env.DATA_ENCRYPTION_KEY;
  if (explicit) {
    cachedKey = createHash("sha256").update(explicit).digest();
    return cachedKey;
  }
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("Set DATA_ENCRYPTION_KEY (or AUTH_SECRET) to store encrypted fields.");
  cachedKey = Buffer.from(hkdfSync("sha256", secret, "aydus-portal", "data-encryption-v1", 32));
  return cachedKey;
}

export function isEncrypted(value: string | null | undefined): boolean {
  return !!value && value.startsWith(PREFIX);
}

/** Encrypt a value. Empty stays empty, and an already-encrypted value is left alone. */
export function encryptField(plain: string): string {
  if (!plain || isEncrypted(plain)) return plain;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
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
  const [iv, tag, body] = stored.slice(PREFIX.length).split(".");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
}

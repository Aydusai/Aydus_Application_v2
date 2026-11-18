import { pbkdf2, pbkdf2Sync, randomBytes, timingSafeEqual } from "crypto";
import { promisify } from "util";

const pbkdf2Async = promisify(pbkdf2);

/**
 * PBKDF2-SHA512. OWASP recommends >= 210k iterations for SHA-512 (2024);
 * we use 600k. Older hashes were stored at 1,000 iterations in the legacy
 * "salt:hash" format - those still verify, and are transparently upgraded
 * on next successful sign-in (see `needsRehash`).
 */
const ITERATIONS = 600_000;
const KEYLEN = 64;
const DIGEST = "sha512";
const LEGACY_ITERATIONS = 1_000;

/** New format: "iterations:salt:hash" */
export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = pbkdf2Sync(password, salt, ITERATIONS, KEYLEN, DIGEST).toString("hex");
  return `${ITERATIONS}:${salt}:${hash}`;
}

/** Verifies both the new format and the legacy "salt:hash" format. */
export function verifyPassword(password: string, storedHash: string | null | undefined): boolean {
  if (!storedHash) return false;
  const parts = storedHash.split(":");

  let iterations: number;
  let salt: string;
  let expected: string;

  if (parts.length === 3) {
    iterations = Number(parts[0]);
    salt = parts[1];
    expected = parts[2];
    if (!Number.isFinite(iterations) || iterations <= 0) return false;
  } else if (parts.length === 2) {
    iterations = LEGACY_ITERATIONS; // pre-upgrade hashes
    salt = parts[0];
    expected = parts[1];
  } else {
    return false;
  }

  const actual = pbkdf2Sync(password, salt, iterations, KEYLEN, DIGEST).toString("hex");

  // Constant-time comparison to avoid leaking information via timing.
  const a = Buffer.from(actual, "hex");
  const b = Buffer.from(expected, "hex");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** True if the stored hash uses weaker/legacy parameters and should be re-hashed. */
export function needsRehash(storedHash: string | null | undefined): boolean {
  if (!storedHash) return false;
  const parts = storedHash.split(":");
  if (parts.length !== 3) return true; // legacy format
  return Number(parts[0]) < ITERATIONS;
}

/**
 * Temporary password for a newly created account or an admin reset.
 * Random per account - never a shared company-wide default - and the user is
 * forced to change it on first sign-in (`User.mustChangePassword`).
 */
export function generateTempPassword(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const bytes = randomBytes(12);
  let out = "";
  for (let i = 0; i < 12; i++) out += alphabet[bytes[i] % alphabet.length];
  return `${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8, 12)}`;
}


/**
 * verifyPassword without holding up the server: sign-in hashes 600k rounds,
 * and done synchronously a handful of parallel attempts would stall every
 * other request. Same formats and the same constant-time comparison.
 */
export async function verifyPasswordAsync(password: string, storedHash: string | null | undefined): Promise<boolean> {
  if (!storedHash) return false;
  const parts = storedHash.split(":");
  let iterations: number, salt: string, expected: string;
  if (parts.length === 3) {
    iterations = Number(parts[0]); salt = parts[1]; expected = parts[2];
    if (!Number.isFinite(iterations) || iterations <= 0) return false;
  } else if (parts.length === 2) {
    iterations = LEGACY_ITERATIONS; salt = parts[0]; expected = parts[1];
  } else {
    return false;
  }
  const a = await pbkdf2Async(password, salt, iterations, KEYLEN, DIGEST);
  const b = Buffer.from(expected, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Spends the same time as checking a real password, for an email that has no
 * account, so how long sign-in takes doesn't tell anyone which emails exist.
 */
const DUMMY_HASH = `${ITERATIONS}:${"0".repeat(32)}:${"0".repeat(128)}`;
export async function burnPasswordCheck(password: string): Promise<void> {
  await verifyPasswordAsync(password, DUMMY_HASH);
}

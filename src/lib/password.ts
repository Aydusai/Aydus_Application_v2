import { pbkdf2Sync, randomBytes } from "crypto";

/**
 * Hash a plain text password using PBKDF2 with salt.
 */
export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = pbkdf2Sync(password, salt, 1000, 64, "sha512").toString("hex");
  return `${salt}:${hash}`;
}

/**
 * Verify a plain text password against a stored PBKDF2 hash.
 */
export function verifyPassword(password: string, storedHash: string | null | undefined): boolean {
  if (!storedHash) return false;
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;

  const [salt, originalHash] = parts;
  const hashToTest = pbkdf2Sync(password, salt, 1000, 64, "sha512").toString("hex");
  return originalHash === hashToTest;
}

export const DEFAULT_EMPLOYEE_PASSWORD = "Aydus@2026";

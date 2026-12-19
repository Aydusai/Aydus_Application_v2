/**
 * Profile photos. User.image holds either a full https URL (an outside picture)
 * or the storage key of a photo the person uploaded (avatars/...). Uploaded
 * photos live in the private bucket, so the browser reaches them through
 * /api/avatar/<userId>, which checks the viewer is signed in and redirects to a
 * short-lived signed link. The ?v= part changes with every new upload, so a new
 * photo shows at once while the old link stays cached.
 */
export function avatarSrc(userId: string, image: string | null | undefined): string | null {
  if (!image) return null;
  if (/^https:\/\//i.test(image)) return image;
  const v = image.slice(image.lastIndexOf("/") + 1).replace(/[^\w.-]/g, "").slice(0, 40);
  return `/api/avatar/${encodeURIComponent(userId)}?v=${v}`;
}

export const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
/** The resized photo the browser sends is ~50 KB; this ceiling is generous. */
export const AVATAR_MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
/** Originals larger than this are refused before resizing. */
export const AVATAR_MAX_ORIGINAL_BYTES = 10 * 1024 * 1024;

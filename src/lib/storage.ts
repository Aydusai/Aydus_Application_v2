import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/**
 * Receipt storage, on S3.
 *
 * Files never go through the database - a few hundred phone photos would fill
 * the whole plan and bloat every backup. They also never become public: the
 * bucket blocks public access, and every view is a link signed for a few minutes
 * and issued only after the portal has checked who's asking.
 *
 * Env vars are S3_* rather than AWS_* on purpose: the AWS_ names are reserved by
 * some hosting runtimes and get quietly overwritten.
 */
const REGION = process.env.S3_REGION || "ap-south-1";
const BUCKET = process.env.S3_BUCKET || "";

let cached: S3Client | null = null;

function client(): S3Client | null {
  if (!BUCKET) return null;
  if (!cached) {
    const keyId = process.env.S3_ACCESS_KEY_ID;
    const secret = process.env.S3_SECRET_ACCESS_KEY;
    // Without explicit keys, fall back to the runtime's role (the ECS task role on AWS).
    cached = new S3Client({
      region: REGION,
      ...(keyId && secret ? { credentials: { accessKeyId: keyId, secretAccessKey: secret } } : {}),
    });
  }
  return cached;
}

/** Whether uploads can work at all - used to explain the problem rather than fail silently. */
export function storageReady(): boolean {
  return client() !== null;
}

const MAX_BYTES = 8 * 1024 * 1024; // a compressed receipt is ~200KB; this is a generous ceiling
const ALLOWED = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;

export function allowedReceiptType(type: string): boolean {
  return (ALLOWED as readonly string[]).includes(type);
}

/** "Sathya Bhargav" + 14 Aug 2026 → "Sathya_Bhargav_140826". */
export function receiptBaseName(personName: string, on: Date): string {
  const p2 = (n: number) => String(n).padStart(2, "0");
  const stamp = `${p2(on.getUTCDate())}${p2(on.getUTCMonth() + 1)}${String(on.getUTCFullYear()).slice(2)}`;
  const safe = personName
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")   // keep letters, digits, underscore, spaces, hyphens
    .trim()
    .replace(/\s+/g, "_")
    .slice(0, 60) || "Unnamed";
  return `${safe}_${stamp}`;
}

function extensionFor(type: string, fallbackName: string): string {
  if (type === "application/pdf") return "pdf";
  if (type === "image/png") return "png";
  if (type === "image/webp") return "webp";
  if (type === "image/jpeg") return "jpg";
  const dot = fallbackName.lastIndexOf(".");
  return dot > -1 ? fallbackName.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, "") : "bin";
}

/**
 * Store one receipt and return the key to remember it by.
 *
 * The key carries a random suffix as well as the person's name and date: two
 * receipts from the same person on the same day would otherwise overwrite each
 * other, and losing one silently is worse than an ugly filename.
 */
export async function putReceipt(opts: {
  bytes: Uint8Array;
  contentType: string;
  originalName: string;
  personName: string;
  on: Date;
}): Promise<{ ok: false; message: string } | { ok: true; key: string; fileName: string }> {
  const s3 = client();
  if (!s3) return { ok: false, message: "Receipt storage isn’t configured yet." };
  if (opts.bytes.byteLength === 0) return { ok: false, message: "That file is empty." };
  if (opts.bytes.byteLength > MAX_BYTES) {
    return { ok: false, message: "That file is larger than 8 MB. Please photograph it at a lower resolution." };
  }
  if (!allowedReceiptType(opts.contentType)) {
    return { ok: false, message: "Receipts must be a JPG, PNG, WebP or PDF." };
  }

  const ext = extensionFor(opts.contentType, opts.originalName);
  const base = receiptBaseName(opts.personName, opts.on);
  const fileName = `${base}.${ext}`;
  const key = `receipts/${base}-${crypto.randomUUID().slice(0, 8)}.${ext}`;

  try {
    await s3.send(
      new PutObjectCommand({
        Bucket: BUCKET,
        Key: key,
        Body: opts.bytes,
        ContentType: opts.contentType,
        // The name a browser should use when the file is downloaded.
        ContentDisposition: `inline; filename="${fileName}"`,
      })
    );
  } catch (err) {
    console.error("[s3] upload failed:", err);
    return { ok: false, message: "Couldn’t store that receipt. Please try again." };
  }

  return { ok: true, key, fileName };
}

/**
 * A link to view one receipt, valid for ten minutes.
 *
 * Short-lived and signed rather than a permanent address: a receipt shows what
 * somebody spent money on, and a link that works forever is one that can be
 * forwarded forever.
 */
export async function receiptUrl(key: string): Promise<string | null> {
  const s3 = client();
  if (!s3) return null;
  try {
    return await getSignedUrl(s3, new GetObjectCommand({ Bucket: BUCKET, Key: key }), { expiresIn: 600 });
  } catch (err) {
    console.error("[s3] signing failed:", err);
    return null;
  }
}

/** Best-effort: a receipt left behind costs pennies, a failed delete shouldn't block anything. */
export async function deleteReceipt(key: string): Promise<void> {
  const s3 = client();
  if (!s3) return;
  try {
    await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key }));
  } catch (err) {
    console.error("[s3] delete failed:", err);
  }
}

// ─── KYC documents ───────────────────────────────────────────────────
// Same private bucket as receipts, under kyc/. Aadhaar, PAN and a photo are
// identity documents: never public, only ever opened through a signed link
// that lasts a few minutes, issued after the portal has checked who's asking.

export type KycKind = "aadhaar" | "pan" | "photo";
const KYC_MAX_BYTES = 5 * 1024 * 1024;
const KYC_IMAGE = ["image/jpeg", "image/png", "image/webp"];
const KYC_LABEL: Record<KycKind, string> = { aadhaar: "Aadhaar card", pan: "PAN card", photo: "Photo" };

/** Why this file can't be used for this document, or null if it's fine. */
export function kycFileProblem(kind: KycKind, file: { size: number; type: string } | null): string | null {
  const label = KYC_LABEL[kind];
  if (!file || file.size === 0) return `Upload your ${label.toLowerCase()}.`;
  if (file.size > KYC_MAX_BYTES) return `${label}: the file is larger than 5 MB. Please upload a smaller photo or scan.`;
  const ok = kind === "photo" ? KYC_IMAGE.includes(file.type) : [...KYC_IMAGE, "application/pdf"].includes(file.type);
  if (!ok) return kind === "photo" ? "Photo: upload a JPG, PNG or WebP image." : `${label}: upload a JPG, PNG, WebP or PDF.`;
  return null;
}

/** Store one KYC document under kyc/<folder>/ and return its key. */
export async function putKycFile(opts: {
  folder: string;
  kind: KycKind;
  bytes: Uint8Array;
  contentType: string;
  originalName: string;
  personName: string;
}): Promise<{ ok: false; message: string } | { ok: true; key: string; fileName: string }> {
  const s3 = client();
  if (!s3) return { ok: false, message: "Document storage isn’t configured yet. Please tell whoever sent you this link." };
  const problem = kycFileProblem(opts.kind, { size: opts.bytes.byteLength, type: opts.contentType });
  if (problem) return { ok: false, message: problem };
  const ext = extensionFor(opts.contentType, opts.originalName);
  const safe = receiptBaseName(opts.personName, new Date()).replace(/_\d{6}$/, "");
  const fileName = `${safe}_${opts.kind}.${ext}`;
  const key = `kyc/${opts.folder}/${opts.kind}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  try {
    await s3.send(new PutObjectCommand({
      Bucket: BUCKET, Key: key, Body: opts.bytes, ContentType: opts.contentType,
      ContentDisposition: `inline; filename="${fileName}"`,
    }));
  } catch (err) {
    console.error("[s3] kyc upload failed:", err);
    return { ok: false, message: `Couldn’t upload your ${KYC_LABEL[opts.kind].toLowerCase()}. Please try again.` };
  }
  return { ok: true, key, fileName };
}

/** A five-minute link to one KYC document. */
export async function kycFileUrl(key: string): Promise<string | null> {
  const s3 = client();
  if (!s3) return null;
  try {
    return await getSignedUrl(s3, new GetObjectCommand({ Bucket: BUCKET, Key: key }), { expiresIn: 300 });
  } catch (err) {
    console.error("[s3] kyc signing failed:", err);
    return null;
  }
}

export const deleteKycFile = deleteReceipt;

/** The bytes of one KYC document, for the portal to stream to an admin itself. */
export async function getKycFile(key: string): Promise<{ bytes: Uint8Array; contentType: string } | null> {
  const s3 = client();
  if (!s3) return null;
  try {
    const res = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
    if (!res.Body) return null;
    return { bytes: await res.Body.transformToByteArray(), contentType: res.ContentType || "application/octet-stream" };
  } catch (err) {
    console.error("[s3] kyc read failed:", err);
    return null;
  }
}

// ─── Profile photos ──────────────────────────────────────────────────
// Same private bucket, under avatars/. Each upload gets a new key, so an old
// photo is never overwritten (and never deleted: removing a photo only clears
// User.image).

const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
const AVATAR_IMAGE = ["image/jpeg", "image/png", "image/webp"];

/** The first bytes really are a JPG, PNG or WebP image (not just a claimed type). */
function looksLikeImage(bytes: Uint8Array, type: string): boolean {
  const b = bytes;
  if (type === "image/jpeg") return b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (type === "image/png") return b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  if (type === "image/webp") {
    return b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;
  }
  return false;
}

/** Store one profile photo and return its key. */
export async function putAvatar(opts: {
  userId: string;
  bytes: Uint8Array;
  contentType: string;
}): Promise<{ ok: false; message: string } | { ok: true; key: string }> {
  const s3 = client();
  if (!s3) return { ok: false, message: "Photo storage isn’t set up yet, so photos can’t be uploaded right now." };
  if (opts.bytes.byteLength === 0) return { ok: false, message: "That file is empty." };
  if (opts.bytes.byteLength > AVATAR_MAX_BYTES) return { ok: false, message: "That photo is too large. Please pick a smaller one." };
  if (!AVATAR_IMAGE.includes(opts.contentType) || !looksLikeImage(opts.bytes, opts.contentType)) {
    return { ok: false, message: "Photos must be a JPG, PNG or WebP image." };
  }
  const ext = extensionFor(opts.contentType, "photo");
  const safeId = opts.userId.replace(/[^\w-]/g, "").slice(0, 40) || "user";
  const key = `avatars/${safeId}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  try {
    await s3.send(new PutObjectCommand({
      Bucket: BUCKET, Key: key, Body: opts.bytes, ContentType: opts.contentType,
      ContentDisposition: "inline",
      CacheControl: "private, max-age=31536000, immutable",
    }));
  } catch (err) {
    console.error("[s3] avatar upload failed:", err);
    return { ok: false, message: "Couldn’t upload your photo. Please try again." };
  }
  return { ok: true, key };
}

/** An hour-long link to one profile photo. */
export async function avatarFileUrl(key: string): Promise<string | null> {
  const s3 = client();
  if (!s3 || !key.startsWith("avatars/")) return null;
  try {
    return await getSignedUrl(s3, new GetObjectCommand({ Bucket: BUCKET, Key: key }), { expiresIn: 3600 });
  } catch (err) {
    console.error("[s3] avatar signing failed:", err);
    return null;
  }
}

// ─── Signed agreements ───────────────────────────────────────────────
// Same private bucket, under agreements/. The PDF the app made from an
// on-screen signature, or the scan a new joiner uploaded after signing on paper.

export const AGREEMENT_SCAN_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
const AGREEMENT_MAX_BYTES = 5 * 1024 * 1024;

/** Why this scan can't be used as the signed agreement, or null if it's fine. */
export function agreementScanProblem(file: { size: number; type: string } | null): string | null {
  if (!file || file.size === 0) return "Upload the signed agreement.";
  if (file.size > AGREEMENT_MAX_BYTES) return "The signed agreement is larger than 5 MB. Please upload a smaller scan.";
  if (!AGREEMENT_SCAN_TYPES.includes(file.type)) return "Upload the signed agreement as a PDF, JPG, PNG or WebP.";
  return null;
}

export async function putAgreementFile(opts: {
  folder: string;
  bytes: Uint8Array;
  contentType: string;
  originalName: string;
  personName: string;
}): Promise<{ ok: false; message: string } | { ok: true; key: string; fileName: string }> {
  const s3 = client();
  if (!s3) return { ok: false, message: "Document storage isn’t configured yet. Please tell whoever sent you this link." };
  const ext = extensionFor(opts.contentType, opts.originalName);
  const safe = receiptBaseName(opts.personName, new Date()).replace(/_\d{6}$/, "");
  const fileName = `${safe}_agreement.${ext}`;
  const key = `agreements/${opts.folder}/agreement-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  try {
    await s3.send(new PutObjectCommand({
      Bucket: BUCKET, Key: key, Body: opts.bytes, ContentType: opts.contentType,
      ContentDisposition: `inline; filename="${fileName}"`,
    }));
  } catch (err) {
    console.error("[s3] agreement upload failed:", err);
    return { ok: false, message: "Couldn’t save your signed agreement. Please try again." };
  }
  return { ok: true, key, fileName };
}

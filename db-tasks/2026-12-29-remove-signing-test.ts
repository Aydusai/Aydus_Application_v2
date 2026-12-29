// Removes the end-to-end signing test done on 2026-12-29 (asked for by Anuj:
// "do it ... from the frontend ... delete it later"). The test went through the
// real joining link and left a joining request "Signing Test QA"
// (signing.qa@aydus.co, personal email signing.test.qa@example.com) with test
// KYC, a signed agreement, their uploaded files in S3, the admins' bell
// notifications about it, and the used joining link.
//
// Touches only that one request: it stops unless exactly one person matches
// every detail and is still a request (never onboarded, no login). The audit
// log entries stay as the record.
import { PrismaClient } from "@prisma/client";
import { S3Client, DeleteObjectCommand } from "@aws-sdk/client-s3";
const db = new PrismaClient();

const EMAIL = "signing.qa@aydus.co";
const NAME = "Signing Test QA";
const PERSONAL = "signing.test.qa@example.com";

async function main() {
  const matches = await db.user.findMany({
    where: { email: EMAIL },
    select: {
      id: true, name: true, status: true, personalEmail: true, passwordHash: true,
      kyc: { select: { aadhaarFileKey: true, panFileKey: true, photoFileKey: true } },
      signedAgreements: { select: { id: true, fileKey: true } },
    },
  });
  if (matches.length !== 1) throw new Error(`Expected exactly one ${EMAIL}, found ${matches.length}. Nothing changed.`);
  const u = matches[0];
  if (u.name !== NAME || u.status !== "REQUESTED" || u.personalEmail !== PERSONAL || u.passwordHash) {
    throw new Error(`${EMAIL} doesn't look like the test request (name ${u.name}, status ${u.status}). Nothing changed.`);
  }

  const keys = [
    u.kyc?.aadhaarFileKey, u.kyc?.panFileKey, u.kyc?.photoFileKey,
    ...u.signedAgreements.map((a) => a.fileKey),
  ].filter((k): k is string => !!k);

  const [notes, invites] = await db.$transaction(async (tx) => {
    const notes = await tx.notification.deleteMany({ where: { href: `/admin/onboard/${u.id}` } });
    // KYC, signed agreement and permissions go with the person (cascade).
    await tx.user.delete({ where: { id: u.id } });
    const invites = await tx.onboardingInvite.deleteMany({
      where: { inviteName: NAME, usedAt: { not: null }, createdAt: { gte: new Date("2026-12-29T00:00:00Z") } },
    });
    return [notes.count, invites.count];
  });
  console.log(`Removed request ${u.id} (${NAME}) with its KYC and ${u.signedAgreements.length} signed agreement(s).`);
  console.log(`Removed ${notes} bell notification(s) and ${invites} used joining link(s).`);

  const bucket = process.env.S3_BUCKET;
  if (!bucket) { console.log(`No S3_BUCKET set; ${keys.length} file(s) left in S3:`, keys.join(", ")); return; }
  const s3 = new S3Client({ region: process.env.S3_REGION || "ap-south-1" });
  for (const key of keys) {
    await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    console.log("Deleted file", key);
  }
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => db.$disconnect());

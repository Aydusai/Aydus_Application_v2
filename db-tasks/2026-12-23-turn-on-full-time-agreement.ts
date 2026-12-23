// Turns on the Full time joining agreement (Aydus's Employment Agreement), as
// asked on 2026-12-23. Same as an admin pressing "Save and turn on" in
// Administration › Agreements › Full time. Leaves it alone if an admin already
// saved one, so nobody's edits are overwritten.
import { PrismaClient } from "@prisma/client";
import { DEFAULT_TEMPLATES } from "../src/lib/agreements";

const db = new PrismaClient();

async function main() {
  const existing = await db.agreementTemplate.findUnique({ where: { employmentType: "FULL_TIME" } });
  if (existing) {
    console.log(`Full time agreement already on (version ${existing.version}, saved ${existing.updatedAt.toISOString()}); not changed.`);
    return;
  }
  const t = DEFAULT_TEMPLATES.FULL_TIME;
  const row = await db.agreementTemplate.create({
    data: {
      employmentType: "FULL_TIME",
      title: t.title,
      body: t.body,
      version: 1,
      customFields: JSON.stringify(t.customFields),
      signatoryName: t.signatoryName ?? "",
      signatoryTitle: t.signatoryTitle ?? "",
    },
  });
  await db.auditLog.create({
    data: { actorId: null, actorEmail: "db-task", action: "agreement.template_saved", target: "FULL_TIME", meta: JSON.stringify({ version: 1, via: "db-task" }) },
  });
  console.log(`Full time agreement turned on: "${row.title}", version 1, ${t.body.length} characters, custom fields: ${t.customFields.map((f) => f.key).join(", ")}, signed for Aydus by ${row.signatoryName}, ${row.signatoryTitle}.`);
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => db.$disconnect());

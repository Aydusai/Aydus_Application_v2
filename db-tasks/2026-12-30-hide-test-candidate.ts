// Hides the "Test Candidate QA" test record again (asked for by Anuj on
// 2026-12-30, after the restore of deleted people brought it back). Soft
// delete only: sets deletedAt on that one account (test.qa@aydus.co), keeps
// it Exited, removes nothing. Stops if it doesn't find exactly one match.
import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();

async function main() {
  const matches = await db.user.findMany({
    where: { email: { equals: "test.qa@aydus.co", mode: "insensitive" }, name: { contains: "Test Candidate", mode: "insensitive" } },
    select: { id: true, email: true, name: true, status: true, deletedAt: true },
  });
  if (matches.length !== 1) { console.log(`Expected one Test Candidate QA, found ${matches.length}. Nothing changed.`); return; }
  const u = matches[0];
  if (u.deletedAt) { console.log(`${u.name} is already hidden.`); return; }
  await db.user.update({ where: { id: u.id }, data: { deletedAt: new Date(), status: "EXITED" } });
  await db.auditLog.create({ data: { actorId: null, actorEmail: "db-task", action: "user.delete", target: u.email, meta: JSON.stringify({ soft: true, reason: "test record, hidden again on request" }) } });
  console.log(`Hidden: ${u.name} (${u.email}).`);
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => db.$disconnect());

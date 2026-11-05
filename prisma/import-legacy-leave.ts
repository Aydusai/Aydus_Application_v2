/**
 * Copies past Time Off leave into Leaves & WFH history during deploy.
 * Idempotent (rows are keyed by legacyId) and never fatal: a failure here
 * must not block a deploy, and the admin "Import" button on the Team records
 * tab does the same job. Read-only on the old Time Off table.
 */
import { previewLegacyLeave, importLegacyLeave } from "../src/lib/legacy-leave-import";

async function main() {
  const before = await previewLegacyLeave();
  const res = await importLegacyLeave();
  console.log(`[legacy-leave] imported ${res.imported} earlier leave record(s); ${before.alreadyImported} already there; ${before.pending} still pending in the old queue (not copied).`);
}

main().catch((e) => { console.warn("[legacy-leave] skipped:", e instanceof Error ? e.message : e); }).finally(() => process.exit(0));

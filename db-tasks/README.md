# Database tasks

One-off changes to the live database (fixing records, backfilling a field,
a report). Schema changes do not go here: edit `prisma/schema.prisma` and the
deploy syncs it (without `--accept-data-loss`, so nothing is ever dropped).

## How it works
1. Add a new file here, named `YYYY-MM-DD-what-it-does.ts` (or `.mjs` / `.sql`).
2. Push it to `main`. The Deploy workflow ships the code, then, for each file
   **added** in that push:
   - takes an RDS snapshot first (`aydus-v2-before-db-task-<time>`),
   - runs the file once inside AWS with the live database connection,
   - shows its output on the commit's checks (annotations).
3. The file stays here as the record of what was run. Editing or re-pushing it
   does not run it again; add a new file instead.

## Rules
- Never delete data. Soft-delete (set `deletedAt` / a status) instead.
- `.sql` files run but print no rows; use a `.ts` task when you need to see results.
- Print what you changed (counts, ids) so the result is visible.
- Do the change in a transaction where it touches more than one table.
- A `.ts` task looks like:

```ts
import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();

async function main() {
  const n = await db.user.count();
  console.log("users:", n);
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => db.$disconnect());
```

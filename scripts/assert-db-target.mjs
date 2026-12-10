// Build-time guard for the ayd-sft-test deployment. `npm run build` runs
// `prisma db push --accept-data-loss` and the seed against DATABASE_URL, so
// on any hosted build this refuses to continue unless both URLs point at
// the one database this project is meant for. Platform-agnostic on purpose
// (works the same on Amplify, Vercel or anywhere else): it keys off
// EXPECTED_DB_HOST being set, not a platform-specific env var. Local builds
// without EXPECTED_DB_HOST are let through so `npm run build` still works
// on a laptop with no env file at all.
const expected = (process.env.EXPECTED_DB_HOST || "").trim().toLowerCase();
const forbidden = (process.env.FORBIDDEN_DB_HOSTS || "")
  .split(",")
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);

function hostOf(name) {
  const raw = process.env[name];
  if (!raw) return null;
  try {
    return new URL(raw).hostname.toLowerCase();
  } catch {
    return "unparseable";
  }
}

if (!expected) {
  console.log("[db-guard] EXPECTED_DB_HOST not set (local build) - skipping check.");
  process.exit(0);
}

for (const name of ["DATABASE_URL", "DATABASE_URL_UNPOOLED"]) {
  const host = hostOf(name);
  if (!host) {
    console.error(`[db-guard] ${name} is not set - refusing to build.`);
    process.exit(1);
  }
  if (forbidden.includes(host)) {
    console.error(`[db-guard] ${name} points at a FORBIDDEN host - refusing to build.`);
    process.exit(1);
  }
  if (host !== expected) {
    console.error(`[db-guard] ${name} host does not match EXPECTED_DB_HOST - refusing to build.`);
    process.exit(1);
  }
}
console.log(`[db-guard] OK - building against ${expected}`);

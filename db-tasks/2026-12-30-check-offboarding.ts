// Check asked for by Anuj on 2026-12-30: removing one tool keeps the person
// active, and full offboarding marks them Exited without deleting the record.
// Uses a throwaway person and two simulated ("mock") tools only - no real
// person, Google account, Bitwarden or email is touched - and deletes them after.
import { prisma } from "@/lib/prisma";
import { startRun, advanceRun } from "@/lib/access/engine";

async function drive(runId: string, actor: { id: string; email: string }) {
  for (let i = 0; i < 20; i++) {
    const r = await advanceRun(runId, actor);
    if (r.status !== "RUNNING") return r.status;
  }
  return "STUCK";
}

async function main() {
  process.env.ACCESS_MOCK_DELAY_MS = "10";
  const tag = `zz-check-${Date.now()}`;
  const admin = await prisma.user.findFirst({ where: { email: "anuj.gambhir@aydus.co" }, select: { id: true, email: true } });
  const role = await prisma.role.findFirst({ where: { name: "EMPLOYEE" }, select: { id: true } });
  if (!admin || !role) throw new Error("setup: admin or role missing");
  const user = await prisma.user.create({ data: { email: `${tag}@example.invalid`, name: `ZZ Check ${tag}`, roleId: role.id, userType: "EMPLOYEE", status: "ACTIVE" } });
  const app1 = await prisma.accessApp.create({ data: { key: `${tag}-a`, name: "ZZ Check Tool A", connector: "mock", tier: "C", enabled: false } });
  const app2 = await prisma.accessApp.create({ data: { key: `${tag}-b`, name: "ZZ Check Tool B", connector: "mock", tier: "C", enabled: false } });
  const out: string[] = [];
  try {
    for (const a of [app1, app2]) await prisma.accessGrant.create({ data: { userId: user.id, appId: a.id, status: "ACTIVE", level: "member" } });

    // 1. Remove one tool only.
    const r1 = await startRun({ userId: user.id, kind: "OFFBOARD", dryRun: false, appIds: [app1.id], endDate: null, actor: admin, keepActive: true });
    if (!r1.ok) throw new Error("remove-one start: " + r1.message);
    const s1 = await drive(r1.runId, admin);
    const after1 = await prisma.user.findUnique({ where: { id: user.id }, select: { status: true } });
    const g1 = await prisma.accessGrant.findMany({ where: { userId: user.id }, select: { appId: true, status: true } });
    out.push(`REMOVE ONE: run=${s1} person=${after1?.status} toolA=${g1.find((g) => g.appId === app1.id)?.status} toolB=${g1.find((g) => g.appId === app2.id)?.status}`);

    // 2. Full offboarding.
    const r2 = await startRun({ userId: user.id, kind: "OFFBOARD", dryRun: false, endDate: null, actor: admin });
    if (!r2.ok) throw new Error("offboard start: " + r2.message);
    const s2 = await drive(r2.runId, admin);
    const after2 = await prisma.user.findUnique({ where: { id: user.id }, select: { status: true, deletedAt: true, exitDate: true } });
    const g2 = await prisma.accessGrant.findMany({ where: { userId: user.id }, select: { status: true } });
    out.push(`OFFBOARD: run=${s2} person=${after2?.status} deleted=${after2?.deletedAt ? "yes" : "no"} exitDate=${after2?.exitDate ? "set" : "none"} tools=${g2.map((g) => g.status).join(",")}`);
  } finally {
    const runs = await prisma.accessRun.findMany({ where: { userId: user.id }, select: { id: true } });
    await prisma.accessRunStep.deleteMany({ where: { runId: { in: runs.map((r) => r.id) } } });
    await prisma.accessRun.deleteMany({ where: { userId: user.id } });
    await prisma.accessGrant.deleteMany({ where: { userId: user.id } });
    await prisma.notification.deleteMany({ where: { message: { contains: "ZZ Check" } } });
    await prisma.accessApp.deleteMany({ where: { id: { in: [app1.id, app2.id] } } });
    await prisma.user.delete({ where: { id: user.id } });
    const left = await prisma.user.count({ where: { email: { startsWith: "zz-check-" } } });
    out.push(`CLEANUP: test people left=${left}`);
  }
  console.log(out.join("\n"));
}
main().catch((e) => { console.error("FAILED", e); process.exitCode = 1; }).finally(() => prisma.$disconnect());

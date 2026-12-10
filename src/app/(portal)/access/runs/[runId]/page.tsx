import { notFound } from "next/navigation";
import { requireAccessManager } from "@/lib/access/guard";
import { canDecide } from "@/lib/access/approvals";
import { prisma } from "@/lib/prisma";
import { getRunSnapshot } from "@/lib/access/queries";
import { StudioHead } from "@/app/(portal)/studio";
import { RunView } from "./run-client";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function RunPage({ params }: { params: Promise<{ runId: string }> }) {
  const me = await requireAccessManager();
  const { runId } = await params;
  const run = await getRunSnapshot(runId);
  if (!run) notFound();
  const raw = await prisma.accessRun.findUnique({ where: { id: runId }, select: { userId: true, startedById: true } });
  const mayDecide = run.status === "AWAITING_APPROVAL" && !!raw && (await canDecide(me.id, raw));
  return (
    <div className="studio-page" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <StudioHead
        title={`${run.kind === "ONBOARD" ? "Onboarding" : "Offboarding"} ${run.person.name}`}
        tint="mint"
        subtitle={run.person.email}
        back={{ href: `/access/people/${run.person.id}`, label: `Back to ${run.person.name}` }}
      />
      <RunView initial={run} mayDecide={mayDecide} />
    </div>
  );
}

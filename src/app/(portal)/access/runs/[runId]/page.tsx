import { notFound } from "next/navigation";
import { requireAccessManager } from "@/lib/access/guard";
import { canDecide } from "@/lib/access/approvals";
import { prisma } from "@/lib/prisma";
import { getRunSnapshot } from "@/lib/access/queries";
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
    <div className="pg">
      <RunView initial={run} mayDecide={mayDecide} />
    </div>
  );
}

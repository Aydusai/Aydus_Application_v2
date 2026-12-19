import { redirect } from "next/navigation";
import { requireUser } from "@/lib/core";
import { prisma } from "@/lib/prisma";

/** A run opens on its person's Administration page now, under Access. */
export default async function OldRunRedirect({ params }: { params: Promise<{ runId: string }> }) {
  await requireUser();
  const { runId } = await params;
  const run = await prisma.accessRun.findUnique({ where: { id: runId }, select: { userId: true } });
  redirect(run ? `/admin/employees/${encodeURIComponent(run.userId)}?run=${encodeURIComponent(runId)}#last-run` : "/admin/employees");
}

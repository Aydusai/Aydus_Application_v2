"use server";

// Home's "Are you working from office today?" answers.

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/core";
import { today, toISODate } from "@/lib/attendance-leave";
import { workTodayFor } from "@/lib/work-today";
import { applyLeaveWfhAction, cancelLeaveWfhAction } from "@/app/leave-attendance-actions";

type Result = { ok: true; message?: string } | { ok: false; message: string };

async function saveAnswer(userId: string, answer: "WFO" | "WFH") {
  const date = today();
  await prisma.workDayAnswer.upsert({
    where: { userId_date: { userId, date } },
    create: { userId, date, answer },
    update: { answer },
  });
}

/**
 * In the office today. If a WFH request for today is still waiting, it's
 * withdrawn first (the Home confirm says so). An approved one can't be undone.
 */
export async function markOfficeTodayAction(): Promise<Result> {
  const user = await requireUser();
  const wt = await workTodayFor(user);
  if (!wt) return { ok: false, message: "There's nothing to mark today." };
  if (wt.state.kind === "wfh" && wt.state.status !== "DEFAULT") {
    if (wt.state.status === "APPROVED") return { ok: false, message: "Your WFH for today is already approved, so it can't be switched." };
    const res = await cancelLeaveWfhAction(wt.state.requestId);
    if (!res.ok) return res;
  }
  await saveAnswer(user.id, "WFO");
  revalidatePath("/dashboard");
  return { ok: true };
}

/** Working from home today: the same request as Attendance > Apply, for today only. */
export async function requestWfhTodayAction(reason: string): Promise<Result> {
  const user = await requireUser();
  const wt = await workTodayFor(user);
  if (!wt) return { ok: false, message: "There's nothing to mark today." };
  if (wt.homeByDefault) {
    // Saturday: no request to send, just undo a WFO marked by mistake.
    await saveAnswer(user.id, "WFH");
    revalidatePath("/dashboard");
    return { ok: true };
  }
  if (wt.state.kind === "wfh") return { ok: true };
  const iso = toISODate(today());
  const res = await applyLeaveWfhAction({ type: "WFH", startDate: iso, endDate: iso, reason: reason.slice(0, 2000) });
  if (!res.ok) return res;
  await saveAnswer(user.id, "WFH");
  revalidatePath("/dashboard");
  return { ok: true, message: res.message };
}

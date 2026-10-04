import { redirect } from "next/navigation";
import { requireUser, can, ensureDefaultBoard, fmtDate, namesByIds, weekMondayOf } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import type { BoardTask } from "../kanban/kanban-client";
import { WeeklyGoalsPage, type Person } from "./weekly-goals-client";

/**
 * Weekly goals for anyone on the team, set by whoever holds "Weekly Goals
 * access". A person is picked by their board's slug (?p=akshara), the same
 * short name their Kanban board uses; their goals live on that board.
 */
export default async function WeeklyGoals({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const user = await requireUser();
  if (user.role !== "SUPER_ADMIN" && !can(user, "weeklygoals.manage")) redirect("/?denied=1");
  const { p } = await searchParams;

  const staff = await prisma.user.findMany({
    where: { status: "ACTIVE", userType: "EMPLOYEE", role: { name: { not: "SUPER_ADMIN" } } },
    orderBy: { name: "asc" },
    select: { id: true, name: true, email: true },
  });
  const boards = await prisma.board.findMany({
    where: { type: "DEFAULT", ownerId: { in: staff.map((s) => s.id) } },
    select: { ownerId: true, slug: true },
  });
  const slugOf = new Map(boards.map((b) => [b.ownerId, b.slug]));
  // Board slug where there is one, else the user id (their board is made on first open).
  const keyOf = (id: string) => slugOf.get(id) ?? id;
  const people: Person[] = staff.map((s) => ({ key: keyOf(s.id), label: s.name?.trim() || s.email }));

  const chosen = p
    ? staff.find((s) => keyOf(s.id) === p || s.id === p)
    : staff.find((s) => s.id === user.id);

  if (!chosen) {
    return <WeeklyGoalsPage people={people} selectedKey={null} boardId={null} tasks={[]} />;
  }

  const board = await ensureDefaultBoard({ id: chosen.id, name: chosen.name, email: chosen.email });
  // A board made just now has a slug the people list didn't know about yet.
  if (board.slug) slugOf.set(chosen.id, board.slug);
  const pickerPeople: Person[] = staff.map((s) => ({ key: keyOf(s.id), label: s.name?.trim() || s.email }));
  const note = await prisma.weeklyGoalNote.findUnique({ where: { userId: chosen.id } });
  const rows = await prisma.task.findMany({
    where: { boardId: board.id, isWeeklyGoal: true },
    orderBy: [{ order: "asc" }, { createdAt: "asc" }],
  });
  const raisers = await namesByIds(rows.map((t) => t.createdById));

  const tasks: BoardTask[] = rows.map((t) => ({
    id: t.id,
    title: t.title,
    status: t.status as BoardTask["status"],
    description: t.description,
    deadline: t.deadline ? fmtDate(t.deadline) : null,
    deadlineISO: t.deadline ? t.deadline.toISOString().slice(0, 10) : null,
    assignedBy: t.createdById && t.createdById !== chosen.id ? raisers.get(t.createdById) ?? null : null,
    isAssigned: !!t.createdById && t.createdById !== chosen.id,
    starred: false,
    probability: t.probability,
    isWeeklyGoal: true,
    weekOf: t.deadline ? weekMondayOf(t.deadline) : t.weekOf ?? null,
    isSelfAssigned: !!t.createdById && t.createdById === chosen.id,
    campaignId: t.weeklyGoalCampaignId ?? null,
  }));

  return (
    <WeeklyGoalsPage
      people={pickerPeople}
      selectedKey={keyOf(chosen.id)}
      boardId={board.id}
      tasks={tasks}
      note={{
        personId: chosen.id,
        personName: chosen.name?.trim() || chosen.email,
        content: note?.content ?? "",
        updatedAt: note?.updatedAt.toISOString() ?? null,
        updatedBy: note?.updatedByName ?? null,
      }}
    />
  );
}

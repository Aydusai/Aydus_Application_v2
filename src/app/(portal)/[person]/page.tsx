import { notFound, redirect } from "next/navigation";
import { requireUser, can, boardSwitcherOptions, defaultBoardName, ensureDefaultBoard } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { loadBoardTasks, loadWeeklyGoals } from "../board-data";
import { PersonBoard } from "./person-board";
import SheetsPage from "../sheets/page";

/**
 * team.aydus.co/<firstname> - that person's Board: Weekly goals and Tasks on one
 * page. Yours always. Someone else's: View team boards opens and edits both
 * halves; Team Weekly Goals access opens the weekly goals half (plus the notepad).
 */
export default async function PersonBoardPage({
  params, searchParams,
}: {
  params: Promise<{ person: string }>;
  searchParams: Promise<{ view?: string; focus?: string }>;
}) {
  const user = await requireUser();
  const { person } = await params;
  const { view, focus } = await searchParams;

  const board = await prisma.board.findFirst({
    where: { slug: person, type: "DEFAULT" },
    select: { id: true, slug: true, ownerId: true, owner: { select: { id: true, name: true, email: true, userType: true, status: true, role: { select: { name: true } } } } },
  });
  if (!board) {
    // Projects share this address space: team.aydus.co/<project>.
    const project = await prisma.campaign.findUnique({ where: { slug: person }, select: { slug: true } });
    if (project) return SheetsPage({ searchParams: Promise.resolve({ space: person, k: "PROJECT" }) });
  }
  // A user id instead of a slug (someone whose board isn't made yet): make it, then use its address.
  if (!board) {
    const u = await prisma.user.findUnique({ where: { id: person }, select: { id: true, name: true, email: true, userType: true } });
    if (!u || u.userType === "EXTERNAL") notFound();
    const made = await ensureDefaultBoard(u);
    if (made.slug) redirect(`/${made.slug}`);
    notFound();
  }
  const owner = board.owner;
  if (!owner) notFound();

  const isSuper = user.role === "SUPER_ADMIN";
  const isOwn = owner.id === user.id;
  const staffOwner = owner.role.name !== "SUPER_ADMIN" && owner.userType === "EMPLOYEE";
  // Weekly goals: Team Weekly Goals access, or View team boards (which covers the whole Board).
  const canGoals = isOwn || isSuper || (staffOwner && (can(user, "weeklygoals.manage") || can(user, "kanban.view_team")));
  const canTasks = isOwn || isSuper || (staffOwner && can(user, "kanban.view_team"));
  if (!canGoals && !canTasks) redirect("/?denied=1");

  const [goals, tasks, switcher] = await Promise.all([
    canGoals ? loadWeeklyGoals(user, owner, board.id) : Promise.resolve(null),
    canTasks ? loadBoardTasks(user, board.id) : Promise.resolve(null),
    boardSwitcherOptions(user),
  ]);

  return (
    <PersonBoard
      title={isOwn ? "Board" : defaultBoardName(owner)}
      initialMode={view === "goals" || view === "tasks" ? view : null}
      focusId={focus ?? null}
      boardId={board.id}
      switcher={switcher}
      goals={goals}
      tasks={tasks && { boardId: tasks.boardId, boardName: tasks.boardName, isPersonal: tasks.isPersonal, isMyOwnBoard: tasks.isMyOwnBoard, canEdit: tasks.canEdit, tasks: tasks.tasks, statuses: tasks.statuses, canEditStatuses: tasks.canEditStatuses, priorities: tasks.priorities }}
    />
  );
}

import { notFound, redirect } from "next/navigation";
import { requireUser, can, boardSwitcherOptions, defaultBoardName, ensureDefaultBoard } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { loadBoardTasks, loadWeeklyGoals, personalBoardLevelFor } from "../board-data";
import { BoardStudio } from "./board-studio";
import SheetsPage from "../sheets/page";

/**
 * team.aydus.co/<firstname> - that person's Board: Weekly goals and Tasks on one
 * page. Yours always. Someone else's: their managers, "All team boards" and
 * people they gave edit access open and edit both halves; people they gave
 * view access only look; Team Weekly Goals access opens the weekly goals half.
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
    select: { id: true, slug: true, ownerId: true, isPrivate: true, members: { where: { userId: user.id }, select: { userId: true, level: true } }, owner: { select: { id: true, name: true, email: true, userType: true, status: true, role: { select: { name: true } } } } },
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
  // Managers, "All team boards" and people given edit access open and edit it;
  // people given view access open it and change nothing. A private board stays
  // limited to its owner, the people given access and the Super Admin.
  const level = await personalBoardLevelFor(user, board);
  const staffOwner = owner.role.name !== "SUPER_ADMIN" && owner.userType === "EMPLOYEE" && !board.isPrivate;
  // Weekly goals: also the older Team Weekly Goals access, on its own.
  const canGoals = level !== null || (staffOwner && can(user, "weeklygoals.manage"));
  const canTasks = level !== null;
  const goalsEdit = isOwn || isSuper || level === "EDIT" || (staffOwner && can(user, "weeklygoals.manage"));
  if (!canGoals && !canTasks) redirect("/?denied=1");

  const [goals, tasks, switcher] = await Promise.all([
    canGoals ? loadWeeklyGoals(user, owner, board.id) : Promise.resolve(null),
    canTasks ? loadBoardTasks(user, board.id) : Promise.resolve(null),
    boardSwitcherOptions(user),
  ]);

  // ?view= is from older links (the Board used to have two halves); both now
  // show on one page, so only ?focus= still means anything.
  void view;
  return (
    <BoardStudio
      title={defaultBoardName(owner)}
      ownerName={owner.name?.trim() || owner.email}
      ownerId={owner.id}
      viewerName={user.name?.trim() || user.email || "You"}
      focusId={focus ?? null}
      boardId={board.id}
      switcher={switcher}
      goals={goals && { boardId: goals.boardId, canEdit: goalsEdit, tasks: goals.tasks, note: goals.note, priorities: goals.priorities, canEditPriorities: goals.canEditPriorities }}
      tasks={tasks && { boardId: tasks.boardId, canEdit: tasks.canEdit, tasks: tasks.tasks, priorities: tasks.priorities, canEditStatuses: tasks.canEditStatuses }}
    />
  );
}

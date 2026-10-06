import { redirect } from "next/navigation";
import { requireUser, can, boardSwitcherOptions, ensureDefaultBoard, defaultBoardName, fmtDate, namesByIds, weekMondayOf } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { BoardView, type BoardTask } from "./kanban-client";

export default async function KanbanPage({
  searchParams,
}: {
  searchParams: Promise<{ b?: string }>;
}) {
  const user = await requireUser();
  const { b } = await searchParams;

  // No board chosen → land on the user's own personal board (create on first use).
  // External logins have no personal board - send them to their Spaces instead.
  if (!b) {
    if (user.userType === "EXTERNAL") redirect("/sheets");
    const mine = await ensureDefaultBoard({ id: user.id, name: user.name, email: user.email ?? "" });
    redirect(`/kanban?b=${mine.id}`);
  }

  const board = await prisma.board.findUnique({
    where: { id: b },
    include: {
      members: { select: { userId: true } },
      owner: { select: { id: true, name: true, email: true, userType: true, role: { select: { name: true } } } },
      tasks: {
        // Weekly goals live on the Weekly Goals page and tickets on Tickets, not here.
        where: { isWeeklyGoal: false, ticketId: null },
        orderBy: [{ status: "asc" }, { order: "asc" }, { createdAt: "asc" }],
        // Filtered to this viewer - a star is personal.
        include: { stars: { where: { userId: user.id }, select: { userId: true } } },
      },
    },
  });
  if (!board) redirect("/kanban");


  // Boards are private: a personal board is its owner's alone, and a shared
  // board is visible only to the people added to it. The Super Admin oversees
  // everything, and "View team boards" opens other people's personal boards.
  const isSuper = user.role === "SUPER_ADMIN";
  const isOwner = board.ownerId === user.id;
  const isMember = board.members.some((m) => m.userId === user.id);
  const own = board.type === "DEFAULT" ? isOwner : isMember;
  // "View team boards" reaches staff boards only - never the Super Admin's, and
  // never an external login's, matching who appears in the sidebar list.
  const viewableOwner =
    !!board.owner && board.owner.role.name !== "SUPER_ADMIN" && board.owner.userType === "EMPLOYEE";
  const viewsTeam = board.type === "DEFAULT" && viewableOwner && can(user, "kanban.view_team");
  if (!isSuper && !own && !viewsTeam) redirect("/?denied=1");

  // If the board has a slug and was opened by raw ?b= id, redirect to the clean URL.
  if (board.slug) redirect(`/kanban/${board.slug}`);

  // Personal board names always reflect the owner's current name.
  // Your own is just "Board"; anyone else's carries their name.
  const displayName =
    board.type === "DEFAULT" && board.ownerId === user.id
      ? "Board"
      : board.type === "DEFAULT" && board.owner ? defaultBoardName(board.owner) : board.name;
  const switcher = await boardSwitcherOptions(user);

  // "View team boards" only looks; see `editable` below for tasks the viewer added.
  const canEdit = isSuper || own;
  const isMyOwnBoard = board.type === "DEFAULT" && isOwner;

  // "Assigned by" is only worth saying when someone else put the task here - on
  // a personal board that means anyone but its owner; on a shared board, anyone
  // but the person looking at it.
  const raisers = await namesByIds(board.tasks.map((t) => t.createdById));
  const selfId = board.type === "DEFAULT" ? board.ownerId : user.id;

  const tasks: BoardTask[] = board.tasks.map((t) => ({
    id: t.id,
    title: t.title,
    status: t.status as BoardTask["status"],
    description: t.description,
    deadline: t.deadline ? fmtDate(t.deadline) : null,
    deadlineISO: t.deadline ? t.deadline.toISOString().slice(0, 10) : null,
    // A ticket always names who raised it, even when that's the board's owner.
    assignedBy: t.createdById && (t.ticketId || t.createdById !== selfId) ? raisers.get(t.createdById) ?? null : null,
    // Kept separate from assignedBy, which is null when the raiser's account is
    // gone - the task was still assigned, so the filter must not lose it.
    isAssigned: !!t.createdById && t.createdById !== selfId,
    starred: t.stars.length > 0,
    probability: t.probability,
    isWeeklyGoal: t.isWeeklyGoal,
    weekOf: t.isWeeklyGoal && t.deadline ? weekMondayOf(t.deadline) : t.weekOf ?? null,
    isSelfAssigned: !!t.createdById && t.createdById === selfId,
    campaignId: t.weeklyGoalCampaignId ?? null,
    editable: canEdit || t.createdById === user.id,
    isTicket: !!t.ticketId,
  }));

  return (
    <BoardView
      boardId={board.id}
      boardName={displayName}
      switcher={switcher}
      goalsHref={
        board.type !== "DEFAULT" ? null
          : board.ownerId === user.id ? "/weekly-goals"
          // Someone else's weekly goals need Team Weekly Goals access.
          : isSuper || can(user, "weeklygoals.manage") ? `/weekly-goals?p=${encodeURIComponent(board.slug ?? board.ownerId ?? "")}`
          : null
      }
      isPersonal={board.type === "DEFAULT"}
      isMyOwnBoard={isMyOwnBoard}
      canEdit={canEdit}
      tasks={tasks}
    />
  );
}

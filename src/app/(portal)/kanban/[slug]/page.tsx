import { redirect } from "next/navigation";
import { requireUser, can, boardSwitcherOptions, defaultBoardName, fmtDate, namesByIds, weekMondayOf } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { BoardView, type BoardTask } from "../kanban-client";

export default async function KanbanSlugPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const user = await requireUser();
  const { slug } = await params;

  const board = await prisma.board.findUnique({
    where: { slug },
    include: {
      members: { select: { userId: true } },
      owner: { select: { id: true, name: true, email: true, userType: true, role: { select: { name: true } } } },
      tasks: {
        // Weekly goals live on the Weekly Goals page and tickets on Tickets, not here.
        where: { isWeeklyGoal: false, ticketId: null },
        orderBy: [{ status: "asc" }, { order: "asc" }, { createdAt: "asc" }],
        include: { stars: { where: { userId: user.id }, select: { userId: true } } },
      },
    },
  });
  if (!board) redirect("/kanban");


  const isSuper = user.role === "SUPER_ADMIN";
  const isOwner = board.ownerId === user.id;
  const isMember = board.members.some((m) => m.userId === user.id);
  const own = board.type === "DEFAULT" ? isOwner : isMember;
  const viewableOwner =
    !!board.owner && board.owner.role.name !== "SUPER_ADMIN" && board.owner.userType === "EMPLOYEE";
  const viewsTeam = board.type === "DEFAULT" && viewableOwner && can(user, "kanban.view_team");
  if (!isSuper && !own && !viewsTeam) redirect("/?denied=1");

  // Your own is just "Board"; anyone else's carries their name.
  const displayName =
    board.type === "DEFAULT" && board.ownerId === user.id
      ? "Board"
      : board.type === "DEFAULT" && board.owner ? defaultBoardName(board.owner) : board.name;
  const switcher = await boardSwitcherOptions(user);

  // "View team boards" only looks; see `editable` below for tasks the viewer added.
  const canEdit = isSuper || own;
  const isMyOwnBoard = board.type === "DEFAULT" && isOwner;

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

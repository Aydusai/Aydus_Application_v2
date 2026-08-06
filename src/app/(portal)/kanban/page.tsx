import { redirect } from "next/navigation";
import { requireUser, can, ensureDefaultBoard, defaultBoardName, fmtDate, namesByIds } from "@/lib/core";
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
  // External logins have no personal board — send them to their Spaces instead.
  if (!b) {
    if (user.userType === "EXTERNAL") redirect("/sheets");
    const mine = await ensureDefaultBoard({ id: user.id, name: user.name, email: user.email ?? "" });
    redirect(`/kanban?b=${mine.id}`);
  }

  const board = await prisma.board.findUnique({
    where: { id: b },
    include: {
      members: { select: { userId: true } },
      owner: { select: { id: true, name: true, email: true } },
      tasks: {
        orderBy: [{ status: "asc" }, { order: "asc" }, { createdAt: "asc" }],
        // Filtered to this viewer — a star is personal.
        include: { stars: { where: { userId: user.id }, select: { userId: true } } },
      },
    },
  });
  if (!board) redirect("/kanban");

  // Boards are private: a personal board is its owner's alone, and a shared
  // board is visible only to the people added to it. The Super Admin oversees
  // everything and is the one exception.
  const isSuper = user.role === "SUPER_ADMIN";
  const isOwner = board.ownerId === user.id;
  const isMember = board.members.some((m) => m.userId === user.id);
  const canView = isSuper || (board.type === "DEFAULT" ? isOwner : isMember);
  if (!canView) redirect("/?denied=1");

  // Personal board names always reflect the owner's current name.
  const displayName =
    board.type === "DEFAULT" && board.owner ? defaultBoardName(board.owner) : board.name;

  // Whoever can view a board can edit its tasks (per product decision).
  const canEdit = canView;
  const isMyOwnBoard = board.type === "DEFAULT" && isOwner;

  // "Assigned by" is only worth saying when someone else put the task here — on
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
    assignedBy: t.createdById && t.createdById !== selfId ? raisers.get(t.createdById) ?? null : null,
    starred: t.stars.length > 0,
  }));

  return (
    <BoardView
      boardId={board.id}
      boardName={displayName}
      isPersonal={board.type === "DEFAULT"}
      isMyOwnBoard={isMyOwnBoard}
      canEdit={canEdit}
      tasks={tasks}
    />
  );
}

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { loadBoardTasks } from "../../board-data";
import { SharedBoard } from "../shared-board";

/** A shared board. A person's board here forwards to its Board at /<firstname>. */
export default async function KanbanSlugPage({ params }: { params: Promise<{ slug: string }> }) {
  const user = await requireUser();
  const { slug } = await params;

  const board = await prisma.board.findUnique({
    where: { slug },
    select: { id: true, type: true, members: { select: { userId: true } } },
  });
  if (!board) redirect("/kanban");
  if (board.type === "DEFAULT") redirect(`/${slug}`);

  // Shared boards are their members' (and the Super Admin's).
  const isSuper = user.role === "SUPER_ADMIN";
  if (!isSuper && !board.members.some((m) => m.userId === user.id)) redirect("/?denied=1");

  const [view, members] = await Promise.all([
    loadBoardTasks(user, board.id),
    prisma.boardMember.findMany({ where: { boardId: board.id }, select: { user: { select: { id: true, name: true, email: true, status: true } } } }),
  ]);
  if (!view) redirect("/kanban");
  const people = members
    .filter((m) => m.user.status === "ACTIVE")
    .map((m) => ({ id: m.user.id, name: m.user.name?.trim() || m.user.email || "Someone" }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <SharedBoard boardId={view.boardId} boardName={view.boardName} canEdit={view.canEdit} tasks={view.tasks}
      switcher={view.switcher} priorities={view.priorities} members={people} />
  );
}

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { loadBoardTasks } from "../../board-data";
import { BoardView } from "../kanban-client";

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

  const view = await loadBoardTasks(user, board.id);
  if (!view) redirect("/kanban");
  return <BoardView {...view} />;
}

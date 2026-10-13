import { redirect } from "next/navigation";
import { requireUser, ensureDefaultBoard } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { boardPath, loadBoardTasks } from "../board-data";
import { BoardView } from "./kanban-client";

/**
 * Old and id-based board addresses. A person's board lives at /<firstname>,
 * a shared board at /kanban/<name>; this forwards to them, and only renders a
 * shared board that has no name-based address yet.
 */
export default async function KanbanPage({ searchParams }: { searchParams: Promise<{ b?: string }> }) {
  const user = await requireUser();
  const { b } = await searchParams;

  if (!b) {
    if (user.userType === "EXTERNAL") redirect("/projects");
    const mine = await ensureDefaultBoard({ id: user.id, name: user.name, email: user.email ?? "" });
    if (mine.slug) redirect(`/${mine.slug}`);
    redirect(`/kanban?b=${mine.id}`);
  }

  const board = await prisma.board.findUnique({
    where: { id: b },
    select: { id: true, slug: true, type: true, members: { select: { userId: true } } },
  });
  if (!board) redirect("/kanban");
  if (board.slug) redirect(boardPath(board));

  // A shared board without a slug: members (and the Super Admin) only.
  const isSuper = user.role === "SUPER_ADMIN";
  if (board.type !== "CUSTOM" || (!isSuper && !board.members.some((m) => m.userId === user.id))) redirect("/?denied=1");
  const view = await loadBoardTasks(user, board.id);
  if (!view) redirect("/kanban");
  return <BoardView {...view} />;
}

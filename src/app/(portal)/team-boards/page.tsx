import { redirect } from "next/navigation";
import { requireUser } from "@/lib/core";
import { canSeeTeamBoards, loadTeamBoardTasks } from "../board-data";
import { SharedBoard } from "../kanban/shared-board";

/**
 * Team boards: the tasks and weekly goals of everyone whose board you can see,
 * in one table, from their personal Boards. Same people as the menu's Team
 * boards list (the people you manage, boards you were given access to, or
 * everyone with "All team boards"), and the same check on the server. There's
 * no "New task" here: work is added on the person's own Board (or with the
 * menu's Add task, which picks a person). Changes made from a row or the task
 * popup go through the usual task actions, which check access themselves.
 */
export default async function TeamBoardsPage() {
  const user = await requireUser();
  const { tasks, priorities, boardCount } = await loadTeamBoardTasks(user);
  if (!canSeeTeamBoards(user) && boardCount === 0) redirect("/?denied=1");
  // The "Board access" button (Administration > Team boards) is gone: each
  // person shares their own board from the menu now.
  return <SharedBoard boardId="team-boards" boardName="Team boards" canEdit={false} tasks={tasks} priorities={priorities} grouped />;
}

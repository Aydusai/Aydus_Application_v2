import { redirect } from "next/navigation";
import { requireUser } from "@/lib/core";
import { canSeeTeamBoards, loadTeamBoardTasks } from "../board-data";
import { SharedBoard } from "../kanban/shared-board";

/**
 * Team boards: every staff member's tasks and weekly goals in one table, from
 * their personal Boards. Same people as the menu's Team boards list, and the
 * same check on the server. There's no "New task" here: work is added on the
 * person's own Board (or with the menu's Add task, which picks a person).
 * Changes made from a row or the task popup go through the usual task actions,
 * which check access themselves.
 */
export default async function TeamBoardsPage() {
  const user = await requireUser();
  if (!canSeeTeamBoards(user)) redirect("/?denied=1");
  const { tasks, priorities } = await loadTeamBoardTasks(user);
  return <SharedBoard boardId="team-boards" boardName="Team boards" canEdit={false} tasks={tasks} priorities={priorities} grouped />;
}

import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, isAdminAccess } from "@/lib/core";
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
  // Admins: make a board private, or give someone access to it.
  const tools = isAdminAccess(user) ? (
    <Link href="/admin/boards" className="pg-btn">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
      Board access
    </Link>
  ) : null;
  return <SharedBoard boardId="team-boards" boardName="Team boards" canEdit={false} tasks={tasks} priorities={priorities} grouped tools={tools} />;
}

import { can, boardSwitcherOptions, personalBoardsVisibleWhere, defaultBoardName, fmtDate, namesByIds, weekMondayOf, loadGoalStatuses, goalStatusIdFor, priorityIdFor, type SessionUser } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import type { BoardTask } from "./kanban/kanban-client";
import type { PersonNote } from "./weekly-goals/weekly-goals-client";

/** Where a board lives: a person's board at /<slug>, a shared board at /kanban/<slug>. */
export function boardPath(b: { id: string; slug: string | null; type: string }): string {
  if (b.type === "DEFAULT") return b.slug ? `/${b.slug}` : `/kanban?b=${b.id}`;
  return b.slug ? `/kanban/${b.slug}` : `/kanban?b=${b.id}`;
}

const idsOf = (v: string | null) => (v ? v.split(",").map((x) => x.trim()).filter(Boolean) : []);
const assigneesOf = (v: string | null, names: Map<string, string>) =>
  idsOf(v).filter((id) => names.has(id)).map((id) => ({ id, name: names.get(id)! }));

/** Everything the Weekly goals half needs for one person's board. */
export async function loadWeeklyGoals(
  user: SessionUser,
  person: { id: string; name: string | null; email: string },
  boardId: string,
  opts?: { noNote?: boolean }
) {
  const isTeam = !opts?.noNote && (user.role === "SUPER_ADMIN" || can(user, "weeklygoals.manage"));
  const [note, rows, statuses, priorities] = await Promise.all([
    // The notepad is the team's notes about a person, so only team access sees it.
    isTeam ? prisma.weeklyGoalNote.findUnique({ where: { userId: person.id } }) : Promise.resolve(null),
    prisma.task.findMany({
      where: { boardId, isWeeklyGoal: true, deletedAt: null },
      orderBy: [{ order: "asc" }, { createdAt: "asc" }],
      include: { stars: { where: { userId: user.id }, select: { userId: true } } },
    }),
    loadGoalStatuses("GOAL"),
    loadGoalStatuses("PRIORITY"),
  ]);
  const raisers = await namesByIds([...rows.map((t) => t.createdById), ...rows.flatMap((t) => idsOf(t.assignedTo))]);

  const tasks: BoardTask[] = rows.map((t) => ({
    assignees: assigneesOf(t.assignedTo, raisers),
    id: t.id,
    title: t.title,
    status: t.status as BoardTask["status"],
    description: t.description,
    deadline: t.deadline ? fmtDate(t.deadline) : null,
    deadlineISO: t.deadline ? t.deadline.toISOString().slice(0, 10) : null,
    startDateISO: t.startDate ? t.startDate.toISOString().slice(0, 10) : null,
    goalStatusId: goalStatusIdFor(t, statuses),
    priorityId: priorityIdFor(t, priorities),
    assignedBy: t.createdById && t.createdById !== person.id ? raisers.get(t.createdById) ?? null : null,
    createdByName: t.createdById ? raisers.get(t.createdById) ?? null : null,
    createdById: t.createdById ?? null,
    isAssigned: !!t.createdById && t.createdById !== person.id,
    starred: t.stars.length > 0,
    probability: t.probability,
    isWeeklyGoal: true,
    weekOf: t.deadline ? weekMondayOf(t.deadline) : t.weekOf ?? null,
    isSelfAssigned: !!t.createdById && t.createdById === person.id,
    campaignId: t.weeklyGoalCampaignId ?? null,
    carriedToWeek: t.carriedToId ? t.carriedToWeek : null,
    carriedFromWeek: t.carriedFromWeek ?? null,
    order: t.order,
  }));

  const personNote: PersonNote | undefined = isTeam
    ? {
        personId: person.id,
        personName: person.name?.trim() || person.email,
        content: note?.content ?? "",
        updatedAt: note?.updatedAt.toISOString() ?? null,
        updatedBy: note?.updatedByName ?? null,
      }
    : undefined;

  // The status list is shared by every Board, so only team access edits it.
  const canEditPriorities = isTeam || can(user, "kanban.view_team");
  return { boardId, tasks, note: personNote, statuses, canEditStatuses: isTeam, priorities, canEditPriorities };
}

/** Everything the Tasks half needs for a board the caller may view (checked by the caller). */
export async function loadBoardTasks(user: SessionUser, boardId: string) {
  const board = await prisma.board.findUnique({
    where: { id: boardId },
    include: {
      members: { select: { userId: true } },
      owner: { select: { id: true, name: true, email: true, userType: true, role: { select: { name: true } } } },
      tasks: {
        // Weekly goals and tickets have their own pages.
        where: { isWeeklyGoal: false, ticketId: null, deletedAt: null },
        orderBy: [{ status: "asc" }, { order: "asc" }, { createdAt: "asc" }],
        include: { stars: { where: { userId: user.id }, select: { userId: true } } },
      },
    },
  });
  if (!board) return null;
  const [statuses, priorities] = await Promise.all([loadGoalStatuses("TASK"), loadGoalStatuses("PRIORITY")]);

  const isSuper = user.role === "SUPER_ADMIN";
  const isOwner = board.ownerId === user.id;
  const own = board.type === "DEFAULT" ? isOwner
    : board.type === "SPACE" && board.campaignId
      ? !!(await prisma.campaignMember.findFirst({ where: { campaignId: board.campaignId, userId: user.id }, select: { userId: true } }))
      : board.members.some((m) => m.userId === user.id);
  // "View team boards" edits anyone's personal board (staff only), like its owner.
  // A private board is closed to that; people an admin gave access edit it too.
  const viewsTeam =
    board.type === "DEFAULT" && (board.members.some((m) => m.userId === user.id) || (
      !!board.owner && board.owner.role.name !== "SUPER_ADMIN" && !board.isPrivate &&
      board.owner.userType === "EMPLOYEE" && can(user, "kanban.view_team")));
  const canEdit = isSuper || own || viewsTeam;
  const selfId = board.type === "DEFAULT" ? board.ownerId : user.id;
  const raisers = await namesByIds([...board.tasks.map((t) => t.createdById), ...board.tasks.flatMap((t) => idsOf(t.assignedTo))]);

  const tasks: BoardTask[] = board.tasks.map((t) => ({
    assignees: assigneesOf(t.assignedTo, raisers),
    id: t.id,
    title: t.title,
    status: t.status as BoardTask["status"],
    description: t.description,
    deadline: t.deadline ? fmtDate(t.deadline) : null,
    deadlineISO: t.deadline ? t.deadline.toISOString().slice(0, 10) : null,
    startDateISO: t.startDate ? t.startDate.toISOString().slice(0, 10) : null,
    goalStatusId: goalStatusIdFor(t, statuses),
    priorityId: priorityIdFor(t, priorities),
    assignedBy: t.createdById && (t.ticketId || t.createdById !== selfId) ? raisers.get(t.createdById) ?? null : null,
    createdByName: t.createdById ? raisers.get(t.createdById) ?? null : null,
    createdById: t.createdById ?? null,
    isAssigned: !!t.createdById && t.createdById !== selfId,
    starred: t.stars.length > 0,
    probability: t.probability,
    isWeeklyGoal: t.isWeeklyGoal,
    weekOf: t.weekOf ?? null,
    isSelfAssigned: !!t.createdById && t.createdById === selfId,
    campaignId: t.weeklyGoalCampaignId ?? null,
    editable: canEdit || t.createdById === user.id,
    isTicket: !!t.ticketId,
    carriedToWeek: t.carriedToId ? t.carriedToWeek : null,
    carriedFromWeek: t.carriedFromWeek ?? null,
    order: t.order,
  }));

  return {
    boardId: board.id,
    boardName:
      board.type === "DEFAULT" && isOwner ? "Board"
        : board.type === "DEFAULT" && board.owner ? defaultBoardName(board.owner) : board.name,
    switcher: await boardSwitcherOptions(user),
    isPersonal: board.type === "DEFAULT",
    isMyOwnBoard: board.type === "DEFAULT" && isOwner,
    canEdit,
    tasks,
    statuses,
    // The task status list is shared by every Board.
    canEditStatuses: isSuper || can(user, "weeklygoals.manage") || can(user, "kanban.view_team"),
    priorities,
  };
}

/**
 * Who sees Team boards: the menu's list of everyone's Boards and the
 * /team-boards page. The Super Admin, "View team boards" and "Team Weekly
 * Goals access" (the same rule the portal layout uses for the menu list).
 */
export function canSeeTeamBoards(user: SessionUser): boolean {
  return user.role === "SUPER_ADMIN" || can(user, "kanban.view_team") || can(user, "weeklygoals.manage");
}

/**
 * Every active staff member's tasks and weekly goals, from their personal
 * Boards, for /team-boards. The caller checks canSeeTeamBoards first. Each row
 * says whether the viewer may change it, mirroring the server actions' own
 * checks (which still decide); a goal carried into a later week shows once,
 * in its latest week.
 */
export async function loadTeamBoardTasks(user: SessionUser) {
  const boards = await prisma.board.findMany({
    where: {
      type: "DEFAULT",
      // Staff only: never the Super Admin's own account, never external logins,
      // and people who have left drop out (their work stays in the database).
      owner: { role: { name: { not: "SUPER_ADMIN" } }, status: "ACTIVE", userType: "EMPLOYEE" },
      // Private boards only for the people an admin gave access (and their owner).
      OR: [personalBoardsVisibleWhere(user), { ownerId: user.id }],
    },
    select: { id: true, ownerId: true, owner: { select: { id: true, name: true, email: true } } },
  });
  const ownerOf = new Map(boards.filter((b) => b.owner).map((b) => [b.id, b.owner!]));
  const [rows, taskStatuses, goalStatuses, priorities] = await Promise.all([
    prisma.task.findMany({
      where: { boardId: { in: [...ownerOf.keys()] }, ticketId: null, carriedToId: null, deletedAt: null },
      orderBy: [{ status: "asc" }, { deadline: "asc" }, { createdAt: "asc" }],
      include: { stars: { where: { userId: user.id }, select: { userId: true } } },
      take: 3000,
    }),
    loadGoalStatuses("TASK"),
    loadGoalStatuses("GOAL"),
    loadGoalStatuses("PRIORITY"),
  ]);
  const raisers = await namesByIds([...rows.map((t) => t.createdById), ...rows.flatMap((t) => idsOf(t.assignedTo))]);

  const isSuper = user.role === "SUPER_ADMIN";
  const viewsTeam = can(user, "kanban.view_team");
  const managesGoals = isSuper || can(user, "weeklygoals.manage");

  const tasks: BoardTask[] = rows.map((t) => {
    const owner = ownerOf.get(t.boardId)!;
    const ownerName = owner.name?.trim() || owner.email;
    const assigned = assigneesOf(t.assignedTo, raisers);
    const editable = isSuper || owner.id === user.id || viewsTeam || t.createdById === user.id || (t.isWeeklyGoal && managesGoals);
    return {
      // A task on someone's Board is theirs unless it names other people.
      assignees: assigned.length ? assigned : [{ id: owner.id, name: ownerName }],
      id: t.id,
      title: t.title,
      status: t.status as BoardTask["status"],
      description: t.description,
      deadline: t.deadline ? fmtDate(t.deadline) : null,
      deadlineISO: t.deadline ? t.deadline.toISOString().slice(0, 10) : null,
      startDateISO: t.startDate ? t.startDate.toISOString().slice(0, 10) : null,
      goalStatusId: goalStatusIdFor(t, t.isWeeklyGoal ? goalStatuses : taskStatuses),
      priorityId: priorityIdFor(t, priorities),
      assignedBy: t.createdById && t.createdById !== owner.id ? raisers.get(t.createdById) ?? null : null,
      createdByName: t.createdById ? raisers.get(t.createdById) ?? null : null,
      createdById: t.createdById ?? null,
      isAssigned: !!t.createdById && t.createdById !== owner.id,
      starred: t.stars.length > 0,
      probability: t.probability,
      isWeeklyGoal: t.isWeeklyGoal,
      weekOf: t.isWeeklyGoal && t.deadline ? weekMondayOf(t.deadline) : t.weekOf ?? null,
      isSelfAssigned: !!t.createdById && t.createdById === owner.id,
      campaignId: t.weeklyGoalCampaignId ?? null,
      editable,
      isTicket: false,
      carriedToWeek: null,
      carriedFromWeek: t.carriedFromWeek ?? null,
      order: t.order,
    };
  });

  return { tasks, priorities };
}

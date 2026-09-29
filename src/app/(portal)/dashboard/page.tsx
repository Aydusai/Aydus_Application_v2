import { redirect } from "next/navigation";
import { requireUser, namesByIds, fmtDate } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { AssignTaskButton, OnLeaveToday, AssignedTasks, type MyTask } from "./dashboard-client";
import { AddGoalButton } from "../sheets/goals-client";

/**
 * Dashboard: leave overview, assigned tasks, and quick access to create goals/tasks.
 * The full goal list lives at All Goals / Tasks (sidebar item below Dashboard).
 * External logins don't get a Dashboard.
 */
export default async function DashboardPage() {
  const user = await requireUser();
  if (user.userType === "EXTERNAL") redirect("/kanban");

  const isSuper = user.role === "SUPER_ADMIN";
  const todayDate = new Date();
  todayDate.setUTCHours(0, 0, 0, 0);

  const [campaigns, people, myBoard, onLeaveToday, upcomingLeave, assignedByMeRows] = await Promise.all([
    prisma.campaign.findMany({
      where: isSuper ? {} : { members: { some: { userId: user.id } } },
      orderBy: [{ order: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        members: {
          select: {
            user: { select: { name: true, email: true, userType: true, role: { select: { name: true } } } },
          },
        },
      },
    }),
    prisma.user.findMany({
      where: { status: "ACTIVE", userType: "EMPLOYEE", role: { name: { not: "SUPER_ADMIN" } } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, email: true },
    }),
    prisma.board.findUnique({
      where: { ownerId: user.id },
      select: {
        tasks: {
          where: { createdById: { not: user.id } },
          orderBy: [{ status: "asc" }, { createdAt: "desc" }],
          select: {
            id: true, title: true, description: true, status: true, deadline: true, createdById: true,
            stars: { where: { userId: user.id }, select: { userId: true } },
          },
        },
      },
    }),
    prisma.leaveRequest.findMany({
      where: { status: "APPROVED", startDate: { lte: todayDate }, endDate: { gte: todayDate } },
      select: { id: true, endDate: true, user: { select: { name: true, email: true } } },
      orderBy: { startDate: "asc" },
    }),
    prisma.leaveRequest.findMany({
      where: { status: "APPROVED", startDate: { gt: todayDate } },
      select: { id: true, startDate: true, endDate: true, user: { select: { name: true, email: true } } },
      orderBy: { startDate: "asc" },
      take: 20,
    }),
    prisma.task.findMany({
      where: { createdById: user.id, board: { type: "DEFAULT", ownerId: { not: user.id } } },
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      select: {
        id: true, title: true, description: true, status: true, deadline: true, createdById: true,
        board: { select: { owner: { select: { name: true, email: true } } } },
      },
      take: 200,
    }),
  ]);

  const boardTasks = myBoard?.tasks ?? [];
  const raiserNames = await namesByIds([
    ...boardTasks.map((t) => t.createdById),
    ...assignedByMeRows.map((t) => t.createdById),
  ]);

  const membersOf = (c: (typeof campaigns)[number]) =>
    c.members
      .filter((m) => m.user.role.name !== "SUPER_ADMIN" && (isSuper || m.user.userType !== "EXTERNAL"))
      .map((m) => m.user.name?.trim() || m.user.email)
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));

  const assignedByMe: (MyTask & { assignedTo: string | null })[] = assignedByMeRows.map((t) => ({
    id: t.id,
    title: t.title,
    description: t.description,
    status: t.status as MyTask["status"],
    deadline: t.deadline ? fmtDate(t.deadline) : null,
    deadlineISO: t.deadline ? t.deadline.toISOString().slice(0, 10) : null,
    assignedBy: null,
    starred: false,
    isAssigned: true,
    assignedTo: t.board.owner ? t.board.owner.name?.trim() || t.board.owner.email : null,
  }));

  const assignedToMe: MyTask[] = boardTasks.map((t) => ({
    id: t.id,
    title: t.title,
    description: t.description,
    status: t.status as MyTask["status"],
    deadline: t.deadline ? fmtDate(t.deadline) : null,
    deadlineISO: t.deadline ? t.deadline.toISOString().slice(0, 10) : null,
    assignedBy: t.createdById ? raiserNames.get(t.createdById) ?? null : null,
    starred: t.stars.length > 0,
    isAssigned: true,
  }));

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap", marginBottom: 30 }}>
        <h1 style={{ fontSize: "clamp(30px,5vw,42px)", margin: 0 }}>Dashboard.</h1>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <AddGoalButton spaces={campaigns.map((c) => ({ id: c.id, label: c.name, people: membersOf(c) }))} />
          <AssignTaskButton people={people.map((p) => ({ id: p.id, label: p.name?.trim() || p.email }))} />
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 20, alignItems: "start" }}>
        <div className="card" style={{ padding: "22px 22px 26px" }}>
          <OnLeaveToday
            today={onLeaveToday.map((l) => ({
              id: l.id,
              name: l.user.name?.trim() || l.user.email,
              when: `until ${fmtDate(l.endDate)}`,
            }))}
            upcoming={upcomingLeave.map((l) => ({
              id: l.id,
              name: l.user.name?.trim() || l.user.email,
              when: `${fmtDate(l.startDate)} → ${fmtDate(l.endDate)}`,
            }))}
          />
        </div>

        <div className="card" style={{ padding: "22px 22px 26px" }}>
          <AssignedTasks byYou={assignedByMe} toYou={assignedToMe} />
        </div>
      </div>
    </div>
  );
}

import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, namesByIds, fmtDate } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { AssignTaskButton, OnLeaveToday, AssignedTasks, type MyTask } from "./dashboard-client";
import { AddGoalButton, SpaceGoalsTable } from "../sheets/goals-client";
import { toGoalItem } from "../sheets/goal-item";
/**
 * Dashboard: leave overview, assigned tasks, and all goals across Campaign spaces.
 * Division goals are intentionally excluded — Campaigns is where goal tracking lives.
 * External logins don't get a Dashboard.
 */
export default async function DashboardPage() {
  const user = await requireUser();
  if (user.userType === "EXTERNAL") redirect("/kanban");

  const isSuper = user.role === "SUPER_ADMIN";
  const todayDate = new Date();
  todayDate.setUTCHours(0, 0, 0, 0);

  const [campaigns, people, myBoard, onLeaveToday, upcomingLeave, assignedByMeRows] = await Promise.all([
    // All spaces the user can see — full goals list, no owner filter.
    prisma.campaign.findMany({
      where: isSuper ? {} : { members: { some: { userId: user.id } } },
      orderBy: [{ order: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        kind: true,
        members: {
          select: {
            user: { select: { name: true, email: true, userType: true, role: { select: { name: true } } } },
          },
        },
        goals: {
          orderBy: { order: "asc" },
          include: { updates: { orderBy: { createdAt: "desc" }, take: 1 } },
        },
      },
    }),
    prisma.user.findMany({
      where: { status: "ACTIVE", userType: "EMPLOYEE", role: { name: { not: "SUPER_ADMIN" } } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, email: true },
    }),
    // Tasks on the user's own board that someone else assigned — "assigned to you".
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
    ...campaigns.flatMap((c) => c.goals.map((g) => g.createdById)),
    ...boardTasks.map((t) => t.createdById),
    ...assignedByMeRows.map((t) => t.createdById),
  ]);

  const membersOf = (c: (typeof campaigns)[number]) =>
    c.members
      .filter((m) => m.user.role.name !== "SUPER_ADMIN" && (isSuper || m.user.userType !== "EXTERNAL"))
      .map((m) => m.user.name?.trim() || m.user.email)
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));

  // Only Campaign-kind spaces appear in the All Goals/Tasks table.
  const campaignSpaces = campaigns.filter((c) => c.kind === "CAMPAIGN");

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

      {/* Two cards side by side: leave overview + assigned tasks. */}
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

      {/* All Goals / Tasks — every goal across Campaign spaces. */}
      <div style={{ marginTop: 48 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
          <h2 style={{ fontSize: 24, margin: 0, letterSpacing: "-0.01em" }}>All Goals / Tasks</h2>
          <Link href="/sheets/goals" style={{ fontSize: 13, color: "var(--soft)", textDecoration: "none" }}>
            See full view →
          </Link>
        </div>

        {campaignSpaces.length === 0 ? (
          <p className="muted serif" style={{ fontSize: 16 }}>
            No campaigns yet — create one with the &ldquo;+&rdquo; next to Campaigns in the sidebar.
          </p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 48 }}>
            {campaignSpaces.map((c) => (
              <div key={c.id}>
                <div style={{ display: "flex", alignItems: "baseline", gap: 12, marginBottom: 16 }}>
                  <Link
                    href={`/sheets?c=${c.id}`}
                    style={{ fontSize: 17, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", textDecoration: "none", color: "var(--ink)" }}
                  >
                    {c.name}
                  </Link>
                  <span className="faint" style={{ fontSize: 12 }}>{c.goals.length} goal{c.goals.length !== 1 ? "s" : ""}</span>
                </div>
                <SpaceGoalsTable
                  campaignId={c.id}
                  goals={c.goals.map((g) => toGoalItem(g, raiserNames))}
                  people={membersOf(c)}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

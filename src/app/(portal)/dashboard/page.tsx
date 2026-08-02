import { redirect } from "next/navigation";
import { requireUser } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { AddTaskButton } from "./dashboard-client";

/**
 * Every employee's landing page. Deliberately empty for now — the only thing on
 * it is raising a task, which fans out to people's boards and to spaces.
 * External logins are client/contractor accounts and don't get one.
 */
export default async function DashboardPage() {
  const user = await requireUser();
  if (user.userType === "EXTERNAL") redirect("/kanban");

  const isSuper = user.role === "SUPER_ADMIN";

  const [campaigns, people] = await Promise.all([
    // Only spaces this person can actually file work into.
    prisma.campaign.findMany({
      where: isSuper ? {} : { members: { some: { userId: user.id } } },
      orderBy: [{ order: "asc" }, { name: "asc" }],
      select: { id: true, name: true },
    }),
    // Anyone with a personal board to receive the task. The Super Admin is the
    // portal's own account rather than a member of staff, so it's left out of
    // assignee lists here as it is everywhere else.
    prisma.user.findMany({
      where: { status: "ACTIVE", userType: "EMPLOYEE", role: { name: { not: "SUPER_ADMIN" } } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, email: true },
    }),
  ]);

  return (
    <div style={{ maxWidth: 860 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap", marginBottom: 30 }}>
        <h1 style={{ fontSize: "clamp(30px,5vw,42px)", margin: 0 }}>Dashboard.</h1>
        <AddTaskButton
          spaces={campaigns.map((c) => ({ id: c.id, label: c.name }))}
          people={people.map((p) => ({ id: p.id, label: p.name?.trim() || p.email }))}
        />
      </div>

      <div className="card" style={{ padding: "44px 26px", textAlign: "center" }}>
        <p className="serif muted" style={{ fontSize: 17, margin: 0, maxWidth: "42ch", marginInline: "auto" }}>
          Nothing here yet. Use <strong>Add Task</strong> to raise work onto someone’s
          Kanban board, into a space as a goal, or both at once.
        </p>
      </div>
    </div>
  );
}

import { redirect } from "next/navigation";
import { requireUser, can, fmtDate } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { RaiseTicketButton, TicketRow, type TicketItem, type TicketStatus } from "./tickets-client";

/**
 * The tickets you raised and the ones you were given, in one list.
 *
 * One permission covers both: if you can raise a ticket you can see your own,
 * and being assigned one you couldn't read would be pointless. Nobody sees
 * anyone else's.
 */
const firstName = (u: { name: string | null; email: string }) => (u.name?.trim() || u.email).split(/\s+/)[0];
/** "3:45pm", in India time — the team's clock, not the server's. */
const timeIST = (d: Date) =>
  d.toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true }).replace(" ", "").toLowerCase();

export default async function TicketsPage() {
  const user = await requireUser();
  if (!can(user, "tickets.create")) redirect("/?denied=1");

  const [tickets, people] = await Promise.all([
    prisma.ticket.findMany({
      where: { OR: [{ raisedById: user.id }, { assignees: { some: { userId: user.id } } }] },
      include: {
        raisedBy: { select: { name: true, email: true } },
        assignees: { select: { userId: true, user: { select: { name: true, email: true } } } },
        comments: { orderBy: { createdAt: "asc" }, select: { id: true, authorName: true, body: true, createdAt: true } },
      },
      // Open ones first, then newest — what still needs attention leads.
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      take: 300,
    }),
    // Who a ticket can be handed to. The Super Admin is the portal's own account
    // rather than a member of staff, so it stays out of assignee lists here as
    // it does everywhere else.
    prisma.user.findMany({
      where: { status: "ACTIVE", userType: "EMPLOYEE", role: { name: { not: "SUPER_ADMIN" } } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, email: true },
    }),
  ]);

  const items: TicketItem[] = tickets.map((t) => ({
    id: t.id,
    title: t.title,
    description: t.description,
    deadline: t.deadline ? fmtDate(t.deadline) : null,
    status: t.status as TicketStatus,
    resolution: t.resolution,
    raisedBy: firstName(t.raisedBy),
    raisedOn: `${fmtDate(t.createdAt)} · ${timeIST(t.createdAt)}`,
    comments: t.comments.map((c) => ({ id: c.id, author: c.authorName, body: c.body, when: `${fmtDate(c.createdAt)} · ${timeIST(c.createdAt)}` })),
    assignedTo: t.assignees.map((a) => a.user.name?.trim() || a.user.email),
    // Both sides can resolve; only the raiser can delete.
    canChange: t.raisedById === user.id || t.assignees.some((a) => a.userId === user.id),
    canDelete: t.raisedById === user.id,
  }));

  const open = items.filter((t) => t.status !== "RESOLVED");
  const closed = items.filter((t) => t.status === "RESOLVED");

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap", marginBottom: 10 }}>
        <h1 style={{ fontSize: "clamp(30px,5vw,42px)", margin: 0 }}>Tickets</h1>
        <RaiseTicketButton people={people.map((p) => ({ id: p.id, label: p.name?.trim() || p.email }))} />
      </div>
      <p className="serif muted" style={{ fontSize: 18, margin: "0 0 26px" }}>
        The tickets you’ve raised and the ones assigned to you.
      </p>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))", gap: 20, alignItems: "start" }}>
        <TicketColumn title="Open tickets" count={open.length} empty="Nothing open right now.">
          {open.map((t) => <TicketRow key={t.id} ticket={t} />)}
        </TicketColumn>
        <TicketColumn title="Closed tickets" count={closed.length} empty="No closed tickets yet.">
          {closed.map((t) => <TicketRow key={t.id} ticket={t} />)}
        </TicketColumn>
      </div>
    </div>
  );
}

function TicketColumn({ title, count, empty, children }: { title: string; count: number; empty: string; children: React.ReactNode }) {
  return (
    <div style={{ background: "var(--panel)", border: "1px solid var(--line)", borderRadius: 16, padding: "18px 16px 2px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
        <h2 style={{ fontSize: 17, margin: 0 }}>{title}</h2>
        <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", minWidth: 22, height: 22, padding: "0 6px", borderRadius: 999, background: "var(--line)", fontSize: 11.5, fontWeight: 700 }}>{count}</span>
      </div>
      {count === 0 ? (
        <p className="serif muted" style={{ fontSize: 15.5, margin: "4px 0 16px" }}>{empty}</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12, paddingBottom: 16 }}>{children}</div>
      )}
    </div>
  );
}

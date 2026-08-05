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
export default async function TicketsPage() {
  const user = await requireUser();
  if (!can(user, "tickets.create")) redirect("/?denied=1");

  const [tickets, people] = await Promise.all([
    prisma.ticket.findMany({
      where: { OR: [{ raisedById: user.id }, { assignedToId: user.id }] },
      include: {
        raisedBy: { select: { name: true, email: true } },
        assignedTo: { select: { name: true, email: true } },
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
    raisedBy: t.raisedBy.name?.trim() || t.raisedBy.email,
    raisedOn: fmtDate(t.createdAt),
    assignedTo: t.assignedTo ? t.assignedTo.name?.trim() || t.assignedTo.email : null,
    // Both sides of a ticket can resolve or remove it.
    canChange: t.raisedById === user.id || t.assignedToId === user.id,
  }));

  return (
    <div style={{ maxWidth: 860 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap", marginBottom: 10 }}>
        <h1 style={{ fontSize: "clamp(30px,5vw,42px)", margin: 0 }}>Tickets.</h1>
        <RaiseTicketButton people={people.map((p) => ({ id: p.id, label: p.name?.trim() || p.email }))} />
      </div>
      <p className="serif muted" style={{ fontSize: 18, margin: "0 0 26px" }}>
        The tickets you’ve raised and the ones assigned to you, unresolved first.
      </p>

      {items.length === 0 ? (
        <div className="card" style={{ padding: "40px 26px", textAlign: "center" }}>
          <p className="serif muted" style={{ fontSize: 17, margin: 0 }}>
            No tickets yet. Raise one when something needs attention.
          </p>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {items.map((t) => <TicketRow key={t.id} ticket={t} />)}
        </div>
      )}
    </div>
  );
}

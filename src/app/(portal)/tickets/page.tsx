import { redirect } from "next/navigation";
import { requireUser, can, fmtDate } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { RaiseTicketButton, TicketRow, type TicketItem, type TicketStatus } from "./tickets-client";

/**
 * Two audiences on one screen:
 *   "Raise ticket"     — raise them, and see your own
 *   "View all tickets" — see everyone's
 * Someone can hold both; the query widens rather than the page changing shape.
 */
export default async function TicketsPage() {
  const user = await requireUser();
  const canRaise = can(user, "tickets.create");
  const canViewAll = can(user, "tickets.view_all");
  if (!canRaise && !canViewAll) redirect("/?denied=1");

  const tickets = await prisma.ticket.findMany({
    where: canViewAll ? {} : { raisedById: user.id },
    include: { raisedBy: { select: { name: true, email: true } } },
    // Open ones first, then newest — what still needs attention leads.
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    take: 300,
  });

  const items: TicketItem[] = tickets.map((t) => ({
    id: t.id,
    title: t.title,
    description: t.description,
    deadline: t.deadline ? fmtDate(t.deadline) : null,
    status: t.status as TicketStatus,
    raisedBy: t.raisedBy.name?.trim() || t.raisedBy.email,
    raisedOn: fmtDate(t.createdAt),
    canChange: t.raisedById === user.id || canViewAll,
  }));

  return (
    <div style={{ maxWidth: 860 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap", marginBottom: 10 }}>
        <h1 style={{ fontSize: "clamp(30px,5vw,42px)", margin: 0 }}>Tickets.</h1>
        {canRaise && <RaiseTicketButton />}
      </div>
      <p className="serif muted" style={{ fontSize: 18, margin: "0 0 26px" }}>
        {canViewAll ? "Every ticket raised, unresolved first." : "The tickets you’ve raised, unresolved first."}
      </p>

      {items.length === 0 ? (
        <div className="card" style={{ padding: "40px 26px", textAlign: "center" }}>
          <p className="serif muted" style={{ fontSize: 17, margin: 0 }}>
            {canRaise ? "No tickets yet. Raise one when something needs attention." : "No tickets have been raised yet."}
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

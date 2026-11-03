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
/** "3:45pm", in India time - the team's clock, not the server's. */
const timeIST = (d: Date) =>
  d.toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true }).replace(" ", "").toLowerCase();

export default async function TicketsPage({ searchParams }: { searchParams: Promise<{ focus?: string }> }) {
  const { focus } = await searchParams;
  const user = await requireUser();
  if (user.userType === "EXTERNAL") redirect("/");
  const seesAll = user.role === "SUPER_ADMIN" || can(user, "tickets.view_all");

  const [tickets] = await Promise.all([
    prisma.ticket.findMany({
      // Your own tickets - or everyone's, with "See all tickets".
      where: seesAll ? {} : { raisedById: user.id },
      include: {
        raisedBy: { select: { name: true, email: true } },
        comments: { orderBy: { createdAt: "asc" }, select: { id: true, authorName: true, body: true, createdAt: true } },
      },
      // Open ones first, then newest - what still needs attention leads.
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      take: 300,
    }),
  ]);

  // Today in India time, to mark open tickets past their deadline.
  const todayIST = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const items: TicketItem[] = tickets.map((t) => ({
    id: t.id,
    title: t.title,
    description: t.description,
    deadline: t.deadline ? fmtDate(t.deadline) : null,
    overdue: !!t.deadline && t.status !== "RESOLVED" && t.deadline.toISOString().slice(0, 10) < todayIST,
    status: t.status as TicketStatus,
    resolution: t.resolution,
    raisedBy: firstName(t.raisedBy),
    raisedOn: `${fmtDate(t.createdAt)} · ${timeIST(t.createdAt)}`,
    comments: t.comments.map((c) => ({ id: c.id, author: c.authorName, body: c.body, when: `${fmtDate(c.createdAt)} · ${timeIST(c.createdAt)}` })),
    // The raiser and "See all tickets" can resolve and comment; only the raiser deletes.
    canChange: t.raisedById === user.id || seesAll,
    canDelete: t.raisedById === user.id,
  }));

  const open = items.filter((t) => t.status !== "RESOLVED");
  const closed = items.filter((t) => t.status === "RESOLVED");

  return (
    <div className="studio-page fl-page" style={{ maxWidth: 800, gap: 28 }}>
      <header className="fl-head" style={{ alignItems: "flex-start" }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <h1 className="fl-title">Tickets</h1>
          <p className="fl-sub" style={{ fontSize: 12.5 }}>
            {seesAll ? "Every ticket raised across the team. Anything that needs attention, in one place." : "The tickets you've raised. Anything that needs attention, in one place."}
          </p>
        </div>
        <RaiseTicketButton />
      </header>

      <TicketSection id="open-h" title="Open" count={open.length} empty="Nothing open right now.">
        {open.map((t) => <TicketRow key={t.id} ticket={t} highlighted={t.id === focus} />)}
      </TicketSection>
      <TicketSection id="closed-h" title="Closed" count={closed.length} empty="No closed tickets yet.">
        {closed.map((t) => <TicketRow key={t.id} ticket={t} highlighted={t.id === focus} />)}
      </TicketSection>
    </div>
  );
}

function TicketSection({ id, title, count, empty, children }: { id: string; title: string; count: number; empty: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <div className="ops-sec-head">
        <h2 id={id} className="fl-h">{title}</h2>
        <span className="n">{count}</span>
      </div>
      {count === 0 ? <p className="fl-empty" style={{ margin: 0, textAlign: "left", padding: "12px 0" }}>{empty}</p> : children}
    </section>
  );
}

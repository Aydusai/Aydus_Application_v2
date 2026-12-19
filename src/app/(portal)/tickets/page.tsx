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

/** "22 Dec", with the year only when it isn't this one. */
const shortDate = (d: Date) => {
  const s = fmtDate(d);
  return d.getUTCFullYear() === new Date().getUTCFullYear() ? s.replace(/ \d{4}$/, "") : s;
};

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
        comments: { orderBy: { createdAt: "asc" }, select: { id: true, authorId: true, authorName: true, body: true, createdAt: true } },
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
    deadlineShort: t.deadline ? shortDate(t.deadline) : null,
    overdue: !!t.deadline && t.status !== "RESOLVED" && t.deadline.toISOString().slice(0, 10) < todayIST,
    status: t.status as TicketStatus,
    resolution: t.resolution,
    raisedBy: firstName(t.raisedBy),
    raisedByName: t.raisedBy.name?.trim() || t.raisedBy.email,
    raisedById: t.raisedById,
    raisedOn: `${fmtDate(t.createdAt)} · ${timeIST(t.createdAt)}`,
    comments: t.comments.map((c) => ({ id: c.id, authorId: c.authorId, author: c.authorName, body: c.body, when: `${fmtDate(c.createdAt)} · ${timeIST(c.createdAt)}` })),
    // The raiser and "See all tickets" can resolve and comment; only the raiser deletes.
    canChange: t.raisedById === user.id || seesAll,
    canDelete: t.raisedById === user.id,
  }));

  const open = items.filter((t) => t.status !== "RESOLVED");
  const closed = items.filter((t) => t.status === "RESOLVED");

  return (
    <div className="pg">
      <header className="pg-head">
        <h1 className="pg-title">Tickets</h1>
        <RaiseTicketButton />
      </header>
      <div className="pg-body">
        <TicketSection id="open-h" icon="open" title="Open" count={open.length} empty="Nothing open right now.">
          {open.map((t) => <TicketRow key={t.id} ticket={t} highlighted={t.id === focus} />)}
        </TicketSection>
        <TicketSection id="closed-h" icon="closed" title="Closed" count={closed.length} empty="No closed tickets yet.">
          {closed.map((t) => <TicketRow key={t.id} ticket={t} highlighted={t.id === focus} />)}
        </TicketSection>
      </div>
    </div>
  );
}

const SECTION_ICONS = {
  open: <path d="M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4z" />,
  closed: <><circle cx="12" cy="12" r="9" /><path d="m8.5 12.5 2.5 2.5 4.5-5" /></>,
};

function TicketSection({ id, icon, title, count, empty, children }: { id: string; icon: keyof typeof SECTION_ICONS; title: string; count: number; empty: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="pg-card">
      <div className="pg-card-head">
        <span className="pg-ico" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{SECTION_ICONS[icon]}</svg>
        </span>
        <div className="pg-card-titles">
          <h2 id={id} className="pg-card-title">{title}</h2>
          <div className="pg-card-sub">{count} {count === 1 ? "ticket" : "tickets"}</div>
        </div>
      </div>
      {count === 0 ? <p className="pg-empty">{empty}</p> : children}
    </section>
  );
}

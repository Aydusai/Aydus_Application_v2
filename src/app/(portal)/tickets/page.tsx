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
    // The raiser and "See all tickets" can resolve and comment; only the raiser deletes.
    canChange: t.raisedById === user.id || seesAll,
    canDelete: t.raisedById === user.id,
  }));

  const open = items.filter((t) => t.status !== "RESOLVED");
  const closed = items.filter((t) => t.status === "RESOLVED");

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap", marginBottom: 10 }}>
        <h1 style={{ fontSize: "clamp(30px,5vw,42px)", margin: 0 }}>Tickets</h1>
        <RaiseTicketButton />
      </div>
      <p className="serif muted" style={{ fontSize: 18, margin: "0 0 26px" }}>
        {seesAll ? "Every ticket raised across the team." : "The tickets you’ve raised."}
      </p>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))", gap: 20, alignItems: "start" }}>
        <TicketColumn title="Open tickets" count={open.length} empty="Nothing open right now.">
          {open.map((t) => <TicketRow key={t.id} ticket={t} highlighted={t.id === focus} />)}
        </TicketColumn>
        <TicketColumn title="Closed tickets" count={closed.length} empty="No closed tickets yet.">
          {closed.map((t) => <TicketRow key={t.id} ticket={t} highlighted={t.id === focus} />)}
        </TicketColumn>
      </div>
    </div>
  );
}

function TicketColumn({ title, count, empty, children }: { title: string; count: number; empty: string; children: React.ReactNode }) {
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
        <h2 style={{ fontSize: 17, margin: 0 }}>{title}</h2>
        <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", minWidth: 22, height: 22, padding: "0 7px", borderRadius: 999, background: "var(--panel)", border: "1px solid var(--line)", color: "var(--soft)", fontSize: 11.5, fontWeight: 700 }}>{count}</span>
      </div>
      {count === 0 ? (
        <div className="card" style={{ padding: "22px 20px", textAlign: "center" }}>
          <p className="serif muted" style={{ fontSize: 15.5, margin: 0 }}>{empty}</p>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>{children}</div>
      )}
    </div>
  );
}

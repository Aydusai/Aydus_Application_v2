import { redirect } from "next/navigation";
import { requireUser, fmtDate, ticketVisibleWhere } from "@/lib/core";
import { prisma } from "@/lib/prisma";
import { RaiseTicketButton, TicketRow, type TicketItem, type TicketStatus, type TicketPerson } from "./tickets-client";

/**
 * The tickets you raised and the ones you were given, in one list.
 *
 * A ticket is seen only by whoever raised it and the people assigned to it -
 * nobody else, Super Admins included. The actions check the same rule.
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

  const [tickets, team] = await Promise.all([
    prisma.ticket.findMany({
      where: ticketVisibleWhere(user.id),
      include: {
        raisedBy: { select: { name: true, email: true } },
        assignedTo: { select: { id: true, name: true, email: true } },
        assignees: { orderBy: { createdAt: "asc" }, select: { userId: true, createdAt: true, user: { select: { name: true, email: true } } } },
        comments: { orderBy: { createdAt: "asc" }, select: { id: true, authorId: true, authorName: true, body: true, mentions: true, createdAt: true } },
      },
      // Open ones first, then newest - what still needs attention leads.
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      take: 300,
    }),
    // Who a ticket can be given to: active internal staff, as "Add task" offers.
    prisma.user.findMany({
      where: { status: "ACTIVE", userType: "EMPLOYEE", role: { name: { not: "SUPER_ADMIN" } } },
      select: { id: true, name: true, email: true },
      orderBy: { name: "asc" },
    }),
  ]);
  const people: TicketPerson[] = team.map((u) => ({ id: u.id, name: u.name?.trim() || u.email }));

  // "Sathya added Kabir": who put whom on each ticket, from the audit trail.
  const assignLogs = tickets.length
    ? await prisma.auditLog.findMany({
        where: { action: "ticket.assign", target: { in: tickets.map((t) => t.id) } },
        orderBy: { createdAt: "asc" },
        select: { id: true, target: true, meta: true, createdAt: true },
      })
    : [];
  const logsByTicket = new Map<string, { id: string; by: string; userIds: string[]; names: string[]; at: Date }[]>();
  for (const l of assignLogs) {
    let m: { by?: string; userIds?: string[]; names?: string[] } = {};
    try { m = JSON.parse(l.meta || "{}"); } catch { /* unreadable entry: skip */ }
    if (!l.target || !Array.isArray(m.userIds)) continue;
    const list = logsByTicket.get(l.target) ?? [];
    list.push({ id: l.id, by: m.by || "Someone", userIds: m.userIds, names: Array.isArray(m.names) ? m.names : [], at: l.createdAt });
    logsByTicket.set(l.target, list);
  }
  const first = (n: string) => n.trim().split(/\s+/)[0];
  const joinNames = (ns: string[]) => (ns.length <= 1 ? ns.join("") : `${ns.slice(0, -1).join(", ")} and ${ns[ns.length - 1]}`);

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
    assignees: assigneesOf(t),
    comments: historyOf(t),
    // Everyone who can see it (raiser and assignees) can resolve and comment; only the raiser deletes.
    canChange: true,
    canDelete: t.raisedById === user.id,
  }));

  function assigneesOf(t: (typeof tickets)[number]): TicketPerson[] {
    const out = t.assignees.map((a) => ({ id: a.userId, name: a.user.name?.trim() || a.user.email }));
    if (t.assignedTo && !out.some((a) => a.id === t.assignedTo!.id)) out.unshift({ id: t.assignedTo.id, name: t.assignedTo.name?.trim() || t.assignedTo.email });
    return out;
  }

  /** Comments and "who was added when", oldest first. */
  function historyOf(t: (typeof tickets)[number]): TicketItem["comments"] {
    const when = (d: Date) => `${fmtDate(d)} · ${timeIST(d)}`;
    const rows: (TicketItem["comments"][number] & { at: number })[] = t.comments.map((c) => ({
      id: c.id, authorId: c.authorId ?? undefined, author: c.authorName, body: c.body, when: when(c.createdAt), at: c.createdAt.getTime(),
      mentions: mentionsOf(c.mentions),
    }));
    const logs = logsByTicket.get(t.id) ?? [];
    const logged = new Set(logs.flatMap((l) => l.userIds));
    for (const l of logs) {
      rows.push({ id: `add-${l.id}`, author: l.by, body: `${first(l.by)} added ${joinNames(l.names.map(first))}`, when: when(l.at), at: l.at.getTime(), system: true });
    }
    // Added before this was recorded: the date they were put on it is still known.
    for (const a of t.assignees) {
      if (logged.has(a.userId)) continue;
      const name = a.user.name?.trim() || a.user.email;
      rows.push({ id: `add-${a.userId}`, author: name, body: `${first(name)} was added`, when: when(a.createdAt), at: a.createdAt.getTime(), system: true });
    }
    return rows.sort((a, b) => a.at - b.at).map(({ at: _at, ...r }) => r);
  }

  /** Stored as [{ id, name }]; anything else (older comments) reads as none. */
  function mentionsOf(v: unknown): TicketPerson[] | undefined {
    if (!Array.isArray(v)) return undefined;
    const out = v.filter((m): m is TicketPerson => !!m && typeof m.id === "string" && typeof m.name === "string" && !!m.name);
    return out.length ? out : undefined;
  }

  const open = items.filter((t) => t.status !== "RESOLVED");
  const closed = items.filter((t) => t.status === "RESOLVED");

  return (
    <div className="pg">
      <header className="pg-head">
        <h1 className="pg-title">Tickets</h1>
        <RaiseTicketButton people={people} />
      </header>
      <div className="pg-body">
        <TicketSection id="open-h" icon="open" title="Open" count={open.length} empty="Nothing open right now.">
          {open.map((t) => <TicketRow key={t.id} ticket={t} people={people} highlighted={t.id === focus} />)}
        </TicketSection>
        <TicketSection id="closed-h" icon="closed" title="Closed" count={closed.length} empty="No closed tickets yet.">
          {closed.map((t) => <TicketRow key={t.id} ticket={t} people={people} highlighted={t.id === focus} />)}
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

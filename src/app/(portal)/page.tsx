import Link from "next/link";
import { requireUser, can } from "@/lib/core";

export default async function Dashboard() {
  const user = await requireUser();
  const firstName = (user.name || "there").split(" ")[0];

  const modules = [
    {
      href: "/timeoff",
      title: "Time Off",
      desc: "Request leave, track your balance, and get approvals.",
      show: can(user, "timeoff.request") || can(user, "timeoff.view_all"),
      status: "Live",
    },
    {
      href: "/admin",
      title: "Administration",
      desc: "Manage employees, roles, and permissions.",
      show: can(user, "users.manage") || can(user, "permissions.manage") || can(user, "roles.assign"),
      status: "Live",
    },
    {
      href: "/kanban",
      title: "Kanban Boards",
      desc: "Interactive Kanban boards for team campaigns, tasks, and project tracking.",
      show: can(user, "kanban.view"),
      status: "Live",
    },
  ].filter((m) => m.show);

  return (
    <div>
      <div className="eyebrow">
        <span>Aydus</span>
        <span className="dot" />
        <span>Portal</span>
      </div>

      <h1 style={{ fontSize: "clamp(32px, 5vw, 44px)", margin: "16px 0 8px" }}>
        Welcome, {firstName}.
      </h1>
      <p className="serif muted" style={{ fontSize: 18, maxWidth: "48ch", margin: "0 0 40px" }}>
        Everything Aydus runs on, in one place. Pick where you’d like to go.
      </p>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
          gap: 18,
        }}
      >
        {modules.map((m) => {
          const soon = m.status === "Soon";
          const Inner = (
            <div
              className="card"
              style={{
                padding: "24px 22px",
                height: "100%",
                opacity: soon ? 0.6 : 1,
                transition: "border-color .18s, transform .18s",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 10 }}>
                <h2 style={{ fontSize: 22 }}>{m.title}</h2>
                <span className={soon ? "badge" : "badge badge-ok"}>{m.status}</span>
              </div>
              <p className="muted" style={{ fontSize: 14, margin: "10px 0 0", lineHeight: 1.5 }}>
                {m.desc}
              </p>
            </div>
          );
          return soon ? (
            <div key={m.title}>{Inner}</div>
          ) : (
            <Link key={m.title} href={m.href} style={{ textDecoration: "none" }}>
              {Inner}
            </Link>
          );
        })}
      </div>
    </div>
  );
}

"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { PersonAvatar } from "../avatar";
import { CardHead, Icon, StatusPill, plural } from "./ui";
import type { AccessPersonRow } from "@/lib/access/queries";

const STAGES: [string, string][] = [
  ["all", "All"], ["PRE_JOINING", "Pre-joining"], ["READY", "Ready to onboard"], ["ONBOARDED", "Onboarded"],
  ["ACCESS_LEFT", "Exited, access left"], ["EXITED", "Exited"],
];

export function PeopleAccess({ people }: { people: AccessPersonRow[] }) {
  const [q, setQ] = useState("");
  const [stage, setStage] = useState("all");
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: people.length };
    for (const p of people) c[p.stage] = (c[p.stage] ?? 0) + 1;
    return c;
  }, [people]);
  const query = q.trim().toLowerCase();
  const rows = people.filter(
    (p) => (stage === "all" || p.stage === stage) &&
      (!query || p.name.toLowerCase().includes(query) || p.email.includes(query) || p.activeAppNames.some((n) => n.toLowerCase().includes(query))),
  );

  return (
    <section className="pg-card">
      <CardHead icon={Icon.people} title="People" sub={plural(people.length, "person", "people")}>
        <label className="ax-search">
          {Icon.search}
          <input type="search" autoComplete="off" spellCheck={false} data-1p-ignore data-lpignore="true" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people or tools" aria-label="Search people or tools" />
        </label>
      </CardHead>
      <div className="ax-segs-row">
        <div className="ax-segs" role="group" aria-label="Stage">
          {STAGES.filter(([k]) => k === "all" || counts[k]).map(([k, label]) => (
            <button key={k} type="button" className={`ax-seg${stage === k ? " on" : ""}`} aria-pressed={stage === k} onClick={() => setStage(stage === k && k !== "all" ? "all" : k)}>
              {label}<i>{counts[k] ?? 0}</i>
            </button>
          ))}
        </div>
      </div>
      <div className="sb-scroll ax-scroll">
        <table className="sb-t" style={{ minWidth: 900 }}>
          <thead>
            <tr>
              <th scope="col" style={{ width: "26%" }}>Name</th>
              <th scope="col" style={{ width: "16%" }}>Stage</th>
              <th scope="col" style={{ width: "30%" }}>Tools they have</th>
              <th scope="col" style={{ width: "20%" }}>Last run</th>
              <th scope="col" style={{ width: "8%" }}><span className="sr-only">Open</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={5}><span className="ax-none">{people.length ? "No one matches." : "No one here yet."}</span></td></tr>}
            {rows.map((p) => (
              <tr key={p.id}>
                <td>
                  <span className="ax-who">
                    <PersonAvatar name={p.name} userId={p.id} size={28} />
                    <span className="ax-stack"><span className="ax-name">{p.name}</span><span className="ax-soft">{p.email}</span></span>
                  </span>
                </td>
                <td><StatusPill status={p.stage} /></td>
                <td>
                  {p.activeAppNames.length ? p.activeAppNames.join(", ") : p.failing ? null : <span className="ax-none">None</span>}
                  {p.failing > 0 && <span className="ax-red">{p.activeAppNames.length ? " · " : ""}{p.failing} failing</span>}
                </td>
                <td>
                  {p.lastRun ? (
                    <Link href={`/access/runs/${p.lastRun.id}`} className="ax-run-cell" style={{ color: "inherit", textDecoration: "none" }}>
                      {p.lastRun.kind === "ONBOARD" ? "Onboard" : "Offboard"}<StatusPill status={p.lastRun.status} />
                    </Link>
                  ) : "-"}
                </td>
                <td><Link href={`/access/people/${p.id}`} className="ax-lnk">Open</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

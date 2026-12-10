"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { PersonAvatar } from "../avatar";
import { StatusPill } from "./ui";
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
      (!query || p.name.toLowerCase().includes(query) || p.email.includes(query) || (p.jobRole ?? "").toLowerCase().includes(query)),
  );

  return (
    <section className="studio-card adm-card">
      <div className="adm-bar">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <h2 className="studio-card-title">People</h2>
          <span className="studio-count">{people.length}</span>
        </div>
        <label className="adm-search">
          <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input type="search" autoComplete="off" spellCheck={false} data-1p-ignore data-lpignore="true" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people or roles" aria-label="Search people" />
        </label>
      </div>
      <div className="adm-chips" role="group" aria-label="Stage">
        {STAGES.filter(([k]) => k === "all" || counts[k]).map(([k, label]) => (
          <button key={k} type="button" aria-pressed={stage === k} onClick={() => setStage(stage === k && k !== "all" ? "all" : k)}>
            {label}<em>{counts[k] ?? 0}</em>
          </button>
        ))}
      </div>
      <div className="adm-scroll">
        <table className="adm-table">
          <colgroup><col style={{ width: 270 }} /><col style={{ width: 170 }} /><col style={{ width: 170 }} /><col style={{ width: 120 }} /><col /><col style={{ width: 90 }} /></colgroup>
          <thead>
            <tr><th>Name</th><th className="c">Job role</th><th className="c">Stage</th><th className="c">Tools</th><th className="c">Last run</th><th><span className="sr-only">Open</span></th></tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={6} className="adm-empty">{people.length ? "No one matches." : "No one here yet."}</td></tr>}
            {rows.map((p) => (
              <tr key={p.id} className="adm-row">
                <td>
                  <span className="adm-who">
                    <PersonAvatar name={p.name} size={32} />
                    <span><b>{p.name}</b><span className="soft" style={{ display: "block", fontSize: 12.5 }}>{p.email}</span></span>
                  </span>
                </td>
                <td className="c">{p.jobRole ?? <span className="faint">Not set</span>}</td>
                <td className="c"><StatusPill status={p.stage} /></td>
                <td className="c">
                  {p.activeApps}
                  {p.failing > 0 && <span style={{ color: "var(--err)", marginLeft: 6 }}>· {p.failing} failing</span>}
                </td>
                <td className="c">
                  {p.lastRun ? (
                    <Link href={`/access/runs/${p.lastRun.id}`} className="link" style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
                      {p.lastRun.kind === "ONBOARD" ? "Onboard" : "Offboard"} <StatusPill status={p.lastRun.status} />
                    </Link>
                  ) : <span className="faint">-</span>}
                </td>
                <td className="r"><Link href={`/access/people/${p.id}`} className="adm-ghost" style={{ textDecoration: "none" }}>Open</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

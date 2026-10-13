"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createCampaignAction } from "@/app/actions";

/** Where a project stands, read off its goals. */
export type ProjectStatus = "ON_TRACK" | "AT_RISK" | "NO_GOALS" | "DONE";

export type ProjectCard = {
  id: string;
  name: string;
  href: string;
  kind: "CAMPAIGN" | "DIVISION";
  status: ProjectStatus;
  /** Finished goals as a share of all goals, 0-100. */
  pct: number;
  openGoals: number;
  totalGoals: number;
  members: number;
  /** The nearest deadline among open goals, e.g. "30 Oct", if any. */
  nextDue: string | null;
};

const STATUS: Record<ProjectStatus, { label: string; bg: string; fg: string; bar: string }> = {
  ON_TRACK: { label: "On track", bg: "var(--studio-mint)", fg: "var(--studio-mint-ink)", bar: "var(--studio-blue)" },
  AT_RISK: { label: "At risk", bg: "var(--studio-peach)", fg: "#8A3A0E", bar: "#E8691C" },
  NO_GOALS: { label: "No goals yet", bg: "var(--studio-blue-tint)", fg: "var(--studio-blue-ink)", bar: "var(--studio-blue)" },
  DONE: { label: "Done", bg: "var(--studio-ink)", fg: "#fff", bar: "var(--studio-ink)" },
};
const FILTERS: ("ALL" | ProjectStatus)[] = ["ALL", "ON_TRACK", "AT_RISK", "NO_GOALS", "DONE"];

/**
 * Every project you're in, as cards: campaigns and divisions together. Status
 * comes from the project's goals - at risk once an open goal is past its
 * deadline, done when every goal is - so it never needs setting by hand.
 */
export function ProjectsGrid({ projects, canCreate }: { projects: ProjectCard[]; canCreate: boolean }) {
  const [filter, setFilter] = useState<"ALL" | ProjectStatus>("ALL");
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);

  const q = query.trim().toLowerCase();
  const shown = projects.filter((p) => (filter === "ALL" || p.status === filter) && (!q || p.name.toLowerCase().includes(q)));
  const countOf = (f: "ALL" | ProjectStatus) => (f === "ALL" ? projects.length : projects.filter((p) => p.status === f).length);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 14, flexWrap: "wrap", padding: "6px 4px 0" }}>
        <h1 style={{ margin: 0, fontSize: "clamp(36px, 4vw, 52px)", fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1 }}>Projects</h1>
        {canCreate && (
          <button
            type="button"
            onClick={() => setCreating(true)}
            style={{ display: "inline-flex", alignItems: "center", gap: 8, minHeight: 44, padding: "0 20px", border: 0, borderRadius: 999, background: "var(--studio-blue)", color: "#fff", fontFamily: "var(--font-studio)", fontSize: 15, fontWeight: 700, cursor: "pointer" }}
          >
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
            New project
          </button>
        )}
      </div>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div role="group" aria-label="Filter projects" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {FILTERS.filter((f) => f === "ALL" || countOf(f) > 0).map((f) => {
            const active = filter === f;
            return (
              <button
                key={f}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(f)}
                style={{ minHeight: 40, padding: "0 16px", border: 0, borderRadius: 999, cursor: "pointer", fontFamily: "var(--font-studio)", fontSize: 14.5, fontWeight: 600, background: active ? "var(--studio-ink)" : "#fff", color: active ? "#fff" : "var(--studio-ink)" }}
              >
                {f === "ALL" ? "All" : STATUS[f].label} · {countOf(f)}
              </button>
            );
          })}
        </div>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search projects"
          aria-label="Search projects"
          style={{ width: 260, maxWidth: "100%", minHeight: 40, padding: "0 16px", border: 0, borderRadius: 999, background: "#fff", fontFamily: "var(--font-studio)", fontSize: 14.5, color: "var(--studio-ink)", outline: "none" }}
        />
      </div>

      {projects.length === 0 ? (
        <div className="studio-card" style={{ padding: "40px 24px", textAlign: "center" }}>
          <p style={{ fontSize: 16, fontWeight: 600, margin: "0 0 4px" }}>No projects yet.</p>
          <p style={{ fontSize: 14.5, color: "var(--soft)", margin: 0 }}>
            {canCreate ? "Start one with New project." : "Ask someone in a project to add you to it."}
          </p>
        </div>
      ) : shown.length === 0 ? (
        <p style={{ fontSize: 15, color: "var(--soft)", margin: "8px 4px" }}>No project matches.</p>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(260px, 100%), 1fr))", gap: 14 }}>
          {shown.map((p) => (
            <ProjectTile key={p.id} p={p} />
          ))}
        </div>
      )}

      {creating && <NewProjectModal onClose={() => setCreating(false)} />}
    </div>
  );
}

function ProjectTile({ p }: { p: ProjectCard }) {
  const st = STATUS[p.status];
  const sub = [
    p.kind === "CAMPAIGN" ? "Campaign" : "Division",
    p.totalGoals ? `${p.openGoals} open goal${p.openGoals === 1 ? "" : "s"}` : null,
    `${p.members} member${p.members === 1 ? "" : "s"}`,
  ].filter(Boolean).join(" · ");
  return (
    <Link
      href={p.href}
      className="project-tile"
      style={{ display: "flex", flexDirection: "column", gap: 10, minHeight: 200, padding: "20px 22px", borderRadius: 22, background: "#fff", color: "var(--studio-ink)", textDecoration: "none", boxSizing: "border-box" }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <span style={{ display: "inline-flex", alignItems: "center", height: 26, padding: "0 11px", borderRadius: 999, background: st.bg, color: st.fg, fontSize: 12.5, fontWeight: 700 }}>{st.label}</span>
        <span style={{ fontSize: 13, fontWeight: 600, color: "var(--studio-soft)" }}>{p.nextDue ? `Due ${p.nextDue}` : ""}</span>
      </div>
      <div style={{ fontFamily: "var(--font-studio-display)", fontSize: 22, fontWeight: 700, letterSpacing: "-0.015em", lineHeight: 1.15, marginTop: 4, overflowWrap: "anywhere" }}>{p.name}</div>
      <div style={{ fontSize: 13.5, color: "var(--studio-soft)" }}>{sub}</div>
      <div style={{ marginTop: "auto", display: "flex", alignItems: "center", gap: 12 }}>
        <span aria-hidden="true" style={{ flex: 1, height: 8, borderRadius: 999, background: "var(--studio-ground)", overflow: "hidden" }}>
          <span style={{ display: "block", height: "100%", width: `${p.pct}%`, borderRadius: 999, background: st.bar }} />
        </span>
        <span style={{ fontSize: 13.5, fontWeight: 700, minWidth: 38, textAlign: "right" }}>{p.totalGoals ? `${p.pct}%` : "-"}</span>
      </div>
    </Link>
  );
}

function NewProjectModal({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"DIVISION" | "CAMPAIGN">("DIVISION");
  const [err, setErr] = useState("");
  const [pending, startT] = useTransition();

  function create() {
    setErr("");
    startT(async () => {
      const res = await createCampaignAction(name, kind);
      if (!res.ok) { setErr(res.message); return; }
      router.push(res.href);
      router.refresh();
    });
  }

  const pill = (active: boolean): React.CSSProperties => ({
    minHeight: 38, padding: "0 16px", border: 0, borderRadius: 999, cursor: "pointer", fontFamily: "var(--font-studio)", fontSize: 14, fontWeight: 600,
    background: active ? "var(--studio-ink)" : "var(--studio-ground)", color: active ? "#fff" : "var(--studio-ink)",
  });

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(20,22,31,.4)", animation: "ui-scrim-in .2s ease", zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div role="dialog" aria-modal="true" aria-labelledby="new-project-title" onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 440, background: "#fff", borderRadius: 22, padding: 24, animation: "ui-sheet-in .3s var(--ease-out)" }}>
        <h2 id="new-project-title" style={{ margin: "0 0 16px", fontSize: 22 }}>New project</h2>
        <form onSubmit={(e) => { e.preventDefault(); create(); }} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div>
            <label className="studio-label" htmlFor="new-project-name">Name</label>
            <input id="new-project-name" className="studio-input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Higgsfield, Finance" maxLength={80} />
          </div>
          <div>
            <span className="studio-label">Type</span>
            <div role="radiogroup" aria-label="Type" style={{ display: "flex", gap: 8 }}>
              <button type="button" role="radio" aria-checked={kind === "DIVISION"} onClick={() => setKind("DIVISION")} style={pill(kind === "DIVISION")}>Division</button>
              <button type="button" role="radio" aria-checked={kind === "CAMPAIGN"} onClick={() => setKind("CAMPAIGN")} style={pill(kind === "CAMPAIGN")}>Campaign</button>
            </div>
          </div>
          {err && <div className="badge-err" style={{ display: "block", padding: "10px 13px", borderRadius: 12, fontSize: 14, textTransform: "none", letterSpacing: 0 }}>{err}</div>}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 4 }}>
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={pending}>Cancel</button>
            <button type="submit" className="btn" disabled={pending || !name.trim()}>{pending ? "Creating…" : "Create project"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

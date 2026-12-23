"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveTeamAction, deleteTeamAction } from "./actions";
import type { TeamRow } from "@/lib/access/queries";
import { Banner, CardHead, Icon, plural } from "./ui";
import { ConfirmDialog } from "../ui";

/** "" = every team, "none" = not in a team, otherwise a team id. */
export type TeamFilterValue = string;

/** Chips to show one team's apps and job roles at a time. */
export function TeamFilter({ teams, value, onChange, counts }: {
  teams: TeamRow[]; value: TeamFilterValue; onChange: (v: TeamFilterValue) => void; counts?: Record<string, number>;
}) {
  if (teams.length === 0) return null;
  const chip = (v: string, label: string) => (
    <button key={v || "all"} type="button" className={value === v ? "on" : ""} aria-pressed={value === v} onClick={() => onChange(v)}>
      {label}{counts && counts[v] !== undefined ? ` · ${counts[v]}` : ""}
    </button>
  );
  return (
    <div className="tm-filter" role="group" aria-label="Filter by team">
      {chip("", "All teams")}
      {teams.map((t) => chip(t.id, t.name))}
      {chip("none", "No team")}
    </div>
  );
}

/** A plain select of teams, for the app and job role forms and the list rows. */
export function TeamSelect({ teams, value, onChange, small = false, label }: {
  teams: TeamRow[]; value: string | null; onChange: (id: string | null) => void; small?: boolean; label: string;
}) {
  return (
    <select className={`ax-input${small ? " is-sm" : ""}`} value={value ?? ""} aria-label={label} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">No team</option>
      {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
    </select>
  );
}

/**
 * Add, rename and delete teams. Admins decide how to split them (Marketing,
 * Content, Engineering...). Deleting one leaves its apps and roles teamless.
 */
export function TeamsCard({ teams }: { teams: TeamRow[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(teams.length === 0);
  const [names, setNames] = useState<Record<string, string>>(Object.fromEntries(teams.map((t) => [t.id, t.name])));
  const [adding, setAdding] = useState("");
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState<TeamRow | null>(null);
  const [pending, startT] = useTransition();

  function save(id: string | undefined, name: string) {
    setError("");
    startT(async () => {
      const res = await saveTeamAction({ id, name });
      if (!res.ok) { setError(res.message ?? "Couldn't save the team."); return; }
      if (!id) setAdding("");
      router.refresh();
    });
  }
  function remove() {
    if (!removing) return;
    startT(async () => {
      const res = await deleteTeamAction(removing.id);
      setRemoving(null);
      if (!res.ok) setError(res.message ?? "Couldn't delete it.");
      else router.refresh();
    });
  }

  return (
    <section className="pg-card">
      <CardHead icon={Icon.people} title="Teams" sub={teams.length ? `${plural(teams.length, "team")}: sort apps and job roles by the team that uses them` : "Group apps and job roles by the team that uses them"}>
        <button type="button" className="pg-btn" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Done" : "Manage teams"}</button>
      </CardHead>
      {open && (
        <>
          {error && <div style={{ padding: "0 20px 10px" }}><Banner kind="err">{error}</Banner></div>}
          <ul className="tm-list">
            {teams.map((t) => {
              const value = names[t.id] ?? t.name;
              return (
                <li key={t.id}>
                  <input value={value} maxLength={40} aria-label={`Team name: ${t.name}`}
                    onChange={(e) => setNames({ ...names, [t.id]: e.target.value })}
                    onBlur={() => { if (value.trim() && value.trim() !== t.name) save(t.id, value); }}
                    onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
                  <span className="n">{plural(t.appCount, "app")} · {plural(t.roleCount, "role")}</span>
                  <button type="button" className="ax-lnk is-red" disabled={pending} onClick={() => setRemoving(t)}>Delete</button>
                </li>
              );
            })}
            <li>
              <input value={adding} maxLength={40} placeholder="New team, e.g. Marketing" aria-label="New team name"
                onChange={(e) => setAdding(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && adding.trim()) save(undefined, adding); }} />
              <button type="button" className="pg-btn primary" disabled={pending || !adding.trim()} onClick={() => save(undefined, adding)}>{Icon.plus}Add team</button>
            </li>
          </ul>
        </>
      )}
      {removing && (
        <ConfirmDialog
          title={`Delete the ${removing.name} team?`}
          body={`Its ${plural(removing.appCount, "app")} and ${plural(removing.roleCount, "job role")} stay as they are, with no team. Nobody's access changes.`}
          confirmLabel="Delete team"
          pending={pending}
          onConfirm={remove}
          onCancel={() => setRemoving(null)}
        />
      )}
    </section>
  );
}

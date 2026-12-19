"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { acceptJoiningRequestAction } from "@/app/actions";
import { setCheckAction, startRunAction } from "@/app/(portal)/access/actions";
import { AdminHead } from "../../admin-client";

export type ToolPick = {
  appId: string; name: string; category: string; tier: string; identity: boolean; manual: boolean;
  levels: string[]; level: string; picked: boolean;
};
export type CheckState = { at: string | null; by: string | null };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayMonth = (iso: string) => {
  const d = new Date(new Date(iso).getTime() + 5.5 * 3600 * 1000); // India time
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
};

const CHECK_ICON = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 11l3 3 8-8" /><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9" /></svg>;
const TOOLS_ICON = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>;
const DOWN = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>;

export function OnboardReview({ userPermissions, person, viewerEmail, canAccess, checks, tools, form }: {
  userPermissions: string[];
  person: { id: string; name: string; sub: string; gender: string | null };
  viewerEmail: string;
  /** Can manage tool access: the checks and tool picks need it. */
  canAccess: boolean;
  checks: { background: CheckState; agreement: CheckState };
  tools: ToolPick[];
  form: React.ReactNode;
}) {
  const router = useRouter();
  const [bg, setBg] = useState<CheckState>(checks.background);
  const [ag, setAg] = useState<CheckState>(checks.agreement);
  const [picks, setPicks] = useState<Record<string, { on: boolean; level: string }>>(
    () => Object.fromEntries(tools.map((t) => [t.appId, { on: t.picked, level: t.level }])),
  );
  const [error, setError] = useState("");
  const [pending, startT] = useTransition();

  const first = person.name.split(/\s+/)[0] || person.name;
  const pron = person.gender === "FEMALE" ? "her" : person.gender === "MALE" ? "his" : "their";
  const picked = tools.filter((t) => picks[t.appId]?.on);
  const missing = canAccess ? [!bg.at && "the background check", !ag.at && "the employment agreement"].filter(Boolean) as string[] : [];
  const ready = missing.length === 0;
  const gets = picked.length === 0
    ? `${first} joins the team with no tools yet.`
    : picked.some((t) => t.identity)
      ? `${first} gets ${pron} work account and ${picked.length} ${picked.length === 1 ? "tool" : "tools"}.`
      : `${first} gets ${picked.length} ${picked.length === 1 ? "tool" : "tools"}.`;
  const hint = ready ? gets : `Turn on ${missing.join(" and ")} to onboard. ${gets}`;

  function flip(check: "background" | "agreement") {
    const cur = check === "background" ? bg : ag;
    const set = check === "background" ? setBg : setAg;
    const next: CheckState = cur.at ? { at: null, by: null } : { at: new Date().toISOString(), by: viewerEmail };
    set(next); setError("");
    setCheckAction(person.id, check, !!next.at)
      .then((res) => { if (!res.ok) { set(cur); setError(res.message ?? "Couldn't save that."); } })
      .catch(() => { set(cur); setError("Couldn't save that. The app may have just been updated: reload the page and try again."); });
  }

  function onboard() {
    setError("");
    startT(async () => {
      try {
        // What Onboard on the old Requests tab did: they become an employee.
        const res = await acceptJoiningRequestAction(person.id);
        if (!res.ok) { setError(res.message || "Couldn't onboard them."); return; }
        // Then the picked tools start, at the picked levels.
        if (canAccess && picked.length > 0) {
          const run = await startRunAction({
            userId: person.id, kind: "ONBOARD", dryRun: false,
            appIds: picked.map((t) => t.appId),
            levels: Object.fromEntries(picked.map((t) => [t.appId, picks[t.appId].level])),
          });
          if (!run.ok) alert(`${first} is on the team, but the tools didn't start: ${run.message ?? "unknown error"}. Start them from the Access section on their page.`);
        }
        router.push(`/admin/employees/${person.id}#access`);
      } catch {
        setError("The app was just updated. Reload the page and try again.");
      }
    });
  }

  const buttons = (
    <>
      <Link href="/admin/employees" className="pg-btn">Cancel</Link>
      <button type="button" className="pg-btn primary" disabled={pending || !ready} onClick={onboard}>
        {pending ? "Onboarding…" : `Onboard ${first}`}
      </button>
    </>
  );

  return (
    <div className="pg">
      <AdminHead userPermissions={userPermissions} title={`Onboard ${person.name}`} sub={person.sub} back={{ href: "/admin/employees", label: "Employees" }}>
        {buttons}
      </AdminHead>
      <div className="pg-body">
        {form}

        {canAccess && (
          <section className="pg-card" aria-labelledby="checks-h">
            <div className="pg-card-head">
              <span className="pg-ico">{CHECK_ICON}</span>
              <div className="pg-card-titles">
                <h2 id="checks-h" className="pg-card-title">Before onboarding</h2>
                <div className="pg-card-sub">Both need to be on to onboard</div>
              </div>
            </div>
            {([["background", "Background check complete", bg], ["agreement", "Employment agreement signed", ag]] as const).map(([key, label, st]) => (
              <div key={key} className="adm2-wk">
                <button type="button" role="switch" aria-checked={!!st.at} aria-label={label} className={`adm2-sw${st.at ? " on" : ""}`} onClick={() => flip(key)} />
                <span className="adm2-wk-main">
                  <span className="adm2-wk-title">{label}</span>
                  <span className="adm2-wk-sub">{st.at ? `Marked ${dayMonth(st.at)}${st.by ? ` by ${st.by}` : ""}` : "Not marked yet"}</span>
                </span>
              </div>
            ))}
          </section>
        )}

        {canAccess && (
          <section className="pg-card" aria-labelledby="tools-h">
            <div className="pg-card-head">
              <span className="pg-ico">{TOOLS_ICON}</span>
              <div className="pg-card-titles">
                <h2 id="tools-h" className="pg-card-title">Tool access</h2>
                <div className="pg-card-sub">{picked.length} of {tools.length} picked · given when you press Onboard</div>
              </div>
            </div>
            {tools.length === 0 ? (
              <p className="pg-empty">No tools to give yet. Add them under Administration › Apps.</p>
            ) : (
              <div className="sb-scroll">
                <table className="sb-t adm2-tools">
                  <thead>
                    <tr>
                      <th scope="col" style={{ width: "44%" }}>App</th>
                      <th scope="col" style={{ width: "30%" }}>Tier</th>
                      <th scope="col" style={{ width: "26%" }}>Level</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tools.map((t) => {
                      const p = picks[t.appId];
                      const sub = [t.category, t.identity ? "runs first" : t.manual ? "manual task" : null, p.on ? null : "off"].filter(Boolean).join(" · ");
                      return (
                        <tr key={t.appId}>
                          <td>
                            <label className={`adm2-tool${p.on ? "" : " is-off"}`}>
                              <input type="checkbox" className="adm2-cb" checked={p.on}
                                onChange={() => setPicks((prev) => ({ ...prev, [t.appId]: { ...prev[t.appId], on: !prev[t.appId].on } }))} />
                              <span className="adm2-tool-txt"><b>{t.name}</b><span className="adm2-who-sub">{sub}</span></span>
                            </label>
                          </td>
                          <td className={p.on ? undefined : "is-off"}>{t.tier}</td>
                          <td>
                            <span className="adm2-sel">
                              <select aria-label={`${t.name} level`} value={p.level}
                                onChange={(e) => setPicks((prev) => ({ ...prev, [t.appId]: { ...prev[t.appId], level: e.target.value } }))}>
                                {t.levels.map((l) => <option key={l} value={l}>{l}</option>)}
                              </select>
                              {DOWN}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        <div className="adm2-bar">
          <span className={`hint${error ? " err" : ""}`} role={error ? "alert" : undefined}>{error || hint}</span>
          <span className="adm2-bar-btns">{buttons}</span>
        </div>
      </div>
    </div>
  );
}

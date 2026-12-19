import Link from "next/link";
import { requireAccessManager } from "@/lib/access/guard";
import { listRuns } from "@/lib/access/queries";
import { PersonAvatar } from "@/app/(portal)/avatar";
import { AccessHead } from "../access-nav";
import { CardHead, Icon, Pill, StatusPill, fmtAt, plural } from "../bits";

export const dynamic = "force-dynamic";

export default async function RunsPage() {
  await requireAccessManager();
  const runs = await listRuns(100);
  return (
    <div className="pg">
      <AccessHead tabs title="Tool access" subtitle="Every onboarding and offboarding run, newest first." />
      <div className="pg-body">
        <section className="pg-card">
          <CardHead icon={Icon.play} title="Runs" sub={plural(runs.length, "run")} />
          <div className="sb-scroll ax-scroll">
            <table className="sb-t" style={{ minWidth: 860 }}>
              <thead>
                <tr>
                  <th scope="col" style={{ width: "24%" }}>Person</th>
                  <th scope="col" style={{ width: "12%" }}>Kind</th>
                  <th scope="col" style={{ width: "18%" }}>Status</th>
                  <th scope="col" style={{ width: "20%" }}>Steps</th>
                  <th scope="col" style={{ width: "18%" }}>Started</th>
                  <th scope="col" style={{ width: "8%" }}><span className="sr-only">Open</span></th>
                </tr>
              </thead>
              <tbody>
                {runs.length === 0 && <tr><td colSpan={6}><span className="ax-none">No runs yet. Open someone on the People tab to onboard them.</span></td></tr>}
                {runs.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <span className="ax-who">
                        <PersonAvatar name={r.person.name} userId={r.person.id} size={28} />
                        <span className="ax-name">{r.person.name}</span>
                        {r.dryRun && <Pill tone="amber">Dry run</Pill>}
                      </span>
                    </td>
                    <td>{r.kind === "ONBOARD" ? "Onboard" : "Offboard"}</td>
                    <td><StatusPill status={r.status} /></td>
                    <td>{r.steps} · {r.failed ? <span className="ax-err-text">{r.failed} failed</span> : "0 failed"} · {r.manual} open</td>
                    <td><span className="ax-stack"><span>{fmtAt(r.startedAt)}</span>{r.startedByEmail && <span className="ax-soft">{r.startedByEmail}</span>}</span></td>
                    <td><Link href={`/access/runs/${r.id}`} className="ax-lnk">Open</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

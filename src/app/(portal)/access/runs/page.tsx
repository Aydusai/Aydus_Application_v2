import Link from "next/link";
import { requireAccessManager } from "@/lib/access/guard";
import { listRuns } from "@/lib/access/queries";
import { fmtWhen } from "@/lib/access/types";
import { StudioHead } from "@/app/(portal)/studio";
import { AccessNav } from "../access-nav";
import { StatusPill } from "../ui";

export const dynamic = "force-dynamic";

export default async function RunsPage() {
  await requireAccessManager();
  const runs = await listRuns(100);
  return (
    <div className="studio-page" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <StudioHead title="Tool access" tint="mint" subtitle="Every onboarding and offboarding run, newest first.">
        <AccessNav />
      </StudioHead>
      <section className="studio-card adm-card">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <h2 className="studio-card-title">Runs</h2>
          <span className="studio-count">{runs.length}</span>
        </div>
        <div className="adm-scroll">
          <table className="adm-table">
            <colgroup><col style={{ width: 260 }} /><col style={{ width: 120 }} /><col style={{ width: 160 }} /><col style={{ width: 200 }} /><col /><col style={{ width: 90 }} /></colgroup>
            <thead><tr><th>Person</th><th className="c">Kind</th><th className="c">Status</th><th className="c">Steps</th><th className="c">Started</th><th><span className="sr-only">Open</span></th></tr></thead>
            <tbody>
              {runs.length === 0 && <tr><td colSpan={6} className="adm-empty">No runs yet. Open someone on the People tab to onboard them.</td></tr>}
              {runs.map((r) => (
                <tr key={r.id} className="adm-row">
                  <td><b>{r.person.name}</b>{r.dryRun && <span className="badge badge-warn" style={{ marginLeft: 8 }}>Dry run</span>}</td>
                  <td className="c">{r.kind === "ONBOARD" ? "Onboard" : "Offboard"}</td>
                  <td className="c"><StatusPill status={r.status} /></td>
                  <td className="c">{r.steps}{r.failed ? ` · ${r.failed} failed` : ""}{r.manual ? ` · ${r.manual} open` : ""}</td>
                  <td className="c">{fmtWhen(r.startedAt)}<span className="soft" style={{ display: "block", fontSize: 12 }}>{r.startedByEmail ?? ""}</span></td>
                  <td className="r"><Link href={`/access/runs/${r.id}`} className="adm-ghost" style={{ textDecoration: "none" }}>Open</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

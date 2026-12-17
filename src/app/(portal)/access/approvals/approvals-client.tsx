"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { approveRunAction, rejectRunAction } from "@/app/(portal)/access/actions";
import type { ApprovalRow } from "@/lib/access/approvals";
import { fmtWhen } from "@/lib/access/types";
import { Banner, dangerButton } from "@/app/(portal)/access/ui";

export function ApprovalsList({ rows }: { rows: ApprovalRow[] }) {
  const router = useRouter();
  const [pending, startT] = useTransition();
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const decide = (row: ApprovalRow, approve: boolean) =>
    startT(async () => {
      setMsg(null);
      let note = "";
      if (!approve) {
        const n = window.prompt(`Turn down tool access for ${row.person.name}? Add a note for the person who asked (optional).`, "");
        if (n === null) return;
        note = n;
      }
      const res = approve ? await approveRunAction(row.runId) : await rejectRunAction(row.runId, note);
      if (!res.ok) { setMsg({ kind: "err", text: res.message ?? "That didn't work." }); return; }
      setMsg({ kind: "ok", text: approve ? `Approved. ${row.person.name}'s tools are being set up now.` : `Turned down. The person who asked has been told.` });
      router.refresh();
    });

  return (
    <>
      {msg && <Banner kind={msg.kind}>{msg.text}</Banner>}
      <section className="studio-card adm-card">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <h2 className="studio-card-title">Waiting for you</h2>
          <span className="studio-count">{rows.length}</span>
        </div>
        {rows.length === 0 && <p className="faint" style={{ margin: "14px 16px" }}>Nothing to approve right now.</p>}
        {rows.map((r) => (
          <div key={r.runId} style={{ borderTop: "1px solid var(--t-line, var(--line))", padding: "14px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "baseline", justifyContent: "space-between" }}>
              <div>
                <b>{r.person.name}</b>
                <span className="soft"> · {r.person.email}{r.person.jobRole ? ` · ${r.person.jobRole}` : ""}</span>
                <span className="faint" style={{ display: "block", fontSize: 12.5 }}>
                  Asked {fmtWhen(r.requestedAt)}{r.requestedBy ? ` by ${r.requestedBy}` : ""}{r.person.personalEmail ? ` · personal email ${r.person.personalEmail}` : ""}
                </span>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" className="btn" disabled={pending} onClick={() => decide(r, true)}>Approve</button>
                <button type="button" style={dangerButton} disabled={pending} onClick={() => decide(r, false)}>Turn down</button>
              </div>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {r.tools.map((t, i) => (
                <span key={i} className="badge" style={{ fontSize: 12.5 }}>{t.name}<span className="soft"> · {t.level}</span></span>
              ))}
            </div>
          </div>
        ))}
      </section>
    </>
  );
}

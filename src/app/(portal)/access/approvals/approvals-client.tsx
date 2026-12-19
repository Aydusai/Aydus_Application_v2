"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { approveRunAction, rejectRunAction } from "@/app/(portal)/access/actions";
import type { ApprovalRow } from "@/lib/access/approvals";
import { PersonAvatar } from "@/app/(portal)/avatar";
import { Banner, CardHead, Icon, Pill, fmtAt, plural } from "@/app/(portal)/access/ui";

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
      <section className="pg-card">
        <CardHead icon={Icon.inbox} title="Waiting for you" sub={plural(rows.length, "request")} />
        {rows.length === 0 && <div className="ax-empty">Nothing to approve right now.</div>}
        {rows.map((r) => (
          <div key={r.runId} className="ax-wk is-top">
            <PersonAvatar name={r.person.name} userId={r.person.id} size={32} />
            <span className="ax-req-main">
              <span className="ax-req-name">{r.person.name} <span>· {r.person.email}{r.person.jobRole ? ` · ${r.person.jobRole}` : ""}</span></span>
              <span className="ax-soft">
                Asked {fmtAt(r.requestedAt)}{r.requestedBy ? ` by ${r.requestedBy}` : ""}{r.person.personalEmail ? ` · personal email ${r.person.personalEmail}` : ""}
              </span>
              {r.tools.length > 0 && (
                <span className="ax-tools">
                  {r.tools.map((t, i) => <Pill key={i}>{t.name} · {t.level}</Pill>)}
                </span>
              )}
            </span>
            <div className="ax-wk-btns">
              <button type="button" className="pg-btn" disabled={pending} onClick={() => decide(r, false)}>Turn down</button>
              <button type="button" className="pg-btn primary" disabled={pending} onClick={() => decide(r, true)}>Approve</button>
            </div>
          </div>
        ))}
      </section>
    </>
  );
}

"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { setBoardPrivateAction, setBoardAccessAction } from "./actions";

export type Person = { id: string; name: string };
export type BoardRow = { boardId: string; ownerId: string; name: string; designation: string; href: string; isPrivate: boolean; access: string[] };

const X = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>;

export function BoardsAccess({ rows: initial, people }: { rows: BoardRow[]; people: Person[] }) {
  const [rows, setRows] = useState(initial);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [, startT] = useTransition();
  const nameOf = new Map(people.map((p) => [p.id, p.name]));

  const update = (boardId: string, patch: Partial<BoardRow>) => setRows((rs) => rs.map((r) => (r.boardId === boardId ? { ...r, ...patch } : r)));

  function togglePrivate(r: BoardRow) {
    const next = !r.isPrivate;
    setBusy(r.boardId);
    startT(async () => {
      const res = await setBoardPrivateAction(r.boardId, next).catch(() => ({ ok: false, message: "Couldn't save. Try again." }));
      setBusy(null);
      setMsg({ ok: res.ok, text: res.message ?? "" });
      if (res.ok) update(r.boardId, { isPrivate: next });
    });
  }

  function saveAccess(r: BoardRow, access: string[]) {
    setBusy(r.boardId);
    startT(async () => {
      const res = await setBoardAccessAction(r.boardId, access).catch(() => ({ ok: false, message: "Couldn't save. Try again." }));
      setBusy(null);
      setMsg({ ok: res.ok, text: res.ok ? `${r.name}'s board: ${access.length ? access.map((id) => nameOf.get(id) ?? "?").join(", ") + " can see it" : "nobody extra has access"}.` : res.message ?? "" });
      if (res.ok) update(r.boardId, { access });
    });
  }

  return (
    <section className="pg-card" aria-labelledby="ba-h">
      <div className="pg-card-head">
        <div className="pg-card-titles">
          <h2 id="ba-h" className="pg-card-title">Team boards</h2>
          <div className="pg-card-sub">Open: anyone with Team boards access sees it. Private: only the person and the people listed. People listed can always open and edit it.</div>
        </div>
      </div>
      {msg && <div className={msg.ok ? "clm-ok" : "ops-alert"} role="status" style={{ margin: "0 24px 14px" }}>{msg.text}</div>}
      <div className="sb-scroll">
        <table className="sb-t ar-t">
          <thead>
            <tr>
              <th scope="col" style={{ width: "26%" }}>Board</th>
              <th scope="col" style={{ width: "18%" }}>Who sees it</th>
              <th scope="col">People given access</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const addable = people.filter((p) => p.id !== r.ownerId && !r.access.includes(p.id));
              return (
                <tr key={r.boardId} aria-busy={busy === r.boardId}>
                  <td>
                    <Link href={r.href} className="ar-name">{r.name}</Link>
                    {r.designation && <span className="ar-sub">{r.designation}</span>}
                  </td>
                  <td>
                    <div className="ba-seg" role="group" aria-label={`Who sees ${r.name}'s board`}>
                      <button type="button" className={!r.isPrivate ? "on" : ""} aria-pressed={!r.isPrivate} disabled={busy === r.boardId || !r.isPrivate} onClick={() => togglePrivate(r)}>Open</button>
                      <button type="button" className={r.isPrivate ? "on" : ""} aria-pressed={r.isPrivate} disabled={busy === r.boardId || r.isPrivate} onClick={() => togglePrivate(r)}>Private</button>
                    </div>
                  </td>
                  <td>
                    <div className="ar-chips">
                      {r.access.map((id) => (
                        <span key={id} className="ar-chip is-edit">
                          {nameOf.get(id) ?? "Someone"}
                          <button type="button" aria-label={`Remove ${nameOf.get(id) ?? "them"}`} disabled={busy === r.boardId}
                            onClick={() => saveAccess(r, r.access.filter((x) => x !== id))}>{X}</button>
                        </span>
                      ))}
                      {addable.length > 0 && (
                        <select className="ar-add" value="" disabled={busy === r.boardId} aria-label={`Give someone access to ${r.name}'s board`}
                          onChange={(e) => { if (e.target.value) saveAccess(r, [...r.access, e.target.value]); }}>
                          <option value="">+ Give access</option>
                          {addable.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

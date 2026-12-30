"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Floating } from "./floating";
import { listMyBoardAccessAction, setMyBoardAccessAction, removeMyBoardAccessAction, type BoardAccessRow } from "@/app/board-share-actions";

const PEOPLE_ICON = (
  <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </svg>
);
const LEVEL_LABEL = { EDIT: "Can edit", VIEW: "View only" } as const;

/**
 * The small people button beside "<Name>'s board" in the menu. It opens "Who
 * can see your board": managers, "All team boards" and admins (fixed rows),
 * then the people the owner gave access, whose level they can change or take
 * back, and "Give access" for anyone else. A popover on desktop, a bottom
 * sheet on a phone.
 */
export function BoardShareButton() {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button ref={anchor} type="button" className="fx-team-chev fx-share-btn" aria-haspopup="dialog" aria-expanded={open}
        aria-label="Who can see your board" title="Who can see your board" onClick={() => setOpen((v) => !v)}>
        {PEOPLE_ICON}
      </button>
      {open && (
        <Floating anchor={anchor} open={open} onClose={() => setOpen(false)} width={360} sheet sheetTitle="Who can see your board"
          className="ui-pop fx-share" role="dialog" ariaLabel="Who can see your board">
          <ShareBody />
        </Floating>
      )}
    </>
  );
}

function ShareBody() {
  const router = useRouter();
  const [data, setData] = useState<{ rows: BoardAccessRow[]; people: { id: string; name: string }[]; isPrivate: boolean } | null>(null);
  const [err, setErr] = useState("");
  const [pick, setPick] = useState<string | null>(null);
  const [pickLevel, setPickLevel] = useState<"VIEW" | "EDIT">("VIEW");
  const [busy, startT] = useTransition();

  const load = () => listMyBoardAccessAction()
    .then((res) => { if (res.ok) { setData(res); setErr(""); } else setErr(res.message); })
    .catch(() => setErr("Couldn't load. Try again."));
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function run(fn: () => Promise<{ ok: boolean; message?: string }>) {
    setErr("");
    startT(async () => {
      const res = await fn().catch(() => ({ ok: false, message: "Couldn't save. Try again." }));
      if (!res.ok) setErr(res.message || "Couldn't save. Try again.");
      await load();
      router.refresh();
    });
  }

  return (
    <div className="fx-share-body">
      <div className="fx-share-title">Who can see your board</div>
      {err && <div className="fx-share-err" role="alert">{err}</div>}
      {!data ? (
        !err && <div className="ui-empty">Loading…</div>
      ) : (
        <>
          <ul className="fx-share-list">
            {data.rows.length === 0 && <li className="ui-empty">Only you, for now.</li>}
            {data.rows.map((r) => (
              <li key={r.id} className="fx-share-row">
                <span className="fx-share-who">
                  <span className="fx-share-name">{r.name}</span>
                  <span className="fx-share-why">{r.reason}</span>
                </span>
                {r.fixed ? (
                  <span className="fx-share-level">{LEVEL_LABEL[r.level]}</span>
                ) : (
                  <>
                    <select className="fx-share-select" value={r.level} disabled={busy} aria-label={`What ${r.name} can do`}
                      onChange={(e) => { const v = e.target.value; run(() => setMyBoardAccessAction(r.id, v)); }}>
                      <option value="VIEW">View only</option>
                      <option value="EDIT">Can edit</option>
                    </select>
                    <button type="button" className="fx-share-x" disabled={busy} aria-label={`Remove ${r.name}`} title="Remove"
                      onClick={() => run(() => removeMyBoardAccessAction(r.id))}>
                      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
          <div className="fx-share-note">Admins can see every board.</div>
          {data.people.length > 0 && (
            <div className="fx-share-give">
              <div className="fx-share-label">Give access</div>
              {/* A plain select: a floating picker inside this popover would close it when its list scrolls. */}
              <select className="fx-share-select fx-share-person" value={pick ?? ""} aria-label="Person to give access" onChange={(e) => setPick(e.target.value || null)}>
                <option value="">Choose a person</option>
                {data.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <div className="fx-share-give-row">
                <select className="fx-share-select" value={pickLevel} aria-label="What they can do" onChange={(e) => setPickLevel(e.target.value === "EDIT" ? "EDIT" : "VIEW")}>
                  <option value="VIEW">View only</option>
                  <option value="EDIT">Can edit</option>
                </select>
                <button type="button" className="pg-btn primary fx-share-add" disabled={!pick || busy}
                  onClick={() => { const id = pick; if (!id) return; setPick(null); run(() => setMyBoardAccessAction(id, pickLevel)); }}>
                  Give access
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

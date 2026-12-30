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
export function BoardShareButton({ boardId, ownerName }: { boardId?: string; ownerName?: string } = {}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  // Your own board (no boardId), or a teammate's board in the Team boards list.
  const title = boardId ? `Who can see ${ownerName ? `${ownerName}’s` : "this"} board` : "Who can see your board";
  return (
    <>
      <button ref={anchor} type="button" className="fx-team-chev fx-share-btn" aria-haspopup="dialog" aria-expanded={open}
        aria-label={title} title={title} onClick={() => setOpen((v) => !v)}>
        {PEOPLE_ICON}
      </button>
      {open && (
        <Floating anchor={anchor} open={open} onClose={() => setOpen(false)} width={360} sheet sheetTitle={title}
          className="ui-pop fx-share" role="dialog" ariaLabel={title}>
          <ShareBody boardId={boardId} title={title} />
        </Floating>
      )}
    </>
  );
}

function ShareBody({ boardId, title }: { boardId?: string; title: string }) {
  const router = useRouter();
  const [data, setData] = useState<{ rows: BoardAccessRow[]; people: { id: string; name: string }[]; isPrivate: boolean; canManage: boolean } | null>(null);
  const [err, setErr] = useState("");
  const [pick, setPick] = useState<string | null>(null);
  const [pickLevel, setPickLevel] = useState<"VIEW" | "EDIT">("VIEW");
  const [busy, startT] = useTransition();
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const matches = q ? (data?.people ?? []).filter((p) => p.name.toLowerCase().includes(q)).slice(0, 6) : [];
  const pickPerson = pick ? data?.people.find((p) => p.id === pick) ?? null : null;

  const load = () => listMyBoardAccessAction(boardId)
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
      <div className="fx-share-title">{title}</div>
      {err && <div className="fx-share-err" role="alert">{err}</div>}
      {!data ? (
        !err && <div className="ui-empty">Loading…</div>
      ) : (
        <>
          <ul className="fx-share-list">
            {data.rows.length === 0 && <li className="ui-empty">{boardId ? "Only its owner, for now." : "Only you, for now."}</li>}
            {data.rows.map((r) => (
              <li key={r.id} className="fx-share-row">
                <span className="fx-share-who">
                  <span className="fx-share-name">{r.name}</span>
                  <span className="fx-share-why">{r.reason}</span>
                </span>
                {r.fixed || !data.canManage ? (
                  <span className="fx-share-level">{LEVEL_LABEL[r.level]}</span>
                ) : (
                  <>
                    <LevelToggle value={r.level} disabled={busy} label={`What ${r.name} can do`}
                      onChange={(v) => { if (v !== r.level) run(() => setMyBoardAccessAction(r.id, v, boardId)); }} />
                    <button type="button" className="fx-share-x" disabled={busy} aria-label={`Remove ${r.name}`} title="Remove"
                      onClick={() => run(() => removeMyBoardAccessAction(r.id, boardId))}>
                      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
          <div className="fx-share-note">Admins can see every board.</div>
          {data.canManage && data.people.length > 0 && (
            <div className="fx-share-give">
              <div className="fx-share-label">Give access</div>
              {pickPerson ? (
                <div className="fx-share-chosen">
                  <span className="fx-share-name">{pickPerson.name}</span>
                  <button type="button" className="fx-share-x" aria-label="Choose someone else" title="Choose someone else" onClick={() => { setPick(null); setQuery(""); }}>
                    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
                  </button>
                </div>
              ) : (
                <>
                  {/* An inline list, not a floating picker: one inside this popover would close it when its list scrolls. */}
                  <span className="fx-share-search">
                    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
                    <input type="text" autoComplete="off" value={query} placeholder="Find a teammate" aria-label="Find a teammate to give access"
                      onChange={(e) => setQuery(e.target.value)} />
                  </span>
                  {query.trim() && (
                    <ul className="fx-share-matches" role="listbox" aria-label="Teammates">
                      {matches.length === 0 && <li className="fx-share-none">No one matches.</li>}
                      {matches.map((p) => (
                        <li key={p.id}>
                          <button type="button" role="option" aria-selected={false} className="fx-share-match" onClick={() => { setPick(p.id); setQuery(""); }}>{p.name}</button>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
              <div className="fx-share-give-row">
                <LevelToggle value={pickLevel} label="What they can do" onChange={setPickLevel} />
                <button type="button" className="pg-btn primary fx-share-add" disabled={!pick || busy}
                  onClick={() => { const id = pick; if (!id) return; setPick(null); run(() => setMyBoardAccessAction(id, pickLevel, boardId)); }}>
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

/** View only / Can edit, as two joined buttons (our own control, not the browser's dropdown). */
function LevelToggle({ value, onChange, disabled, label }: { value: "VIEW" | "EDIT"; onChange: (v: "VIEW" | "EDIT") => void; disabled?: boolean; label: string }) {
  return (
    <span className="fx-share-seg" role="radiogroup" aria-label={label}>
      {(["VIEW", "EDIT"] as const).map((v) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} disabled={disabled}
          className={value === v ? "on" : undefined} onClick={() => onChange(v)}>
          {LEVEL_LABEL[v]}
        </button>
      ))}
    </span>
  );
}

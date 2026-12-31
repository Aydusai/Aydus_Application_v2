"use client";

import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Floating } from "./floating";
import { PersonPhoto } from "./avatar";
import { listMyBoardAccessAction, setMyBoardAccessAction, removeMyBoardAccessAction, type BoardAccessData } from "@/app/board-share-actions";

type Level = "VIEW" | "EDIT";

const PEOPLE_ICON = (
  <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </svg>
);
const SEARCH_ICON = (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
);
const CHEVRON = (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
);
const TICK = (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
);
const LEVEL_LABEL: Record<Level, string> = { VIEW: "Can view", EDIT: "Can edit" };

/**
 * The small people button beside a board in the menu. It opens "<Name>'s
 * board" ("Your board" for your own): one "Add a teammate" box with the access
 * level built in, then everyone with access. The owner and managers are shown
 * but locked; anyone else can be changed or removed from their level menu. A
 * popover on desktop, a bottom sheet on a phone.
 */
export function BoardShareButton({ boardId, ownerName }: { boardId?: string; ownerName?: string } = {}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  // Your own board (no boardId), or a teammate's board in the Team boards list.
  const first = ownerName?.trim().split(/\s+/)[0];
  const title = boardId ? (first ? `${first}’s board` : "Their board") : "Your board";
  const label = boardId ? `Who can see ${ownerName ? `${ownerName}’s` : "this"} board` : "Who can see your board";
  return (
    <>
      <button ref={anchor} type="button" className="fx-team-chev fx-share-btn" aria-haspopup="dialog" aria-expanded={open}
        aria-label={label} title={label} onClick={() => setOpen((v) => !v)}>
        {PEOPLE_ICON}
      </button>
      {open && (
        <Floating anchor={anchor} open={open} onClose={() => setOpen(false)} width={380} sheet sheetTitle={title}
          className="ui-pop fx-share" role="dialog" ariaLabel={label}>
          <ShareBody boardId={boardId} title={title} />
        </Floating>
      )}
    </>
  );
}

function ShareBody({ boardId, title }: { boardId?: string; title: string }) {
  const router = useRouter();
  const [data, setData] = useState<BoardAccessData | null>(null);
  const [err, setErr] = useState("");
  const [pick, setPick] = useState<string | null>(null);
  const [pickLevel, setPickLevel] = useState<Level>("VIEW");
  const [busy, startT] = useTransition();
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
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

  function choose(id: string) {
    setPick(id);
    setQuery("");
  }
  function clearPick() {
    setPick(null);
    requestAnimationFrame(() => inputRef.current?.focus());
  }
  function add() {
    const id = pick;
    if (!id) return;
    setPick(null);
    run(() => setMyBoardAccessAction(id, pickLevel, boardId));
  }

  const canAdd = !!data?.canManage && data.people.length > 0;

  return (
    <div className="fx-share-body">
      <div className="fx-share-title">{title}</div>
      {err && <div className="fx-share-err" role="alert">{err}</div>}
      {!data ? (
        !err && <div className="ui-empty">Loading…</div>
      ) : (
        <>
          {canAdd && (
            <div className="fx-share-add">
              <div className={`fx-share-addrow${pickPerson ? " has-pick" : ""}`}>
                {pickPerson ? (
                  <span className="fx-share-chip">
                    <Avatar name={pickPerson.name} id={pickPerson.id} size={20} />
                    <span className="fx-share-chip-name">{pickPerson.name}</span>
                    <button type="button" className="fx-share-chip-x" aria-label={`Remove ${pickPerson.name}`} title="Choose someone else" onClick={clearPick}>
                      <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
                    </button>
                  </span>
                ) : (
                  <span className="fx-share-srch">
                    {SEARCH_ICON}
                    <input ref={inputRef} type="text" autoComplete="off" value={query} placeholder="Add a teammate" aria-label="Add a teammate"
                      role="combobox" aria-expanded={!!q} aria-controls="fx-share-matches"
                      onChange={(e) => setQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && matches[0]) { e.preventDefault(); choose(matches[0].id); }
                        if (e.key === "Escape" && query) { e.stopPropagation(); setQuery(""); }
                      }} />
                  </span>
                )}
                <LevelMenu value={pickLevel} onChange={setPickLevel} variant="pill" label="Access for the person you add" />
                {pickPerson && (
                  <button type="button" className="fx-share-addbtn" disabled={busy} onClick={add}>Add</button>
                )}
              </div>
              {/* An inline list, not a floating picker: one inside this popover would close it when its list scrolls. */}
              {!pickPerson && q && (
                <ul id="fx-share-matches" className="fx-share-matches" role="listbox" aria-label="Teammates">
                  {matches.length === 0 && <li className="fx-share-none">No one matches.</li>}
                  {matches.map((p) => (
                    <li key={p.id}>
                      <button type="button" role="option" aria-selected={false} className="fx-share-match" onClick={() => choose(p.id)}>
                        <Avatar name={p.name} id={p.id} size={24} />
                        <span className="fx-share-who">
                          <span className="fx-share-name">{p.name}</span>
                          {p.title && <span className="fx-share-sub">{p.title}</span>}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="fx-share-sec">People with access</div>
          <ul className="fx-share-list">
            <li className="fx-share-row">
              <Avatar name={data.owner.name} id={data.owner.id} size={32} />
              <span className="fx-share-who">
                <span className="fx-share-name">{data.owner.name}</span>
                {(data.mine || data.owner.title) && <span className="fx-share-sub">{data.mine ? "You" : data.owner.title}</span>}
              </span>
              <span className="fx-share-level">Owner</span>
            </li>
            {data.rows.map((r) => (
              <li key={r.id} className="fx-share-row">
                <Avatar name={r.name} id={r.id} size={32} />
                <span className="fx-share-who">
                  <span className="fx-share-name">{r.name}</span>
                  <span className="fx-share-sub">{r.fixed ? r.reason : r.title || r.reason}</span>
                </span>
                {r.fixed || !data.canManage ? (
                  <span className="fx-share-level">{LEVEL_LABEL[r.level]}</span>
                ) : (
                  <LevelMenu value={r.level} disabled={busy} label={`What ${r.name} can do`}
                    onChange={(v) => { if (v !== r.level) run(() => setMyBoardAccessAction(r.id, v, boardId)); }}
                    onRemove={() => run(() => removeMyBoardAccessAction(r.id, boardId))} />
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** Initials in a soft colour that stays the same for each person, with their photo over it when they have one. */
const TINTS = [
  { bg: "#E0E7FF", fg: "#3730A3" },
  { bg: "#FCE7F3", fg: "#9D174D" },
  { bg: "#FFEDD5", fg: "#9A3412" },
  { bg: "#DCFCE7", fg: "#166534" },
  { bg: "#E0F2FE", fg: "#075985" },
  { bg: "#FEF9C3", fg: "#854D0E" },
  { bg: "#F3E8FF", fg: "#6B21A8" },
];
function Avatar({ name, id, size }: { name: string; id: string; size: number }) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const ini = parts.length === 0 ? "?" : ((parts[0][0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] ?? "" : parts[0][1] ?? "")).toUpperCase();
  let h = 0;
  for (const ch of name.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const c = TINTS[h % TINTS.length];
  return (
    <span className="fx-share-av" aria-hidden="true" style={{ width: size, height: size, background: c.bg, color: c.fg, fontSize: size >= 28 ? 11 : 9 }}>
      {ini}
      <PersonPhoto userId={id} />
    </span>
  );
}

/**
 * "Can view ⌄" / "Can edit ⌄": our own small menu, not the browser's
 * dropdown. It sits inside the popover (a separate floating panel would close
 * the popover when scrolled) and opens upward when there's no room below.
 * With onRemove it also offers "Remove access".
 */
function LevelMenu({ value, onChange, onRemove, disabled, label, variant = "plain" }: {
  value: Level; onChange: (v: Level) => void; onRemove?: () => void; disabled?: boolean; label: string; variant?: "plain" | "pill";
}) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const w = wrap.current, m = menu.current;
    if (!w || !m) return;
    const box = w.closest(".flt-pop, .flt-sheet")?.getBoundingClientRect();
    const r = w.getBoundingClientRect();
    const bottom = Math.min(box?.bottom ?? window.innerHeight, window.innerHeight);
    const top = Math.max(box?.top ?? 0, 0);
    setUp(bottom - r.bottom < m.offsetHeight + 8 && r.top - top > bottom - r.bottom);
    m.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent | TouchEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", down);
    document.addEventListener("touchstart", down);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("touchstart", down); };
  }, [open]);

  const close = () => { setOpen(false); wrap.current?.querySelector<HTMLButtonElement>(".fx-share-lvl")?.focus(); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.stopPropagation(); close(); return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const items = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
      const i = items.indexOf(document.activeElement as HTMLButtonElement);
      items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
    }
    if (e.key === "Tab") setOpen(false);
  };

  return (
    <span ref={wrap} className="fx-share-lvl-wrap" onKeyDown={open ? onKey : undefined}>
      <button type="button" className={`fx-share-lvl${variant === "pill" ? " is-pill" : ""}`} disabled={disabled}
        aria-haspopup="menu" aria-expanded={open} aria-label={`${label}: ${LEVEL_LABEL[value]}`} onClick={() => setOpen((v) => !v)}>
        {LEVEL_LABEL[value]}{CHEVRON}
      </button>
      {open && (
        <div ref={menu} className={`fx-share-menu${up ? " is-up" : ""}`} role="menu" aria-label={label}>
          {(["VIEW", "EDIT"] as const).map((v) => (
            <button key={v} type="button" role="menuitemradio" aria-checked={value === v} className="fx-share-mi"
              onClick={() => { close(); onChange(v); }}>
              <span>{LEVEL_LABEL[v]}</span>{value === v && TICK}
            </button>
          ))}
          {onRemove && (
            <>
              <div className="fx-share-msep" role="separator" />
              <button type="button" role="menuitem" className="fx-share-mi is-danger" onClick={() => { setOpen(false); onRemove(); }}>
                Remove access
              </button>
            </>
          )}
        </div>
      )}
    </span>
  );
}

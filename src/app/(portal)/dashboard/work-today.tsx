"use client";

import { useEffect, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "../confirm";
import { PersonAvatar } from "../avatar";
import { markOfficeTodayAction, requestWfhTodayAction } from "@/app/work-today-actions";
import { clockInAction, clockOutAction } from "@/app/leave-attendance-actions";
import type { WorkToday, WhoRow } from "@/lib/work-today";

/* Styles: src/app/styles/rd-home.css (wt-). Locked canvas boards: "Office or home today". */

const I = {
  office: <path d="M3 21h18M5 21V7l7-4 7 4v14M10 21v-4h4v4" />,
  home: <path d="M3 11 12 4l9 7v9h-6v-6H9v6H3z" />,
  tick: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  out: <path d="M9 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3M14 17l5-5-5-5M19 12H9" />,
  cal: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  people: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.5 3.4-5 6.5-5s5.7 1.5 6.5 5M16 4.5a3.5 3.5 0 0 1 0 7M18 15c2 .6 3.2 2.2 3.5 5" /></>,
};
const Ico = ({ d, size = 16, sw = 1.8 }: { d: React.ReactNode; size?: number; sw?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
);

function nowLabel(iso: string): string {
  const t = new Date(new Date(iso).getTime() + 5.5 * 3600 * 1000);
  const h = t.getUTCHours(), m = t.getUTCMinutes();
  return `${h % 12 || 12}:${String(m).padStart(2, "0")}${h < 12 ? "am" : "pm"}`;
}

export function WorkTodayBar({ wt }: { wt: WorkToday }) {
  const router = useRouter();
  const [state, setState] = useState(wt.state);
  const [justNow, setJustNow] = useState(false);
  const [popup, setPopup] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => { setState(wt.state); }, [wt.state]);

  function office() {
    if (state.kind === "wfo" || pending) return;
    if (state.kind === "wfh") {
      if (state.status === "APPROVED") { setErr("Your WFH for today is already approved, so it can't be switched."); return; }
      if (state.status === "PENDING") { setSwitching(true); return; }
    }
    doOffice();
  }
  function doOffice() {
    const before = state;
    setErr(null);
    setSwitching(false);
    // Instant: show the answer now, save in the background.
    setState({ kind: "wfo", answeredAt: new Date().toISOString() });
    setJustNow(true);
    start(async () => {
      const res = await markOfficeTodayAction();
      if (!res.ok) { setState(before); setJustNow(false); setErr(res.message); return; }
      router.refresh();
    });
  }

  function home() {
    if (isWfh || pending) return;
    setErr(null);
    if (!wt.homeByDefault) { setPopup(true); return; }
    // Saturday: home needs no approval, so it switches straight back.
    const before = state;
    setState({ kind: "wfh", status: "DEFAULT", requestId: "" });
    start(async () => {
      const res = await requestWfhTodayAction("");
      if (!res.ok) { setState(before); setErr(res.message); return; }
      router.refresh();
    });
  }

  const isWfo = state.kind === "wfo";
  const isWfh = state.kind === "wfh";
  const mgr = wt.managerName ?? "your manager";
  const title = isWfo ? "You're working from office today" : isWfh ? "You're working from home today" : "Are you working from office today?";
  const sub = isWfo
    ? `${wt.dateLabel} · marked ${justNow ? "just now" : `at ${nowLabel(state.answeredAt)}`} · you can change this until the end of the day`
    : isWfh
      ? state.status === "DEFAULT"
        ? `${wt.dateLabel} · Saturdays are from home by default · tap WFO if you came in`
        : state.status === "APPROVED"
        ? `${wt.dateLabel} · approved · you can clock in now`
        : `${wt.dateLabel} · waiting for ${mgr} to approve · you can clock in now`
      : wt.dateLabel;

  return (
    <>
      <div className={`wt-bar${state.kind === "ask" ? " is-ask" : ""}`} role="status">
        <span className="wt-ico"><Ico d={isWfo ? I.tick : isWfh ? I.home : I.office} size={17} sw={isWfo ? 2 : 1.8} /></span>
        <div className="wt-text">
          <div className="wt-title">{title}</div>
          <div className="wt-sub">{sub}</div>
          {err && <div className="wt-err" role="alert">{err}</div>}
        </div>
        <div className="wt-seg">
          <button type="button" className={`wt-chip${isWfo ? " on" : ""}`} aria-pressed={isWfo} onClick={office}><Ico d={I.office} />WFO</button>
          <button type="button" className={`wt-chip${isWfh ? " on" : ""}`} aria-pressed={isWfh} onClick={home}><Ico d={I.home} />WFH</button>
        </div>
      </div>
      {popup && (
        <WfhPopup
          dateLabel={wt.dateLabel}
          manager={mgr}
          onClose={() => setPopup(false)}
          onSend={(reason) => {
            // Instant: close and show "working from home" now; the request is sent in the background.
            const before = state;
            setPopup(false);
            setErr(null);
            setState({ kind: "wfh", status: "PENDING", requestId: "" });
            start(async () => {
              const res = await requestWfhTodayAction(reason);
              if (!res.ok) { setState(before); setErr(res.message); return; }
              router.refresh();
            });
          }}
        />
      )}
      {switching && (
        <ConfirmDialog
          title="Switch to working from office?"
          body={`Your WFH request for ${wt.dateLabel} is still waiting for ${mgr}. Switching will withdraw it and mark you in the office today.`}
          confirmLabel="Switch to WFO"
          cancelLabel="Keep WFH"
          pendingLabel="Switching…"
          tone="primary"
          pending={pending}
          onConfirm={doOffice}
          onCancel={() => setSwitching(false)}
        />
      )}
    </>
  );
}

function WfhPopup({ dateLabel, manager, onClose, onSend }: {
  dateLabel: string; manager: string; onClose: () => void; onSend: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [onClose]);
  const send = () => onSend(reason.trim());

  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="wt-dim" onClick={onClose}>
      <div className="wt-pop" role="dialog" aria-modal="true" aria-labelledby="wt-pop-t" onClick={(e) => e.stopPropagation()}>
        <div className="wt-pop-head">
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 id="wt-pop-t" className="wt-pop-title">Work from home today</h2>
            <div className="wt-pop-sub">This goes to {manager} for approval.</div>
          </div>
          <button type="button" className="wt-x" aria-label="Close" onClick={onClose}>
            <Ico d={<path d="M6 6l12 12M18 6 6 18" />} size={18} />
          </button>
        </div>
        <div className="wt-pop-body">
          <div>
            <div className="wt-lbl">Date</div>
            <div className="wt-inp is-ro"><Ico d={I.cal} />{dateLabel} · 1 day</div>
          </div>
          <label style={{ display: "block" }}>
            <div className="wt-lbl">Reason (optional)</div>
            <input className="wt-inp" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="A short note for your manager" maxLength={2000} autoFocus
              onKeyDown={(e) => { if (e.key === "Enter") send(); }} />
          </label>
        </div>
        <div className="wt-pop-foot">
          <button type="button" className="ui-btn" onClick={onClose}>Cancel</button>
          <button type="button" className="ui-btn is-primary" onClick={send}>Send request</button>
        </div>
      </div>
    </div>,
    document.body
  );
}

/** Header Clock in / Clock out, shown only to people who clock in online today (remote, or WFH today). */
export function ClockButtons({ clockedIn }: { clockedIn: boolean }) {
  const router = useRouter();
  const [inNow, setInNow] = useState(clockedIn);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => { setInNow(clockedIn); }, [clockedIn]);
  function tap(goingIn: boolean) {
    setErr(null);
    setInNow(goingIn);
    start(async () => {
      const res = await (goingIn ? clockInAction() : clockOutAction());
      if (!res.ok) { setInNow(!goingIn); setErr(res.message); return; }
      router.refresh();
    });
  }
  return (
    <>
      <button type="button" className="pg-btn" disabled={inNow || pending} onClick={() => tap(true)}><Ico d={I.clock} />Clock in</button>
      <button type="button" className="pg-btn" disabled={!inNow || pending} onClick={() => tap(false)}><Ico d={I.out} />Clock out</button>
      {err && <span className="wt-err" role="alert" style={{ flexBasis: "100%" }}>{err}</span>}
    </>
  );
}

const LABEL: Record<WhoRow["status"], string> = { WFO: "WFO", WFH: "WFH", LEAVE: "On leave", NONE: "Not marked" };
const TABS: { key: "ALL" | WhoRow["status"]; label: string }[] = [
  { key: "ALL", label: "All" }, { key: "WFO", label: "WFO" }, { key: "WFH", label: "WFH" }, { key: "LEAVE", label: "On leave" }, { key: "NONE", label: "Not marked" },
];

export function WhosInToday({ dateLabel, rows }: { dateLabel: string; rows: WhoRow[] }) {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("ALL");
  const count = (k: (typeof TABS)[number]["key"]) => (k === "ALL" ? rows.length : rows.filter((r) => r.status === k).length);
  const shown = tab === "ALL" ? rows : rows.filter((r) => r.status === tab);
  return (
    <section aria-labelledby="who-h" className="pg-card wt-who">
      <div className="wt-who-head">
        <span className="wt-ico"><Ico d={I.people} size={17} /></span>
        <div className="wt-text">
          <h2 id="who-h" className="wt-who-title">Who&apos;s in today</h2>
          <div className="wt-sub">{dateLabel} · {rows.length} {rows.length === 1 ? "person" : "people"}</div>
        </div>
        <div className="wt-tabs" role="tablist" aria-label="Filter">
          {TABS.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={tab === t.key ? "on" : ""} onClick={() => setTab(t.key)}>
              {t.label} <b>{count(t.key)}</b>
            </button>
          ))}
        </div>
      </div>
      <div className="wt-grid">
        {shown.length === 0 && <div className="wt-empty">Nobody here.</div>}
        {shown.map((r) => (
          <div key={r.id} className="wt-pp">
            <PersonAvatar name={r.name} userId={r.id} size={30} decorative />
            <div className="wt-pp-text">
              <div className="wt-pp-n">{r.name}</div>
              <div className="wt-pp-s">{r.sub}</div>
            </div>
            <span className={`wt-pill p-${r.status.toLowerCase()}`}><i />{LABEL[r.status]}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

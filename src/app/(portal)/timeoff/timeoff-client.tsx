"use client";

import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { submitLeaveAction, decideLeaveAction, deleteLeaveRecordAction } from "@/app/actions";
import type { LeaveStatus } from "@/lib/core";

// ==========================================
// 0. Tabs
// ==========================================

/**
 * Time Off's two screens. Each tab appears only where the permission does, so
 * someone who can't open Leave records never sees it offered.
 */
export function TimeOffNav({ canRequest, canViewRecords }: { canRequest: boolean; canViewRecords: boolean }) {
  const pathname = usePathname();
  const items = [
    { href: "/timeoff", label: "Request leave", show: canRequest, active: pathname === "/timeoff", icon: "M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2zM12 14v4M10 16h4" },
    { href: "/timeoff/records", label: "Leave records", show: canViewRecords, active: pathname.startsWith("/timeoff/records"), icon: "M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8zM14 2v6h6M16 13H8M16 17H8M10 9H8" },
  ].filter((i) => i.show);

  // A lone tab is just a label - nothing to switch between.
  if (items.length < 2) return null;

  return (
    <nav className="fl-tabs" aria-label="Time Off">
      {items.map((i) => (
        <Link key={i.href} href={i.href} aria-current={i.active ? "page" : undefined}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={i.icon} /></svg>
          {i.label}
        </Link>
      ))}
    </nav>
  );
}


// ==========================================
// 1. DatePicker Component
// ==========================================

const MONTHS_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DOW = ["S", "M", "T", "W", "T", "F", "S"];

const pad2 = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad2(m + 1)}-${pad2(d)}`;
const key = (y: number, m: number, d: number) => y * 10000 + (m + 1) * 100 + d;

function parse(s: string) {
  if (!s) return null;
  const [y, m, d] = s.split("-").map(Number);
  return { y, m: m - 1, d };
}
function fmtNice(s: string) {
  const p = parse(s);
  return p ? `${p.d} ${MON[p.m]} ${p.y}` : "";
}

export function DatePicker({
  value,
  min,
  max,
  isDisabled,
  onChange,
  align = "left",
  compact = false,
  plain = false,
  line = false,
  clearable = false,
  disabled = false,
  flow = false,
  placeholder = "Select a date",
  id,
}: {
  value: string;
  min?: string;
  /** Last selectable day (YYYY-MM-DD). */
  max?: string;
  /** Rule for greying out other days, e.g. comp off allows only Sundays and holidays. */
  isDisabled?: (iso: string) => boolean;
  onChange: (v: string) => void;
  /**
   * Which edge the calendar hangs from. A right-hand field inside a narrow
   * dialog pushed the calendar past the edge and clipped the last column, so
   * those pass "right".
   */
  align?: "left" | "right";
  /** Boxed and small, for a table cell rather than a form field. */
  compact?: boolean;
  /** Just the date as text (or "-"), no box or icon; one click opens the calendar. */
  plain?: boolean;
  /** An underlined field like the form inputs beside it, no box. */
  line?: boolean;
  /** Offer "Clear date" in the calendar. */
  clearable?: boolean;
  disabled?: boolean;
  /** The Flow look (fp-date): a 40px field with the calendar icon on the left, and a neutral calendar. */
  flow?: boolean;
  /** What an empty field says (flow look). */
  placeholder?: string;
  /** For a <label htmlFor>. */
  id?: string;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const initial = parse(value) || parse(min || "") || null;
  const today = new Date();
  const [view, setView] = useState(() =>
    initial ? { y: initial.y, m: initial.m } : { y: today.getUTCFullYear(), m: today.getUTCMonth() }
  );

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      // The calendar itself is portaled to <body> now, outside wrapRef's own
      // subtree - without also checking panelRef, clicking inside it (the
      // month arrows, an empty cell) would read as an "outside" click and
      // close the picker before the actual selection could register.
      if (wrapRef.current?.contains(t) || panelRef.current?.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  // Where the calendar sits, in screen coordinates - recomputed on open and
  // whenever anything that could move the anchor happens. A table scrolls
  // sideways (sometimes with overflow-y forced to "auto" as a side effect),
  // and a calendar positioned relative to a cell inside it gets clipped by
  // the table's own scroll box; drawn on <body> instead, it can't be.
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const PANEL_WIDTH = 288;
  useLayoutEffect(() => {
    if (!open) { setPos(null); return; }
    const place = () => {
      const el = wrapRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const left = align === "right" ? r.right - PANEL_WIDTH : r.left;
      // Below the field when it fits; otherwise above it; otherwise as low as
      // the window allows, so the whole month is always on screen.
      const h = panelRef.current?.offsetHeight || 380;
      const below = r.bottom + 8, above = r.top - 8 - h;
      const top = below + h <= window.innerHeight - 8 ? below : above >= 8 ? above : Math.max(8, window.innerHeight - 8 - h);
      setPos({
        top,
        left: Math.max(8, Math.min(left, window.innerWidth - PANEL_WIDTH - 8)),
      });
    };
    place();
    const raf = requestAnimationFrame(place); // again once the calendar exists and can be measured
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open, align]);

  const minP = parse(min || "");
  const minKey = minP ? key(minP.y, minP.m, minP.d) : -Infinity;
  const maxP = parse(max || "");
  const maxKey = maxP ? key(maxP.y, maxP.m, maxP.d) : Infinity;
  const sel = parse(value);
  const todayKey = key(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());

  const firstDow = new Date(Date.UTC(view.y, view.m, 1)).getUTCDay();
  const days = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate();

  const cells: (number | null)[] = [];
  for (let i = 0; i < firstDow; i++) cells.push(null);
  for (let d = 1; d <= days; d++) cells.push(d);

  const shift = (delta: number) => {
    const nm = view.m + delta;
    setView({ y: view.y + Math.floor(nm / 12), m: ((nm % 12) + 12) % 12 });
  };

  return (
    <div ref={wrapRef} style={{ position: "relative" }}>
      {flow ? (
        <button
          type="button"
          id={id}
          onClick={() => setOpen((o) => !o)}
          disabled={disabled}
          aria-expanded={open}
          className={`fp-date${value ? "" : " is-empty"}${open ? " is-open" : ""}`}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2z" />
          </svg>
          {value ? fmtNice(value) : placeholder}
        </button>
      ) : (
      <button
        type="button"
        id={id}
        onClick={() => setOpen((o) => !o)}
        disabled={disabled}
        style={
          line
            ? {
                width: "100%", textAlign: "left", fontFamily: "var(--font-serif)", fontSize: 18,
                color: value ? "var(--ink)" : "var(--faint)", background: "transparent", border: 0,
                borderBottom: `1px solid ${open ? "var(--soft)" : "var(--line)"}`, borderRadius: 0,
                padding: "6px 30px 11px 2px", cursor: disabled ? "default" : "pointer", position: "relative",
              }
            : plain
            ? {
                textAlign: "left", fontFamily: "var(--font-sans)", fontSize: 13.5, lineHeight: 1.5,
                color: value ? "var(--ink)" : "var(--faint)", background: "none", border: 0,
                // The whole cell is the target, not just the text or "-".
                display: "block", width: "100%", padding: "10px 0", margin: "-9px 0",
                cursor: disabled ? "default" : "pointer",
              }
            : compact
            ? {
                width: "100%", textAlign: "left", fontFamily: "var(--font-sans)", fontSize: 13,
                color: value ? "var(--ink)" : "var(--faint)", background: "var(--paper)",
                border: `1px solid ${open ? "var(--soft)" : "var(--line)"}`, borderRadius: 7,
                padding: "6px 22px 6px 7px", cursor: "pointer", position: "relative", minWidth: 0,
              }
            : {
                width: "100%", textAlign: "left", fontFamily: "var(--font-sans)", fontSize: 14.5,
                color: value ? "var(--ink)" : "var(--faint)", background: "var(--paper)",
                border: `1px solid ${open ? "var(--soft)" : "var(--line)"}`, borderRadius: 12,
                minHeight: 42, padding: "9px 34px 9px 13px", cursor: "pointer", position: "relative",
              }
        }
      >
        {value ? fmtNice(value) : compact || plain ? "-" : "Select a date"}
        {!plain && (
          <span style={{ position: "absolute", right: line ? 4 : compact ? 6 : 12, top: line ? 12 : compact ? 7 : 13, color: "var(--soft)" }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="4" width="18" height="18" rx="2" /><path d="M3 9h18M8 2v4M16 2v4" />
            </svg>
          </span>
        )}
      </button>
      )}

      {open && pos && typeof document !== "undefined" && createPortal(
        <div
          ref={panelRef}
          data-datepicker-panel=""
          style={{
            position: "fixed", zIndex: 80, top: pos.top, left: pos.left,
            width: PANEL_WIDTH, maxWidth: "90vw",
            background: "var(--kb-FFFFFF)", borderRadius: 22, padding: 16, boxSizing: "border-box", fontFamily: "var(--font-studio)", color: "var(--studio-ink)",
            boxShadow: "0 24px 60px -18px rgba(20,22,31,.28), 0 0 0 1px rgba(20,22,31,.05)", animation: "ui-pop-in .18s var(--ease-out)", transformOrigin: "top center",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
            <div style={flow ? { fontSize: 16, fontWeight: 600, paddingLeft: 4 } : { fontFamily: "var(--font-studio-display)", fontSize: 19, fontWeight: 700, letterSpacing: "-0.01em", paddingLeft: 4 }}>{MONTHS_FULL[view.m]} {view.y}</div>
            <div style={{ display: "flex", gap: 6 }}>
              <NavBtn onClick={() => shift(-1)}>‹</NavBtn>
              <NavBtn onClick={() => shift(1)}>›</NavBtn>
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 2 }}>
            {DOW.map((d, i) => (
              <div key={i} style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".04em", textTransform: "uppercase", color: "var(--studio-faint)", textAlign: "center", padding: "6px 0 8px" }}>{d}</div>
            ))}
            {cells.map((d, i) => {
              if (d === null) return <div key={i} />;
              const k = key(view.y, view.m, d);
              const disabled = k < minKey || k > maxKey || !!isDisabled?.(iso(view.y, view.m, d));
              const isSel = !!sel && key(sel.y, sel.m, sel.d) === k;
              const isToday = k === todayKey;
              const isWknd = new Date(Date.UTC(view.y, view.m, d)).getUTCDay() % 6 === 0;
              return (
                <button
                  key={i}
                  type="button"
                  disabled={disabled}
                  onClick={() => { onChange(iso(view.y, view.m, d)); setOpen(false); }}
                  style={{
                    fontFamily: "var(--font-studio)", fontSize: 14, fontWeight: isSel || isToday ? 700 : 500, height: 36, border: 0, borderRadius: 999,
                    cursor: disabled ? "default" : "pointer",
                    background: isSel ? (flow ? "#1C1B1A" : "var(--studio-blue)") : isToday ? (flow ? "#EFEDE9" : "var(--studio-blue-tint)") : "transparent",
                    color: disabled ? "#C9CDD8" : isSel ? "#fff" : isToday ? (flow ? "#1C1B1A" : "var(--studio-blue-ink)") : isWknd ? "var(--studio-faint)" : "var(--studio-ink)",
                  }}
                >
                  {d}
                </button>
              );
            })}
          </div>
          {clearable && value && (
            <div style={{ marginTop: 10, textAlign: "right" }}>
              <button
                type="button"
                onClick={() => { onChange(""); setOpen(false); }}
                style={{ minHeight: 32, padding: "0 13px", border: 0, borderRadius: 999, background: "var(--studio-ground)", cursor: "pointer", fontFamily: "var(--font-studio)", fontSize: 13, fontWeight: 600, color: "var(--studio-ink)" }}
              >
                Clear date
              </button>
            </div>
          )}
        </div>,
        document.body
      )}
    </div>
  );
}

function NavBtn({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        width: 34, height: 34, border: 0, background: "var(--studio-ground)", borderRadius: "50%",
        cursor: "pointer", color: "var(--studio-ink)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 17, fontWeight: 700,
      }}
    >
      {children}
    </button>
  );
}



// ==========================================
// 2. StatusBadge Component
// ==========================================

const STATUS_LABEL: Record<LeaveStatus, string> = {
  PENDING: "Pending",
  APPROVED: "Approved",
  DENIED: "Denied",
  CANCELLED: "Cancelled",
};

/** A neutral chip with a dot; only Denied is red. */
export function StatusBadge({ status }: { status: LeaveStatus }) {
  return <span className="fp-status" data-status={status}>{STATUS_LABEL[status] ?? status}</span>;
}


// ==========================================
// 3. LeaveForm Component
// ==========================================

export type Balance = {
  entitlement: number;
  monthlyRate: number;
  accrued: number;
  /** Committed this cycle: approved plus pending. Draws down the allowance. */
  used: number;
  /** Actually taken: approved, and already begun. */
  availed: number;
  available: number;
  remaining: number;
  windowLabel: string;
  cycleEnd: string;
  joinDateLabel: string;
};

/** Trim float noise: 1.5 stays "1.5", 3.0 shows as "3". */
const n1 = (n: number) => String(Math.round(n * 10) / 10);

/**
 * The policy behind the number, on demand. Accrual surprises people - "18 a
 * year" reads as 18 available today - so the rules sit one click from the
 * balance rather than in someone's head.
 */
function LeavePolicyInfo({ entitlement, monthlyRate }: { entitlement: number; monthlyRate: number }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onEsc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onEsc);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="fp-info">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="How paid leave works"
        aria-expanded={open}
        title="How paid leave works"
        className="fp-info-btn"
      >
        i
      </button>

      {open && (
        <div className="fp-pop">
          <div className="fl-h">How paid leave works</div>
          <ul>
            <li>{entitlement} paid leave days per leave cycle.</li>
            <li>{n1(monthlyRate)} paid leave days accrue each month.</li>
            <li>Unused paid leave carries forward within the current leave cycle.</li>
            <li>Unused paid leave cannot be carried forward to the next leave cycle.</li>
            <li>Leave cycle: 1 year from your date of joining.</li>
          </ul>
        </div>
      )}
    </div>
  );
}

/** Mirrors countWorkingDays() in core.ts - Mon–Sat, Sunday is the only day off. */
function workingDays(a: string, b: string): number {
  if (!a || !b) return 0;
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  const start = new Date(Date.UTC(ay, am - 1, ad));
  const end = new Date(Date.UTC(by, bm - 1, bd));
  if (end < start) return 0;
  let n = 0;
  const d = new Date(start.getTime());
  while (d <= end) {
    if (d.getUTCDay() !== 0) n++;
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return n;
}


/**
 * Where somebody stands this cycle: what they've accrued, and what they've
 * availed. Shared by the request form and the records screen - two versions of
 * the same sums would eventually disagree, and nobody could say which was right.
 *
 * `children` is whatever the screen wants underneath: the request form puts the
 * paid/unpaid impact of the dates being picked there.
 */
export function LeaveBalancePanel({
  balance,
  detailed = false,
  children,
}: {
  balance: Balance;
  /** Kept for callers; the Flow look no longer tints the card when a request goes unpaid. */
  warn?: boolean;
  /** Beside the request form: also the meter and the cycle's facts, so the card fills its column. */
  detailed?: boolean;
  children?: React.ReactNode;
}) {
  const usedPct = balance.accrued > 0 ? Math.min(100, Math.round((balance.used / balance.accrued) * 100)) : 0;
  return (
    <div className="fp-card" role="group" aria-label="Leave balance">
      <div className="fp-bal-head">
        <h2 className="fp-card-title">Leave balance</h2>
        <span className="fp-bal-meta">
          Joined {balance.joinDateLabel}<br />Cycle {balance.windowLabel}
        </span>
        <LeavePolicyInfo entitlement={balance.entitlement} monthlyRate={balance.monthlyRate} />
      </div>

      {/* Two figures, both counted from the start of the cycle: what's been
          earned so far, and what's been spent. The cycle's full allowance is
          in the (i) - a "left this cycle" headline invited people to spend
          days they hadn't accrued yet. */}
      <div className="fp-bigs">
        {[
          { n: balance.accrued, label: "paid day(s) accrued till date" },
          { n: balance.availed, label: "paid day(s) availed till date" },
        ].map((s) => (
          <div key={s.label} className="fp-big">
            <div className="fp-big-n">{n1(s.n)}</div>
            <div className="fp-big-l">{s.label}</div>
          </div>
        ))}
      </div>

      {detailed && (
        <>
          <div>
            <div className="fp-meter-head">
              <span>Committed so far</span>
              <span>{n1(balance.used)} of {n1(balance.accrued)} accrued</span>
            </div>
            <div className="fp-meter" role="meter" aria-label="Committed of accrued" aria-valuemin={0} aria-valuemax={balance.accrued} aria-valuenow={balance.used}>
              <div style={{ width: `${usedPct}%` }} />
            </div>
            <div className="fp-hint" style={{ marginTop: 7 }}>Approved and pending requests both count.</div>
          </div>
          <div className="fp-facts">
            {[
              { n: n1(balance.available), label: "free to take now" },
              { n: n1(balance.entitlement), label: "days a full cycle" },
              { n: n1(balance.monthlyRate), label: "added each month" },
            ].map((f) => (
              <div key={f.label}>
                <div className="fp-fact-n">{f.n}</div>
                <div className="fp-fact-l">{f.label}</div>
              </div>
            ))}
          </div>
        </>
      )}
      {children}
    </div>
  );
}

export function LeaveForm({ balance }: { balance: Balance }) {
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Paid leave builds up monthly, so a request is only paid as far as what's
  // been accrued and not already committed. The rest is unpaid.
  const days = workingDays(start, end);
  const paid = Math.round(Math.max(0, Math.min(days, balance.available)) * 10) / 10;
  const over = Math.round((days - paid) * 10) / 10;

  function submit() {
    setError("");
    if (!start || !end) return setError("Please choose both dates.");
    if (days < 1) return setError("That range has no working days - Sunday is excluded.");
    startTransition(async () => {
      const res = await submitLeaveAction({ startDate: start, endDate: end, reason });
      if (res.ok) {
        setDone(res.message);
        setStart(""); setEnd(""); setReason("");
      } else {
        setError(res.message);
      }
    });
  }

  // The form on the left, the balance it draws on beside it (below on a phone).
  if (done) {
    return (
      <section className="fp-pair" aria-label="Request leave">
        <div className="fp-card" style={{ alignItems: "flex-start" }}>
          <span className="fl-chip ok">Received</span>
          <h2 className="fp-card-title">Request submitted</h2>
          <p className="fl-muted" style={{ margin: 0, fontSize: 14.5, maxWidth: "48ch", lineHeight: 1.55 }}>{done}</p>
          <button type="button" className="fl-btn ghost" onClick={() => setDone(null)}>Submit another request</button>
        </div>
        <LeaveBalancePanel balance={balance} detailed />
      </section>
    );
  }

  return (
    <section className="fp-pair" aria-labelledby="fp-rl-h">
      <div className="fp-card">
        <h2 id="fp-rl-h" className="fp-card-title">Request leave</h2>
        {error && <div className="fp-error" role="alert">{error}</div>}

        <div className="fp-fields">
          <div>
            <label className="fp-label" htmlFor="fp-first-day">First day off</label>
            <DatePicker flow id="fp-first-day" value={start} onChange={(v) => { setStart(v); if (!end || end < v) setEnd(v); }} />
          </div>
          <div>
            <label className="fp-label" htmlFor="fp-last-day">Last day off</label>
            <DatePicker flow id="fp-last-day" value={end} min={start || undefined} onChange={setEnd} align="right" />
          </div>
        </div>

        <div className="fp-note" role="status">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 22a10 10 0 100-20 10 10 0 000 20zM12 16v-4M12 8h.01" /></svg>
          <span>
            {!days ? (
              "Pick your dates to see the impact of this request."
            ) : over > 0 ? (
              <>This request is <b>{days}</b> working day(s): <b>{n1(paid)}</b> paid + <b>{n1(over)}</b> unpaid.</>
            ) : (
              <>This request is <b>{days}</b> working day(s), all paid.</>
            )}
          </span>
        </div>

        <div>
          <label className="fp-label" htmlFor="fp-reason">Reason <span className="fp-opt">(optional)</span></label>
          <textarea
            id="fp-reason"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="A short note about your leave"
            className="fl-input"
            style={{ minHeight: 84 }}
          />
        </div>

        <div className="fp-actions" style={{ marginTop: "auto" }}>
          <button type="button" className="fl-btn" onClick={submit} disabled={pending}>
            {pending ? "Submitting…" : "Submit request"}
          </button>
          <span className="fp-hint">Sunday isn&rsquo;t counted.</span>
        </div>
      </div>

      <LeaveBalancePanel balance={balance} warn={over > 0} detailed />
    </section>
  );
}


// ==========================================
// 4a. DeleteRecordButton Component
// ==========================================

export function DeleteRecordButton({ id, label }: { id: string; label: string }) {
  const [pending, startT] = useTransition();
  const router = useRouter();

  function remove() {
    if (!confirm(`Delete this leave record for ${label}? This can’t be undone.`)) return;
    startT(async () => {
      const res = await deleteLeaveRecordAction(id);
      if (!res.ok) alert(res.message || "Couldn’t delete the record.");
      else router.refresh();
    });
  }

  return (
    <button type="button" onClick={remove} disabled={pending} title="Delete record" className="fp-link-btn danger">
      {pending ? "…" : "Delete"}
    </button>
  );
}


// ==========================================
// 4. DecisionButtons Component
// ==========================================

export function DecisionButtons({ requestId }: { requestId: string }) {
  const [pending, startT] = useTransition();
  const [err, setErr] = useState("");
  const router = useRouter();

  function decide(action: "approve" | "deny") {
    setErr("");
    startT(async () => {
      const res = await decideLeaveAction(requestId, action);
      if (!res.ok) setErr(res.message);
      else router.refresh();
    });
  }

  return (
    <div className="fp-row-end">
      <div className="fp-row-btns">
        <button type="button" className="fl-btn ghost" style={{ height: 34, fontSize: 13.5 }} disabled={pending} onClick={() => decide("deny")}>
          Deny
        </button>
        <button type="button" className="fl-btn" style={{ height: 34, fontSize: 13.5 }} disabled={pending} onClick={() => decide("approve")}>
          Approve
        </button>
      </div>
      {err && <span className="fl-error">{err}</span>}
    </div>
  );
}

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
    { href: "/timeoff", label: "Request leave", show: canRequest, active: pathname === "/timeoff" },
    { href: "/timeoff/records", label: "Leave records", show: canViewRecords, active: pathname.startsWith("/timeoff/records") },
  ].filter((i) => i.show);

  // A lone tab is just a label - nothing to switch between.
  if (items.length < 2) return null;

  return (
    <nav className="studio-tabs" aria-label="Time Off">
      {items.map((i) => (
        <Link key={i.href} href={i.href} aria-current={i.active ? "page" : undefined} className={`studio-tab${i.active ? " is-active" : ""}`}>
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
  onChange,
  align = "left",
  compact = false,
  plain = false,
  line = false,
  clearable = false,
  disabled = false,
}: {
  value: string;
  min?: string;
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
      setPos({
        top: r.bottom + 8,
        left: Math.max(8, Math.min(left, window.innerWidth - PANEL_WIDTH - 8)),
      });
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open, align]);

  const minP = parse(min || "");
  const minKey = minP ? key(minP.y, minP.m, minP.d) : -Infinity;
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
      <button
        type="button"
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

      {open && pos && typeof document !== "undefined" && createPortal(
        <div
          ref={panelRef}
          data-datepicker-panel=""
          style={{
            position: "fixed", zIndex: 80, top: pos.top, left: pos.left,
            width: PANEL_WIDTH, maxWidth: "90vw",
            background: "#fff", borderRadius: 22, padding: 16, boxSizing: "border-box", fontFamily: "var(--font-studio)", color: "var(--studio-ink)",
            boxShadow: "0 24px 60px -18px rgba(20,22,31,.28), 0 0 0 1px rgba(20,22,31,.05)", animation: "ui-pop-in .18s var(--ease-out)", transformOrigin: "top center",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
            <div style={{ fontFamily: "var(--font-studio-display)", fontSize: 19, fontWeight: 700, letterSpacing: "-0.01em", paddingLeft: 4 }}>{MONTHS_FULL[view.m]} {view.y}</div>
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
              const disabled = k < minKey;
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
                    background: isSel ? "var(--studio-blue)" : isToday ? "var(--studio-blue-tint)" : "transparent",
                    color: disabled ? "#C9CDD8" : isSel ? "#fff" : isToday ? "var(--studio-blue-ink)" : isWknd ? "var(--studio-faint)" : "var(--studio-ink)",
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

const STATUS_MAP: Record<LeaveStatus, [string, string]> = {
  PENDING: ["badge badge-warn", "Pending"],
  APPROVED: ["badge badge-ok", "Approved"],
  DENIED: ["badge badge-err", "Denied"],
  CANCELLED: ["badge", "Cancelled"],
};

export function StatusBadge({ status }: { status: LeaveStatus }) {
  const [cls, label] = STATUS_MAP[status] ?? ["badge", status];
  return <span className={cls}>{label}</span>;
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
    <div ref={wrapRef} style={{ position: "relative", flexShrink: 0 }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="How paid leave works"
        aria-expanded={open}
        title="How paid leave works"
        style={{
          width: 20, height: 20, borderRadius: "50%", cursor: "pointer",
          border: `1px solid ${open ? "var(--ink)" : "var(--line)"}`,
          background: open ? "var(--ink)" : "transparent",
          color: open ? "var(--paper)" : "var(--soft)",
          fontFamily: "var(--font-sans)", fontSize: 12, fontWeight: 700, lineHeight: 1,
          display: "flex", alignItems: "center", justifyContent: "center",
          letterSpacing: 0, textTransform: "none", padding: 0,
        }}
      >
        i
      </button>

      {open && (
        <div
          style={{
            position: "absolute", right: 0, top: "calc(100% + 8px)", zIndex: 30,
            width: 310, maxWidth: "78vw", background: "#fff",
            border: 0, borderRadius: 18, padding: "16px 18px",
            boxShadow: "0 24px 60px -18px rgba(20,22,31,.28), 0 0 0 1px rgba(20,22,31,.05)", animation: "ui-pop-in .18s var(--ease-out)", transformOrigin: "top center", textAlign: "left",
          }}
        >
          <div style={{ fontSize: 10.5, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--soft)", fontWeight: 600, marginBottom: 10 }}>
            How paid leave works
          </div>
          <ul
            style={{
              margin: 0, paddingLeft: 15, display: "flex", flexDirection: "column", gap: 7,
              fontFamily: "var(--font-sans)", fontSize: 12.5, lineHeight: 1.5,
              color: "var(--soft)", fontWeight: 400, letterSpacing: 0, textTransform: "none",
            }}
          >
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
  warn = false,
  detailed = false,
  children,
}: {
  balance: Balance;
  warn?: boolean;
  /** Beside the request form: also the meter and the cycle's facts, so the card fills its column. */
  detailed?: boolean;
  children?: React.ReactNode;
}) {
  const usedPct = balance.accrued > 0 ? Math.min(100, Math.round((balance.used / balance.accrued) * 100)) : 0;
  return (
    <div style={{ background: warn ? "var(--studio-peach)" : "var(--studio-blue-tint)", borderRadius: 22, padding: "22px 24px", boxSizing: "border-box", minWidth: 0, display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 16 }}>
        <h2 style={{ margin: 0, fontFamily: "var(--font-studio-display)", fontWeight: 700, fontSize: 21, letterSpacing: "-0.01em" }}>Leave balance</h2>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
          <span style={{ textAlign: "right", fontSize: 12.5, color: "#3A3F4F", fontWeight: 500, lineHeight: 1.45 }}>
            Joined {balance.joinDateLabel}<br />Cycle {balance.windowLabel}
          </span>
          <LeavePolicyInfo entitlement={balance.entitlement} monthlyRate={balance.monthlyRate} />
        </div>
      </div>

      {/* Two figures, both counted from the start of the cycle: what's been
          earned so far, and what's been spent. The cycle's full allowance is
          in the (i) - a "left this cycle" headline invited people to spend
          days they hadn't accrued yet. */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12 }}>
        {[
          { n: balance.accrued, label: "paid day(s) accrued till date" },
          { n: balance.availed, label: "paid day(s) availed till date" },
        ].map((s) => (
          <div key={s.label} style={{ background: "rgba(255,255,255,.75)", borderRadius: 16, padding: "14px 16px" }}>
            <div style={{ fontFamily: "var(--font-studio-display)", fontSize: 40, fontWeight: 800, lineHeight: 1, letterSpacing: "-.02em" }}>
              {n1(s.n)}
            </div>
            <div style={{ fontSize: 13, color: "#3A3F4F", marginTop: 6 }}>{s.label}</div>
          </div>
        ))}
      </div>

      {detailed && (
        <div style={{ marginTop: "auto", paddingTop: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ background: "rgba(255,255,255,.75)", borderRadius: 16, padding: "14px 16px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, fontSize: 13.5, fontWeight: 600 }}>
              <span>Committed so far</span>
              <span style={{ color: "#3A3F4F" }}>{n1(balance.used)} of {n1(balance.accrued)} accrued</span>
            </div>
            <div aria-hidden="true" style={{ height: 8, borderRadius: 999, background: "rgba(20,22,31,.08)", overflow: "hidden", marginTop: 10 }}>
              <div style={{ width: `${usedPct}%`, height: "100%", borderRadius: 999, background: warn ? "#E8691C" : "var(--studio-blue)" }} />
            </div>
            <div style={{ fontSize: 12.5, color: "#3A3F4F", marginTop: 8 }}>Approved and pending requests both count.</div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10 }}>
            {[
              { n: n1(balance.available), label: "free to take now" },
              { n: n1(balance.entitlement), label: "days a full cycle" },
              { n: n1(balance.monthlyRate), label: "added each month" },
            ].map((f) => (
              <div key={f.label} style={{ background: "rgba(255,255,255,.55)", borderRadius: 14, padding: "10px 12px" }}>
                <div style={{ fontFamily: "var(--font-studio-display)", fontSize: 22, fontWeight: 800, lineHeight: 1.1 }}>{f.n}</div>
                <div style={{ fontSize: 12, color: "#3A3F4F", marginTop: 3 }}>{f.label}</div>
              </div>
            ))}
          </div>
        </div>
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
  const grid: React.CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(340px, 100%), 1fr))", gap: 14, alignItems: "stretch" };

  if (done) {
    return (
      <div style={grid}>
        <div className="studio-card" style={{ display: "flex", flexDirection: "column", gap: 10, alignItems: "flex-start" }}>
          <span style={{ display: "inline-flex", alignItems: "center", height: 26, padding: "0 11px", borderRadius: 999, background: "var(--studio-mint)", color: "var(--studio-mint-ink)", fontSize: 12.5, fontWeight: 700 }}>Received</span>
          <h2 className="studio-card-title">Request submitted</h2>
          <p style={{ fontSize: 15, color: "var(--soft)", margin: "0 0 8px", maxWidth: "48ch", lineHeight: 1.55 }}>{done}</p>
          <button className="btn btn-ghost" onClick={() => setDone(null)}>Submit another request</button>
        </div>
        <LeaveBalancePanel balance={balance} detailed />
      </div>
    );
  }

  return (
    <div style={grid}>
      <div className="studio-card" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <h2 className="studio-card-title">Request leave</h2>
        {error && (
          <div className="badge-err" style={{ display: "block", padding: "11px 14px", borderRadius: 12, fontSize: 14, textTransform: "none", letterSpacing: 0, fontWeight: 500 }}>
            {error}
          </div>
        )}

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12 }}>
          <div>
            <label style={labelStyle}>First day off</label>
            <DatePicker value={start} onChange={(v) => { setStart(v); if (!end || end < v) setEnd(v); }} />
          </div>
          <div>
            <label style={labelStyle}>Last day off</label>
            <DatePicker value={end} min={start || undefined} onChange={setEnd} align="right" />
          </div>
        </div>

        <div style={{ fontSize: 14, padding: "11px 14px", borderRadius: 12, background: over > 0 ? "var(--studio-peach)" : "var(--panel)", color: over > 0 ? "var(--warn)" : "var(--soft)" }}>
          {!days ? (
            "Pick your dates to see the impact of this request."
          ) : over > 0 ? (
            <>This request is <b>{days}</b> working day(s): <b>{n1(paid)}</b> paid + <b>{n1(over)}</b> unpaid.</>
          ) : (
            <>This request is <b>{days}</b> working day(s), all paid.</>
          )}
        </div>

        <div>
          <label style={labelStyle}>Reason <span style={{ textTransform: "none", letterSpacing: 0, color: "var(--faint)", fontWeight: 500 }}>(optional)</span></label>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="A short note about your leave"
            className="studio-input"
            style={{ resize: "vertical", minHeight: 84, lineHeight: 1.5 }}
          />
        </div>

        <div>
          <button className="btn" onClick={submit} disabled={pending}>
            {pending ? "Submitting…" : "Submit request"}
          </button>
        </div>
      </div>

      <LeaveBalancePanel balance={balance} warn={over > 0} detailed />
    </div>
  );
}

const labelStyle: React.CSSProperties = {
  display: "block", fontSize: 12, letterSpacing: ".08em", textTransform: "uppercase",
  fontWeight: 700, color: "var(--soft)", margin: "0 0 7px",
};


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
    <button
      onClick={remove}
      disabled={pending}
      title="Delete record"
      style={{
        background: "none", border: "none", cursor: "pointer", fontFamily: "var(--font-sans)",
        fontSize: 12.5, fontWeight: 600, color: "var(--faint)", padding: "4px 2px",
      }}
      onMouseOver={(e) => (e.currentTarget.style.color = "var(--err)")}
      onMouseOut={(e) => (e.currentTarget.style.color = "var(--faint)")}
    >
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
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn" style={{ padding: "9px 18px", fontSize: 13 }} disabled={pending} onClick={() => decide("approve")}>
          Approve
        </button>
        <button className="btn btn-ghost" style={{ padding: "9px 18px", fontSize: 13 }} disabled={pending} onClick={() => decide("deny")}>
          Deny
        </button>
      </div>
      {err && <span style={{ fontSize: 12, color: "var(--err)" }}>{err}</span>}
    </div>
  );
}

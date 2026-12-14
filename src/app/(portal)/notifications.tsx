"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import { markNotificationsReadAction, deleteNotificationAction, clearNotificationsAction } from "@/app/actions";

export type NotificationItem = {
  id: string;
  message: string;
  href: string | null;
  at: string; // ISO
  read: boolean;
};

/**
 * "3 minutes ago". Computed on the client only - rendering it during SSR would
 * bake in the server's clock and mismatch on hydration a second later.
 */
function ago(iso: string): string {
  const secs = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (secs < 60) return "just now";
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins} min${mins === 1 ? "" : "s"} ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? "" : "s"} ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

type Me = { name: string; email: string; initials: string; label: string };

/** Where a floating menu opens: fixed to the viewport, so the sidebar's own clipping can't cut it off. */
type Spot = { top?: number; bottom?: number; left: number };

/**
 * You, at the foot of the sidebar (as on campaigns.aydus.co): your name and
 * access, opening upwards to the theme, Change password and Log out.
 * `compact` is the collapsed rail: just the avatar.
 */
export function AccountMenu({ me, compact = false }: { me: Me; compact?: boolean }) {
  const [spot, setSpot] = useState<Spot | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!spot) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!menuRef.current?.contains(t) && !btnRef.current?.contains(t)) setSpot(null);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setSpot(null); };
    const close = () => setSpot(null);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); window.removeEventListener("resize", close); };
  }, [spot]);
  function toggle() {
    if (spot) { setSpot(null); return; }
    const r = btnRef.current!.getBoundingClientRect();
    setSpot(compact ? { bottom: window.innerHeight - r.bottom, left: r.right + 10 } : { bottom: window.innerHeight - r.top + 6, left: r.left });
  }
  return (
    <>
      <button ref={btnRef} type="button" className={`acct-btn${compact ? " is-compact" : ""}`} onClick={toggle} aria-expanded={!!spot} aria-haspopup="menu" aria-label={`${me.name}, ${me.label}`} title={compact ? `${me.name} · ${me.label}` : undefined}>
        <span className="acct-avatar" aria-hidden="true">{me.initials}</span>
        {!compact && (
          <>
            <span className="acct-who">
              <span className="acct-name">{me.name}</span>
              <span className="acct-role">{me.label}</span>
            </span>
            <svg className="acct-chev" aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m7 15 5 5 5-5" /><path d="m7 9 5-5 5 5" /></svg>
          </>
        )}
      </button>
      {spot && (
        <div ref={menuRef} className="pop-menu acct-menu" role="menu" style={{ position: "fixed", top: spot.top, bottom: spot.bottom, left: spot.left }}>
          <div className="acct-menu-head">
            <div className="acct-menu-name">{me.name}</div>
            <div className="acct-menu-email">{me.email}</div>
          </div>
          <div className="pop-menu-body">
            <ThemePicker />
          </div>
          <div className="pop-menu-body pop-menu-sep">
            <Link role="menuitem" href="/change-password" className="pop-item" onClick={() => setSpot(null)}>
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
              Change password
            </Link>
            <button role="menuitem" type="button" className="pop-item" onClick={() => signOut({ callbackUrl: "/login" })}>
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5" /><path d="M21 12H9" /></svg>
              Log out
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function NotificationBell({ items, unread, onHero = false }: { items: NotificationItem[]; unread: number; /** White outline, for the Dashboard's blue header. */ onHero?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [spot, setSpot] = useState<Spot>({ top: 0, left: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const [, startT] = useTransition();
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  function toggle() {
    const next = !open;
    if (next && btnRef.current) {
      // Opens below the bell, kept on screen: the bell sits in the sidebar now.
      const r = btnRef.current.getBoundingClientRect();
      const w = Math.min(370, window.innerWidth - 24);
      setSpot({ top: r.bottom + 8, left: Math.max(12, Math.min(r.left, window.innerWidth - w - 12)) });
    }
    setOpen(next);
    // Opening the panel is the acknowledgement - clear the badge, but leave the
    // rows visible so nothing disappears out from under the reader.
    if (next && unread > 0) {
      startT(async () => {
        await markNotificationsReadAction();
        router.refresh();
      });
    }
  }

  function dismiss(id: string) {
    startT(async () => {
      await deleteNotificationAction(id);
      router.refresh();
    });
  }

  function clearAll() {
    // The panel is now empty, so there's nothing left to keep it open for.
    setOpen(false);
    startT(async () => {
      await clearNotificationsAction();
      router.refresh();
    });
  }

  return (
    <div ref={wrapRef} style={{ position: "relative" }}>
      <button
        ref={btnRef}
        type="button"
        className={onHero ? undefined : "bell-btn"}
        onClick={toggle}
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
        style={onHero ? {
          position: "relative", width: 42, height: 42, border: "2px solid var(--kl-FFFFFF)", borderRadius: "50%",
          background: "transparent", color: "var(--kf-FFFFFF)", cursor: "pointer", display: "grid", placeItems: "center",
        } : {
          position: "relative", background: open ? "var(--t-hover)" : undefined,
        }}
      >
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {unread > 0 && (
          <span
            style={{
              position: "absolute", top: -3, right: -3, minWidth: 16, height: 16, padding: "0 4px", boxSizing: "border-box",
              borderRadius: 999, background: onHero ? "var(--studio-red)" : "var(--t-accent)", color: "var(--t-on-accent)", fontSize: 9.5, fontWeight: 700, border: onHero ? 0 : "2px solid var(--t-side)",
              display: "flex", alignItems: "center", justifyContent: "center", lineHeight: 1,
            }}
          >
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="pop-menu"
          style={{
            position: "fixed", top: spot.top, left: spot.left, width: 370, maxWidth: "calc(100vw - 24px)", boxSizing: "border-box",
            padding: 6, transformOrigin: "top left",
          }}
        >
          <div style={{ padding: "8px 8px 10px 10px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
              <span style={{ fontSize: 14, fontWeight: 600 }}>Notifications</span>
              {items.length > 0 && <span className="studio-count">{items.length}</span>}
            </span>
            {items.length > 0 && (
              <button
                type="button"
                onClick={clearAll}
                className="fl-btn ghost sm"
              >
                Clear all
              </button>
            )}
          </div>

          {items.length === 0 ? (
            <div style={{ margin: "0 4px 4px", padding: "24px 18px 26px", borderRadius: 8, background: "var(--t-head)", textAlign: "center" }}>
              <span aria-hidden="true" style={{ width: 40, height: 40, margin: "0 auto 10px", borderRadius: "50%", background: "var(--t-accent-deep)", color: "var(--t-accent)", display: "grid", placeItems: "center" }}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
              </span>
              <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>You&rsquo;re all caught up</div>
              <div style={{ fontSize: 12.5, color: "var(--t-soft2)", lineHeight: 1.5 }}>You&rsquo;ll hear here when work is assigned to you.</div>
            </div>
          ) : (
            <div className="studio-scroll" style={{ maxHeight: 380, overflowY: "auto", display: "flex", flexDirection: "column", gap: 2, padding: "0 2px 2px" }}>
              {items.map((n) => (
                <NotificationRow
                  key={n.id}
                  item={n}
                  onNavigate={() => setOpen(false)}
                  onDismiss={() => dismiss(n.id)}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const ROW_TINTS = [
  { bg: "var(--studio-peach)", fg: "var(--kf-8A3A0E)" },
  { bg: "var(--studio-mint)", fg: "var(--studio-mint-ink)" },
  { bg: "var(--studio-blue-tint)", fg: "var(--studio-blue-ink)" },
];

function NotificationRow({
  item,
  onNavigate,
  onDismiss,
}: {
  item: NotificationItem;
  onNavigate: () => void;
  onDismiss: () => void;
}) {
  // Rendered blank on the server, filled in after mount - see ago().
  const [when, setWhen] = useState("");
  useEffect(() => { setWhen(ago(item.at)); }, [item.at]);

  // The message opens with who did it ("Akshara Sharma assigned..."), so
  // their initials make the row's avatar.
  const words = item.message.split(/\s+/).filter((w) => /^[A-Z]/.test(w)).slice(0, 2);
  const initials = words.map((w) => w[0]).join("") || "A";
  const tint = ROW_TINTS[(initials.charCodeAt(0) + (initials.charCodeAt(1) || 0)) % ROW_TINTS.length];

  const text = (
    <>
      <div style={{ fontSize: 13, color: "var(--t-ink)", lineHeight: 1.45, fontWeight: item.read ? 400 : 500 }}>{item.message}</div>
      <div style={{ fontSize: 12, marginTop: 3, minHeight: 15, color: "var(--t-soft2)" }}>{when}</div>
    </>
  );

  return (
    <div
      className="notif-row"
      style={{
        position: "relative", display: "flex", alignItems: "flex-start", gap: 11,
        padding: "10px 6px 10px 10px", borderRadius: 8,
        background: item.read ? "transparent" : "var(--t-accent-deep)",
      }}
    >
      <span aria-hidden="true" style={{ width: 30, height: 30, borderRadius: "50%", flexShrink: 0, background: tint.bg, color: tint.fg, display: "grid", placeItems: "center", fontSize: 11, fontWeight: 600 }}>
        {initials}
      </span>
      {item.href ? (
        <Link href={item.href} onClick={onNavigate} style={{ textDecoration: "none", color: "inherit", flex: 1, minWidth: 0 }}>
          {text}
        </Link>
      ) : (
        <div style={{ flex: 1, minWidth: 0 }}>{text}</div>
      )}

      {/* Dismissing is per-notification and immediate - nothing is lost that
          wasn't already read, so it doesn't need a confirmation. */}
      <button
        type="button"
        onClick={onDismiss}
        title="Dismiss"
        aria-label="Dismiss notification"
        style={{ width: 26, height: 26, border: 0, borderRadius: 6, background: "transparent", cursor: "pointer", color: "var(--t-soft2)", display: "grid", placeItems: "center", flexShrink: 0 }}
      >
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
      </button>
    </div>
  );
}

const THEMES = [
  { key: "default", label: "Default", dot: "#7F56D9" },
  { key: "client", label: "Client", dot: "#3D7B5C" },
  { key: "dark", label: "Dark", dot: "#13121E" },
] as const;

/** Theme, as on campaigns.aydus.co: kept in a cookie for a year, applied at once. */
function ThemePicker() {
  const [theme, setTheme] = useState<string>("default");
  useEffect(() => { setTheme(document.documentElement.getAttribute("data-theme") || "default"); }, []);
  function pick(key: string) {
    document.documentElement.setAttribute("data-theme", key);
    document.cookie = `theme=${key}; path=/; max-age=31536000; samesite=lax`;
    setTheme(key);
  }
  return (
    <div role="group" aria-label="Theme">
      <div className="theme-head">Theme</div>
      {THEMES.map((t) => (
        <button key={t.key} role="menuitemradio" aria-checked={theme === t.key} type="button" className="pop-item theme-item" onClick={() => pick(t.key)}>
          <span className="theme-dot" style={{ background: t.dot }} />
          {t.label}
          {theme === t.key && <svg className="theme-check" aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>}
        </button>
      ))}
    </div>
  );
}

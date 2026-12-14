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

/**
 * The top bar: the bell and your profile, on every page.
 */
export function PortalTopbar({ items, unread, me }: { items: NotificationItem[]; unread: number; me: { name: string; initials: string; label: string } }) {
  return (
    <div className="portal-topbar">
      <NotificationBell items={items} unread={unread} />
      <ProfileMenu me={me} />
    </div>
  );
}

/** Your picture, top right: who you're signed in as, and Sign out. */
function ProfileMenu({ me }: { me: { name: string; initials: string; label: string } }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [open]);
  return (
    <div ref={wrapRef} style={{ position: "relative" }}>
      <button type="button" className="topbar-avatar" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-label={`${me.name}, ${me.label}`} title={`${me.name} · ${me.label}`}>
        {me.initials}
      </button>
      {open && (
        <div className="topbar-menu" role="menu">
          <div style={{ padding: "8px 10px 10px" }}>
            <div style={{ fontWeight: 600, fontSize: 14.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{me.name}</div>
            <div style={{ fontSize: 12.5, color: "var(--studio-faint)" }}>{me.label}</div>
          </div>
          <ThemePicker />
          <Link role="menuitem" href="/change-password" className="topbar-menu-item" onClick={() => setOpen(false)}>Change password</Link>
          <button role="menuitem" type="button" className="topbar-menu-item" onClick={() => signOut({ callbackUrl: "/login" })}>Sign out</button>
        </div>
      )}
    </div>
  );
}

export function NotificationBell({ items, unread, onHero = false }: { items: NotificationItem[]; unread: number; /** White outline, for the Dashboard's blue header. */ onHero?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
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
        type="button"
        onClick={toggle}
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
        style={onHero ? {
          position: "relative", width: 42, height: 42, border: "2px solid var(--kl-FFFFFF)", borderRadius: "50%",
          background: "transparent", color: "var(--kf-FFFFFF)", cursor: "pointer", display: "grid", placeItems: "center",
        } : {
          position: "relative", width: 34, height: 34, border: 0, borderRadius: 8, cursor: "pointer",
          background: open ? "#EBE9E5" : "transparent", color: "var(--studio-ink)",
          display: "grid", placeItems: "center", transition: "background .15s ease, color .15s ease",
        }}
      >
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {unread > 0 && (
          <span
            style={{
              position: "absolute", top: -4, right: -4, minWidth: 19, height: 19, padding: "0 4px", boxSizing: "border-box",
              borderRadius: 999, background: onHero ? "var(--studio-red)" : "#7C3AED", color: "var(--kf-FFFFFF)", fontSize: 10.5, fontWeight: 700, border: onHero ? 0 : "2px solid var(--studio-ground)",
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
          style={{
            position: "absolute", top: "calc(100% + 10px)", right: 0, width: 370, maxWidth: "calc(100vw - 24px)", boxSizing: "border-box",
            background: "var(--kb-FFFFFF)", borderRadius: 14, padding: 8, fontFamily: "var(--font-studio)", color: "var(--studio-ink)",
            boxShadow: "0 24px 60px -18px rgba(20,22,31,.28), 0 0 0 1px rgba(20,22,31,.05)", animation: "ui-pop-in .18s var(--ease-out)", transformOrigin: "top right", zIndex: 60,
          }}
        >
          <div style={{ padding: "10px 10px 12px 12px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
              <span style={{ fontSize: 16, fontWeight: 600 }}>Notifications</span>
              {items.length > 0 && <span className="studio-count">{items.length}</span>}
            </span>
            {items.length > 0 && (
              <button
                type="button"
                onClick={clearAll}
                style={{ minHeight: 32, padding: "0 13px", border: 0, borderRadius: 999, background: "var(--studio-ground)", cursor: "pointer", color: "var(--studio-ink)", fontFamily: "var(--font-studio)", fontSize: 13, fontWeight: 600 }}
              >
                Clear all
              </button>
            )}
          </div>

          {items.length === 0 ? (
            <div style={{ margin: "0 4px 4px", padding: "28px 18px 30px", borderRadius: 16, background: "var(--studio-ground)", textAlign: "center" }}>
              <span aria-hidden="true" style={{ width: 52, height: 52, margin: "0 auto 12px", borderRadius: "50%", background: "var(--studio-blue-tint)", color: "var(--studio-blue)", display: "grid", placeItems: "center" }}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
              </span>
              <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 4 }}>You&rsquo;re all caught up</div>
              <div style={{ fontSize: 13.5, color: "var(--studio-soft)", lineHeight: 1.5 }}>You&rsquo;ll hear here when work is assigned to you.</div>
            </div>
          ) : (
            <div className="studio-scroll" style={{ maxHeight: 380, overflowY: "auto", display: "flex", flexDirection: "column", gap: 6, padding: "0 4px 4px" }}>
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
      <div style={{ fontSize: 14, color: "var(--studio-ink)", lineHeight: 1.45, fontWeight: item.read ? 500 : 600 }}>{item.message}</div>
      <div style={{ fontSize: 12.5, marginTop: 4, minHeight: 15, color: "var(--studio-soft)" }}>{when}</div>
    </>
  );

  return (
    <div
      className="notif-row"
      style={{
        position: "relative", display: "flex", alignItems: "flex-start", gap: 11,
        padding: "12px 8px 12px 12px", borderRadius: 16,
        background: item.read ? "var(--studio-ground)" : "var(--studio-blue-tint)",
      }}
    >
      <span aria-hidden="true" style={{ width: 34, height: 34, borderRadius: "50%", flexShrink: 0, background: item.read ? tint.bg : "var(--kb-FFFFFF)", color: tint.fg, display: "grid", placeItems: "center", fontSize: 12, fontWeight: 700 }}>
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
        style={{ width: 28, height: 28, border: 0, borderRadius: "50%", background: "var(--kb-FFFFFF-a07)", cursor: "pointer", color: "var(--studio-soft)", display: "grid", placeItems: "center", flexShrink: 0 }}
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
  const [theme, setTheme] = useState<string>("dark");
  useEffect(() => { setTheme(document.documentElement.getAttribute("data-theme") || "dark"); }, []);
  function pick(key: string) {
    document.documentElement.setAttribute("data-theme", key);
    document.cookie = `theme=${key}; path=/; max-age=31536000; samesite=lax`;
    setTheme(key);
  }
  return (
    <div role="group" aria-label="Theme" style={{ borderBottom: "1px solid var(--t-line)", paddingBottom: 6, marginBottom: 6 }}>
      <div className="theme-head">Theme</div>
      {THEMES.map((t) => (
        <button key={t.key} role="menuitemradio" aria-checked={theme === t.key} type="button" className="topbar-menu-item theme-item" onClick={() => pick(t.key)}>
          <span className="theme-dot" style={{ background: t.dot }} />
          {t.label}
          {theme === t.key && <span className="theme-check" aria-hidden="true">✓</span>}
        </button>
      ))}
    </div>
  );
}

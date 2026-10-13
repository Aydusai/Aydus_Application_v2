"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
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
 * The top bar's bell, on every page that doesn't carry its own. The Dashboard
 * puts the bell in its header card, so the bar steps aside there.
 */
export function PortalTopbar({ items, unread }: { items: NotificationItem[]; unread: number }) {
  const pathname = usePathname();
  if (pathname === "/dashboard") return null;
  return (
    <div className="portal-topbar">
      <NotificationBell items={items} unread={unread} />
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
          position: "relative", width: 42, height: 42, border: "2px solid #fff", borderRadius: "50%",
          background: "transparent", color: "#fff", cursor: "pointer", display: "grid", placeItems: "center",
        } : {
          position: "relative", background: "none", border: "none", cursor: "pointer",
          color: "var(--soft)", padding: 6, display: "inline-flex", alignItems: "center", borderRadius: 8,
        }}
      >
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {unread > 0 && (
          <span
            style={{
              position: "absolute", top: onHero ? -4 : 2, right: onHero ? -4 : 2, minWidth: onHero ? 20 : 16, height: onHero ? 20 : 16, padding: "0 4px",
              borderRadius: 999, background: onHero ? "var(--studio-red)" : "var(--err)", color: "#fff", fontSize: onHero ? 11 : 10, fontWeight: 700,
              display: "flex", alignItems: "center", justifyContent: "center", lineHeight: 1,
            }}
          >
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          style={{
            position: "absolute", top: "calc(100% + 8px)", right: 0, width: 320, maxWidth: "calc(100vw - 32px)",
            background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 12,
            boxShadow: "0 18px 44px rgba(23,21,15,.16)", animation: "ui-pop-in .18s var(--ease-out)", transformOrigin: "top center", zIndex: 60, overflow: "hidden",
          }}
        >
          <div style={{ padding: "12px 14px", borderBottom: "1px solid var(--line)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            <span style={{ fontSize: 11, letterSpacing: ".14em", textTransform: "uppercase", fontWeight: 700, color: "var(--soft)" }}>
              Notifications
            </span>
            {items.length > 0 && (
              <button
                type="button"
                onClick={clearAll}
                style={{ background: "none", border: "none", cursor: "pointer", color: "var(--soft)", fontFamily: "var(--font-sans)", fontSize: 12, padding: 0 }}
              >
                Clear all
              </button>
            )}
          </div>

          {items.length === 0 ? (
            <div className="faint" style={{ padding: "26px 16px", fontSize: 13.5, textAlign: "center" }}>
              Nothing yet. You’ll hear when work is assigned to you.
            </div>
          ) : (
            <div style={{ maxHeight: 340, overflowY: "auto" }}>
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

  const text = (
    <>
      <div style={{ fontSize: 13.5, color: "var(--ink)", lineHeight: 1.45 }}>{item.message}</div>
      <div className="faint" style={{ fontSize: 11.5, marginTop: 4, minHeight: 14 }}>{when}</div>
    </>
  );

  return (
    <div
      style={{
        display: "flex", alignItems: "flex-start", gap: 8,
        padding: "11px 10px 11px 14px", borderBottom: "1px solid var(--line)",
        background: item.read ? "transparent" : "var(--panel)",
      }}
    >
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
        style={{ background: "none", border: "none", cursor: "pointer", color: "var(--faint)", fontSize: 13, lineHeight: 1, padding: "2px 4px", flexShrink: 0 }}
      >
        ✕
      </button>
    </div>
  );
}

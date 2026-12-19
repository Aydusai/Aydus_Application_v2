"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import { markNotificationsReadAction, deleteNotificationAction, clearNotificationsAction } from "@/app/actions";
import { removeMyPhotoAction } from "@/app/profile-actions";
import { AvatarPhoto, PersonPhoto } from "./avatar";
import { PhotoDialog } from "./photo-dialog";

/** You, as the menu shows you. `photo` is the link to your own picture, or null for initials. */
export type MeInfo = { id: string; name: string; initials: string; label: string; photo: string | null };

/** Upload / Change / Remove photo, then Sign out: the profile menu's items. */
function ProfileItems({ me, onUpload, onDone }: { me: MeInfo; onUpload: () => void; onDone: () => void }) {
  const router = useRouter();
  const [busy, startRemove] = useTransition();
  return (
    <>
      <button role="menuitem" type="button" className="topbar-menu-item" onClick={onUpload}>{me.photo ? "Change photo" : "Upload photo"}</button>
      {me.photo && (
        <button role="menuitem" type="button" className="topbar-menu-item" disabled={busy}
          onClick={() => startRemove(async () => {
            const res = await removeMyPhotoAction();
            if (!res.ok) alert(res.message || "Couldn't remove your photo.");
            onDone();
            router.refresh();
          })}>
          {busy ? "Removing..." : "Remove photo"}
        </button>
      )}
      <button role="menuitem" type="button" className="topbar-menu-item" onClick={() => signOut({ callbackUrl: "/login" })}>Sign out</button>
    </>
  );
}

export type NotificationItem = {
  id: string;
  /** Who did it, when they could be told from the message and have a photo. */
  actorId?: string;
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
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return "Yesterday";
  if (days < 30) return `${days} day${days === 1 ? "" : "s"} ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/**
 * The top bar: the bell and your profile, on every page.
 */
export function PortalTopbar({ items, unread, me }: { items: NotificationItem[]; unread: number; me: MeInfo }) {
  return (
    <div className="portal-topbar">
      <NotificationBell items={items} unread={unread} />
      <ProfileMenu me={me} />
    </div>
  );
}

/**
 * You, at the foot of the menu (desktop): picture, name and access, opening
 * the photo items and Sign out above it. `compact` is the collapsed rail: the
 * picture alone.
 */
export function SidebarProfile({ me, compact = false }: { me: MeInfo; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);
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
    <div ref={wrapRef} className="sb-profile">
      <button type="button" className={`sb-profile-btn${compact ? " is-compact" : ""}`} onClick={() => setOpen((v) => !v)}
        aria-expanded={open} aria-haspopup="menu" aria-label={`${me.name}, ${me.label}`} title={compact ? `${me.name} · ${me.label}` : undefined}>
        <span className="sb-profile-av fx-av" aria-hidden="true">{me.initials}<AvatarPhoto key={me.photo ?? ""} src={me.photo} /></span>
        {!compact && (
          <>
            <span className="sb-profile-text">
              <span className="sb-profile-name">{me.name}</span>
              <span className="sb-profile-role">{me.label}</span>
            </span>
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m7 15 5 5 5-5M7 9l5-5 5 5" /></svg>
          </>
        )}
      </button>
      {open && (
        <div className="topbar-menu sb-profile-menu" role="menu">
          <ProfileItems me={me} onUpload={() => { setOpen(false); setPhotoOpen(true); }} onDone={() => setOpen(false)} />
        </div>
      )}
      {photoOpen && <PhotoDialog onClose={() => setPhotoOpen(false)} />}
    </div>
  );
}

/** Your picture, top right (phones): who you're signed in as, your photo, and Sign out. */
function ProfileMenu({ me }: { me: MeInfo }) {
  const [open, setOpen] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);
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
        <span className="fx-av" style={{ width: "100%", height: "100%", display: "grid", placeItems: "center", borderRadius: "50%" }}>{me.initials}<AvatarPhoto key={me.photo ?? ""} src={me.photo} /></span>
      </button>
      {open && (
        <div className="topbar-menu" role="menu">
          <div style={{ padding: "8px 10px 10px" }}>
            <div style={{ fontWeight: 600, fontSize: 14.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{me.name}</div>
            <div style={{ fontSize: 12.5, color: "var(--studio-faint)" }}>{me.label}</div>
          </div>
          <ProfileItems me={me} onUpload={() => { setOpen(false); setPhotoOpen(true); }} onDone={() => setOpen(false)} />
        </div>
      )}
      {photoOpen && <PhotoDialog onClose={() => setPhotoOpen(false)} />}
    </div>
  );
}

export function NotificationBell({ items, unread, onHero = false, inMenu = false }: { items: NotificationItem[]; unread: number; /** White outline, for the Dashboard's blue header. */ onHero?: boolean; /** In the side menu: the panel opens to the right of the bell, over the page. */ inMenu?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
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
    if (next && inMenu && btnRef.current) {
      // The menu clips what overflows it, so the panel is placed on the page instead.
      const r = btnRef.current.getBoundingClientRect();
      setAt({ top: r.bottom + 8, left: Math.max(16, Math.min(r.left - 24, window.innerWidth - 396)) });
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
        onClick={toggle}
        aria-expanded={open}
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
        className={onHero ? "rds-bell is-hero" : `rds-bell${open ? " is-open" : ""}`}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9zM10 20a2 2 0 0 0 4 0" />
        </svg>
        {unread > 0 && <span className="rds-bell-dot" aria-hidden="true" />}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className={`rds-notif${inMenu && at ? " is-menu" : " is-top"}`}
          style={inMenu && at ? { top: at.top, left: at.left } : undefined}
        >
          {items.length === 0 ? (
            <>
              <div className="rds-notif-head">Notifications</div>
              <div className="rds-notif-empty">
                <span className="rds-notif-empty-ico" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7" /></svg>
                </span>
                <span className="rds-notif-empty-title">You&rsquo;re all caught up</span>
                <span className="rds-notif-empty-sub">You&rsquo;ll hear here when work is assigned to you.</span>
              </div>
            </>
          ) : (
            <>
              <div className="rds-notif-head">
                <span>Notifications</span>
                <span className="rds-notif-count">{items.length}</span>
                <span style={{ flex: 1 }} />
                <button type="button" className="rds-chip" onClick={clearAll}>Clear all</button>
              </div>
              <div className="rds-notif-list">
                {items.map((n) => (
                  <NotificationRow
                    key={n.id}
                    item={n}
                    onNavigate={() => setOpen(false)}
                    onDismiss={() => dismiss(n.id)}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// The avatar tints the designs use for people.
const ROW_TINTS = [
  { bg: "#E0F2FE", fg: "#075985" },
  { bg: "#FCE7F3", fg: "#9D174D" },
  { bg: "#FEF3C7", fg: "#92400E" },
  { bg: "#DCFCE7", fg: "#166534" },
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
      <div className="rds-notif-msg">{item.message}</div>
      <div className="rds-notif-when">{when}</div>
    </>
  );

  return (
    <div className={`rds-notif-row${item.read ? "" : " is-unread"}`}>
      {!item.read && <span className="rds-notif-dot" aria-hidden="true" />}
      <span className="rds-notif-av" aria-hidden="true" style={{ background: tint.bg, color: tint.fg, position: "relative", overflow: "hidden" }}>{initials}<PersonPhoto userId={item.actorId} /></span>
      {item.href ? (
        <Link href={item.href} onClick={onNavigate} className="rds-notif-text">{text}</Link>
      ) : (
        <div className="rds-notif-text">{text}</div>
      )}

      {/* Dismissing is per-notification and immediate - nothing is lost that
          wasn't already read, so it doesn't need a confirmation. */}
      <button type="button" onClick={onDismiss} title="Dismiss" aria-label="Dismiss notification" className="rds-notif-x">
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
    </div>
  );
}

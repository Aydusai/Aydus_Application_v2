"use client";

import { createContext, useContext, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * A person as a small round badge of their initials, in a soft colour that
 * stays the same for them everywhere. Hover (or focus) shows their full name.
 */
const PALETTE: { bg: string; fg: string }[] = [
  { bg: "#fde6dc", fg: "#8a3b14" }, // peach
  { bg: "#dff0e6", fg: "#2f6b3a" }, // mint
  { bg: "#e3e7fd", fg: "#2c3aa8" }, // periwinkle
  { bg: "#f3e3f7", fg: "#7a2f8a" }, // lilac
  { bg: "#fdf1d3", fg: "#8a6414" }, // butter
  { bg: "#dcf0f0", fg: "#1f6b6b" }, // sea
  { bg: "#fbe2e6", fg: "#9a2b45" }, // rose
];

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0][0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1][0] ?? "" : parts[0][1] ?? "";
  return (first + last).toUpperCase();
}

function colourFor(name: string) {
  let h = 0;
  for (const ch of name.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

/**
 * Everyone's profile photo link, by user id (only people who have one). Set
 * once by the portal layout, so any avatar given a userId shows the photo
 * without each page loading photos itself.
 */
const PhotoContext = createContext<Record<string, string>>({});

export function AvatarPhotosProvider({ photos, children }: { photos: Record<string, string>; children: React.ReactNode }) {
  return <PhotoContext.Provider value={photos}>{children}</PhotoContext.Provider>;
}

/** The photo link for one person, or null for initials. */
export function usePersonPhoto(userId: string | null | undefined): string | null {
  const photos = useContext(PhotoContext);
  return userId ? photos[userId] ?? null : null;
}

/**
 * The photo itself, over the initials: it fades in once loaded, and if it
 * can't load (storage down, file gone) the initials underneath simply stay.
 */
/** Give it key={src} so a new photo starts fresh. */
export function AvatarPhoto({ src, radius = "50%" }: { src: string | null; radius?: string }) {
  const [state, setState] = useState<"loading" | "ok" | "failed">("loading");
  if (!src || state === "failed") return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" aria-hidden="true" draggable={false} decoding="async" loading="lazy"
      ref={(el) => { if (el?.complete && el.naturalWidth > 0 && state === "loading") setState("ok"); }}
      onLoad={() => setState("ok")} onError={() => setState("failed")}
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", borderRadius: radius, opacity: state === "ok" ? 1 : 0, transition: "opacity .15s ease" }} />
  );
}

/**
 * For a hand-made initials badge: the person's photo laid over it, in the
 * badge's own shape. The badge needs position:relative and overflow:hidden.
 */
export function PersonPhoto({ userId }: { userId: string | null | undefined }) {
  const src = usePersonPhoto(userId);
  return <AvatarPhoto key={src ?? ""} src={src} radius="inherit" />;
}

/**
 * `decorative`: for an avatar inside something already clickable (a picker
 * row, a chip): no tooltip, not focusable, and clicks pass through.
 */
export function PersonAvatar({ name, size = 26, userId, src, decorative = false }: { name: string; size?: number; userId?: string | null; src?: string | null; decorative?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [tip, setTip] = useState<{ top: number; left: number } | null>(null);
  const c = colourFor(name);
  const fromContext = usePersonPhoto(userId);
  const photo = src ?? fromContext;
  const show = () => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setTip({ top: r.top - 6, left: r.left + r.width / 2 });
  };
  if (decorative) {
    return (
      <span aria-hidden="true" style={{
        position: "relative", overflow: "hidden",
        width: size, height: size, borderRadius: "50%", flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center",
        background: c.bg, color: c.fg, fontFamily: "var(--font-sans)", fontSize: Math.round(size * 0.4), fontWeight: 700, letterSpacing: ".02em",
      }}>
        {initials(name)}
        <AvatarPhoto key={photo ?? ""} src={photo} />
      </span>
    );
  }
  return (
    <span
      ref={ref}
      tabIndex={0}
      aria-label={name}
      onMouseEnter={show}
      onMouseLeave={() => setTip(null)}
      onFocus={show}
      onBlur={() => setTip(null)}
      onClick={(e) => e.stopPropagation()}
      style={{
        position: "relative", overflow: "hidden",
        width: size, height: size, borderRadius: "50%", flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center",
        background: c.bg, color: c.fg, fontFamily: "var(--font-sans)", fontSize: Math.round(size * 0.4), fontWeight: 700, letterSpacing: ".02em", cursor: "default",
      }}
    >
      {initials(name)}
      <AvatarPhoto key={photo ?? ""} src={photo} />
      {tip && createPortal(
        <span role="tooltip" style={{
          position: "fixed", top: tip.top, left: tip.left, transform: "translate(-50%, -100%)", zIndex: 9999, pointerEvents: "none",
          background: "var(--ink)", color: "var(--paper)", fontFamily: "var(--font-sans)", fontSize: 12, fontWeight: 600,
          padding: "5px 9px", borderRadius: 7, whiteSpace: "nowrap", boxShadow: "0 8px 20px rgba(23,21,15,.18)",
          animation: "ui-fade-in .12s ease",
        }}>
          {name}
        </span>,
        document.body
      )}
    </span>
  );
}

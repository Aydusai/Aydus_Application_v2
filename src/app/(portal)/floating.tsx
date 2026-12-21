"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

/**
 * A dropdown or popover that floats above everything.
 *
 * Cards (.pg-card) clip their content (overflow: hidden), so a menu drawn
 * inside one gets cut off at the card edge. This draws the panel on <body>
 * with position: fixed, right under its anchor (or above it when there isn't
 * room below), and closes it on a click outside, Esc, scrolling the page or
 * resizing the window.
 *
 * `sheet`: on a phone (640px or narrower) show it as a bottom sheet over a
 * light dim instead.
 */
export function Floating({
  anchor,
  open,
  onClose,
  children,
  className = "",
  align = "left",
  matchWidth = false,
  width,
  minWidth,
  gap = 6,
  sheet = false,
  role,
  ariaLabel,
  sheetTitle,
}: {
  anchor: RefObject<HTMLElement | null>;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  /** Which edge of the anchor the panel lines up with. */
  align?: "left" | "right";
  /** As wide as the anchor (at least). */
  matchWidth?: boolean;
  /** A fixed width in px (capped at the window width less 16px). */
  width?: number;
  /** With matchWidth: never narrower than this many px (still capped at the window). */
  minWidth?: number;
  gap?: number;
  sheet?: boolean;
  role?: string;
  ariaLabel?: string;
  /** Heading shown at the top of the phone sheet, with a close button. */
  sheetTitle?: string;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties | null>(null);
  const [asSheet, setAsSheet] = useState(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // Set by React's onMouseDown on the panel. React events bubble through
  // portals, so a nested floating panel (opened from inside this one) also
  // counts as inside, though it sits elsewhere on <body>.
  const insideRef = useRef(false);

  useLayoutEffect(() => {
    if (!open) { setStyle(null); return; }
    const phone = sheet && window.matchMedia("(max-width: 640px)").matches;
    setAsSheet(phone);
    if (phone) { setStyle({}); return; }
    const place = () => {
      const a = anchor.current;
      if (!a) return;
      const r = a.getBoundingClientRect();
      const vw = window.innerWidth, vh = window.innerHeight;
      const w = Math.min(width ?? (matchWidth ? Math.max(r.width, minWidth ?? 0) : panelRef.current?.offsetWidth ?? 240), vw - 16);
      const natural = panelRef.current?.scrollHeight ?? 300;
      const below = vh - r.bottom - gap - 8;
      const above = r.top - gap - 8;
      const down = natural <= below || below >= above;
      let left = align === "right" ? r.right - w : r.left;
      left = Math.max(8, Math.min(left, vw - w - 8));
      const s: CSSProperties = { left, maxHeight: Math.max(120, down ? below : above) };
      if (down) s.top = r.bottom + gap; else s.bottom = vh - r.top + gap;
      if (width || matchWidth) s.width = w;
      if (matchWidth && !width) s.minWidth = w;
      setStyle(s);
    };
    place();
    const raf = requestAnimationFrame(place); // again once the panel exists and can be measured
    return () => cancelAnimationFrame(raf);
  }, [open, anchor, align, matchWidth, width, minWidth, gap, sheet]);

  useEffect(() => {
    if (!open) return;
    const startW = window.innerWidth;
    const down = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node;
      if (insideRef.current) { insideRef.current = false; return; }
      if (panelRef.current?.contains(t) || anchor.current?.contains(t)) return;
      closeRef.current();
    };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") closeRef.current(); };
    const scroll = (e: Event) => {
      if (asSheet) return;
      const t = e.target as Node | null;
      if (t && t instanceof Node && panelRef.current?.contains(t)) return;
      closeRef.current();
    };
    // A phone keyboard opening changes only the height; that shouldn't close it.
    const resize = () => { if (window.innerWidth !== startW) closeRef.current(); };
    document.addEventListener("mousedown", down);
    document.addEventListener("touchstart", down);
    document.addEventListener("keydown", esc);
    window.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("touchstart", down);
      document.removeEventListener("keydown", esc);
      window.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", resize);
    };
  }, [open, anchor, asSheet]);

  if (!open || typeof document === "undefined") return null;
  const mark = () => { insideRef.current = true; };

  if (asSheet) {
    return createPortal(
      <div className="flt-dim" onMouseDown={mark} onTouchStart={mark} onClick={() => closeRef.current()}>
        <div ref={panelRef} className={`flt-sheet ${className}`} role={role ?? "dialog"} aria-label={ariaLabel} onClick={(e) => e.stopPropagation()}>
          {sheetTitle && (
            <div className="flt-sheet-head">
              <span className="flt-sheet-title">{sheetTitle}</span>
              <button type="button" className="flt-x" aria-label="Close" onClick={() => closeRef.current()}>{X_ICON}</button>
            </div>
          )}
          {children}
        </div>
      </div>,
      document.body,
    );
  }

  return createPortal(
    <div
      ref={panelRef}
      className={`flt-pop ${className}`}
      role={role}
      aria-label={ariaLabel}
      onMouseDown={mark}
      onTouchStart={mark}
      style={{ ...(style ?? {}), visibility: style ? "visible" : "hidden" }}
    >
      {children}
    </div>,
    document.body,
  );
}

export const X_ICON = (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
);

/**
 * A centred popup over a light dim: a title, a close X, and whatever goes in
 * it. Esc or a click outside closes it. Near full screen on a phone.
 */
export function CenteredPopup({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") closeRef.current(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, []);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="flt-dim is-center" onClick={() => closeRef.current()}>
      <div className={`flt-dialog${wide ? " is-wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="flt-dialog-head">
          <h3 className="flt-dialog-title">{title}</h3>
          <button type="button" className="flt-x" aria-label="Close" onClick={() => closeRef.current()}>{X_ICON}</button>
        </div>
        <div className="flt-dialog-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

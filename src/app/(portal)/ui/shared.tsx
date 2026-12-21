"use client";

import { useRef } from "react";

/** The 16px grey chevron every picker button ends with (14px from the right edge, via .ui-chev). */
export function ChevronDown({ className = "ui-chev" }: { className?: string }) {
  return (
    <svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

export function ChevronSide({ dir }: { dir: "left" | "right" }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={dir === "left" ? "m15 6-6 6 6 6" : "m9 6 6 6-6 6"} />
    </svg>
  );
}

/** The violet tick on a selected row. */
export function Tick() {
  return (
    <svg className="ui-tick" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12.5 10 17 19 7.5" />
    </svg>
  );
}

/** Keep `el` visible inside its scrolling list without ever scrolling the page. */
export function scrollIntoList(list: HTMLElement | null, el: HTMLElement | null, center = false) {
  if (!list || !el) return;
  const top = el.offsetTop - list.offsetTop;
  if (center) { list.scrollTop = top - (list.clientHeight - el.offsetHeight) / 2; return; }
  if (top < list.scrollTop) list.scrollTop = top;
  else if (top + el.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = top + el.offsetHeight - list.clientHeight;
}

/**
 * Type-to-jump: letters typed within half a second build one search, and
 * `find` gets the whole string so far ("ma" finds "March" after "May").
 */
export function useTypeahead() {
  const buf = useRef("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  return (key: string): string | null => {
    // A space only counts in the middle of a search ("new y"); on its own it opens/picks.
    if (key.length !== 1 || (key === " " && buf.current === "")) return null;
    buf.current += key.toLowerCase();
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { buf.current = ""; }, 500);
    return buf.current;
  };
}

/**
 * Index of the first enabled item whose label starts with `q`, looking after
 * `from` first (so repeating one letter cycles through matches).
 */
export function matchLabel(labels: { label: string; disabled?: boolean }[], q: string, from: number): number {
  const n = labels.length;
  const same = q.length > 1 && q.split("").every((c) => c === q[0]);
  const needle = same ? q[0] : q;
  const start = same || q.length === 1 ? from + 1 : from;
  for (let i = 0; i < n; i++) {
    const j = (((start + i) % n) + n) % n;
    const o = labels[j];
    if (!o.disabled && o.label.toLowerCase().startsWith(needle)) return j;
  }
  return -1;
}

/** Step from `i` by `d` to the next enabled item (stays put if none). */
export function stepEnabled(items: { disabled?: boolean }[], i: number, d: 1 | -1): number {
  for (let j = i + d; j >= 0 && j < items.length; j += d) if (!items[j].disabled) return j;
  return i;
}

export function firstEnabled(items: { disabled?: boolean }[], fromEnd = false): number {
  return fromEnd ? stepEnabled(items, items.length, -1) : stepEnabled(items, -1, 1);
}

/**
 * Focus something inside a Floating panel. The panel is drawn hidden for its
 * first frame (while it measures itself), and hidden things can't take focus,
 * so this retries briefly. Returns a cancel function for effect cleanup.
 */
export function focusSoon(get: () => HTMLElement | null | undefined, tries = 8): () => void {
  let n = 0;
  let t: ReturnType<typeof setTimeout>;
  const go = () => {
    const el = get();
    if (el) {
      el.focus({ preventScroll: true });
      if (document.activeElement === el) return;
    }
    if (++n < tries) t = setTimeout(go, 25);
  };
  t = setTimeout(go, 0);
  return () => clearTimeout(t);
}

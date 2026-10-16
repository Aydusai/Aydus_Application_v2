"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";

/**
 * Page tabs (each tab is its own page) with a dark pill that slides to the
 * one you click straight away, so switching feels like one smooth move rather
 * than a jump when the next page arrives.
 */
/** Where each tab bar's pill last sat, so a page arriving (even instantly, from cache) glides from there. */
const lastPill: Record<string, { left: number; width: number }> = {};

export function SlidingTabs({ label, items }: { label: string; items: { href: string; label: string; active: boolean }[] }) {
  const current = items.findIndex((i) => i.active);
  const [picked, setPicked] = useState<number | null>(null);
  const on = picked ?? current;
  const nav = useRef<HTMLElement>(null);
  const tabs = useRef<(HTMLAnchorElement | null)[]>([]);
  const [pill, setPill] = useState<{ left: number; width: number; animate: boolean } | null>(null);

  // A new page has arrived: the clicked tab is the real one now.
  useLayoutEffect(() => { setPicked(null); }, [current]);
  useLayoutEffect(() => {
    const el = tabs.current[on];
    if (!el) { setPill(null); return; }
    const to = { left: el.offsetLeft, width: el.offsetWidth };
    const from = lastPill[label];
    lastPill[label] = to;
    let raf = 0;
    setPill((prev) => {
      if (prev) return { ...to, animate: true };
      // Freshly mounted (a new page): start where the pill was, then glide.
      if (from && (from.left !== to.left || from.width !== to.width)) {
        raf = requestAnimationFrame(() => { raf = requestAnimationFrame(() => setPill({ ...to, animate: true })); });
        return { ...from, animate: false };
      }
      return { ...to, animate: false };
    });
    return () => cancelAnimationFrame(raf);
  }, [on, label]);

  return (
    <nav ref={nav} className="studio-tabs is-sliding" aria-label={label}>
      {pill && (
        <span aria-hidden="true" className="studio-tabs-pill"
          style={{ transform: `translateX(${pill.left}px)`, width: pill.width, transition: pill.animate ? undefined : "none" }} />
      )}
      {items.map((i, n) => (
        <Link key={i.href} href={i.href} ref={(el) => { tabs.current[n] = el; }}
          aria-current={i.active ? "page" : undefined}
          className={`studio-tab${n === on ? " is-on" : ""}`}
          onClick={() => setPicked(n)}>
          {i.label}
        </Link>
      ))}
    </nav>
  );
}

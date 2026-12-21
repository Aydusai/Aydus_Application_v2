"use client";

import { useEffect } from "react";

const SECTIONS = ["details", "kyc", "permissions", "tools"];

/** Opening a person at #details, #kyc, #permissions or #tools (the Employees
 *  row menu) scrolls to that section and lights it up for a moment. */
export function SectionFlash() {
  useEffect(() => {
    let timer = 0;
    const go = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!SECTIONS.includes(id)) return;
      const el = document.getElementById(id);
      if (!el) return;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
      el.classList.remove("is-flash");
      void el.offsetWidth; // restart the animation
      el.classList.add("is-flash");
      window.clearTimeout(timer);
      timer = window.setTimeout(() => el.classList.remove("is-flash"), 1800);
    };
    // After the first paint, so the cards above have their height.
    const raf = requestAnimationFrame(go);
    window.addEventListener("hashchange", go);
    return () => { cancelAnimationFrame(raf); window.clearTimeout(timer); window.removeEventListener("hashchange", go); };
  }, []);
  return null;
}

"use client";

import { useEffect } from "react";

/**
 * One app-wide rule for every <input type="number">: browsers happily take
 * "e", "+", stray "-" or "." there (1e5, --2, 3..5) and change the value when
 * you scroll over the box. This blocks those keys and pastes, so a number box
 * only ever holds a number of the kind it asks for:
 *   - no minus unless the box allows negatives (min < 0 or no min)
 *   - no decimal point when step is a whole number (default step is 1)
 * Typing into an email box can't add spaces either.
 */
export function InputGuard() {
  useEffect(() => {
    const isNum = (t: EventTarget | null): t is HTMLInputElement =>
      t instanceof HTMLInputElement && t.type === "number";
    const allowsNegative = (el: HTMLInputElement) => el.min === "" || Number(el.min) < 0;
    const allowsDecimal = (el: HTMLInputElement) => el.step === "any" || (el.step !== "" && !Number.isInteger(Number(el.step)));

    function onKey(e: KeyboardEvent) {
      const el = e.target;
      if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
      if (el instanceof HTMLInputElement && el.type === "email" && e.key === " ") { e.preventDefault(); return; }
      if (!isNum(el)) return;
      if (/[0-9]/.test(e.key)) return;
      if (e.key === "-" && allowsNegative(el)) return;
      if (e.key === "." && allowsDecimal(el)) return;
      e.preventDefault();
    }
    function onPaste(e: ClipboardEvent) {
      const el = e.target;
      if (!isNum(el)) return;
      const text = (e.clipboardData?.getData("text") ?? "").trim();
      const re = allowsDecimal(el) ? /^-?\d*\.?\d+$/ : /^-?\d+$/;
      if (!re.test(text) || (text.startsWith("-") && !allowsNegative(el))) e.preventDefault();
    }
    // Scrolling the page over a focused number box shouldn't change it.
    function onWheel(e: WheelEvent) {
      if (isNum(e.target) && document.activeElement === e.target) (e.target as HTMLInputElement).blur();
    }
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("paste", onPaste, true);
    document.addEventListener("wheel", onWheel, { capture: true, passive: true });
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("paste", onPaste, true);
      document.removeEventListener("wheel", onWheel, true);
    };
  }, []);
  return null;
}

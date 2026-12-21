"use client";

import { useEffect } from "react";

const NAV_KEYS = new Set(["Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter", " ", "Escape", "Home", "End", "PageUp", "PageDown"]);

/**
 * Focus rings for keyboard users only (change 8). Browsers differ on whether
 * a mouse click "counts" for :focus-visible (Safari, and Chrome after a
 * scripted focus, can leave a ring on a clicked header or tab). This marks
 * <html data-ui-input="pointer|keyboard"> by the last kind of input, and
 * rd-ui.css hides rings while it says pointer. Text fields keep their own
 * focus style either way.
 */
export function FocusModality() {
  useEffect(() => {
    const root = document.documentElement;
    const set = (v: "pointer" | "keyboard") => { if (root.dataset.uiInput !== v) root.dataset.uiInput = v; };
    const onPointer = () => set("pointer");
    const onKey = (e: KeyboardEvent) => { if (!e.metaKey && !e.ctrlKey && !e.altKey && NAV_KEYS.has(e.key)) set("keyboard"); };
    window.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("mousedown", onPointer, true);
    window.addEventListener("touchstart", onPointer, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("mousedown", onPointer, true);
      window.removeEventListener("touchstart", onPointer, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, []);
  return null;
}

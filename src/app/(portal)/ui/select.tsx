"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Floating } from "../floating";
import { ChevronDown, Tick, firstEnabled, matchLabel, scrollIntoList, stepEnabled, useTypeahead } from "./shared";

export type SelectOption = {
  value: string;
  label: string;
  /** Shown before the label, in the button and the menu (16px). */
  icon?: ReactNode;
  /** A short grey line under the label, in the menu only. */
  hint?: string;
  disabled?: boolean;
};

export type SelectProps = {
  options: SelectOption[];
  /** Controlled value. Leave out (and use defaultValue) for an uncontrolled field in a plain form. */
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  /** Grey text when nothing is picked. */
  placeholder?: string;
  /** Renders a hidden <input name> so it posts with a <form> / server action. */
  name?: string;
  disabled?: boolean;
  /** md = 36px (form fields, default), sm = 32px (toolbars, card headers). */
  size?: "sm" | "md";
  className?: string;
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  /** Which edge the menu lines up with when it is wider than the button. */
  align?: "left" | "right";
  /** Smallest menu width in px (default 180). The menu is never narrower than the button. */
  menuMinWidth?: number;
};

/**
 * Our dropdown, a drop-in for a native <select>: white rounded menu with a
 * soft shadow, violet tick on the picked row, light grey hover. Keyboard:
 * Enter / Space / arrows open it, arrows move, Enter picks, Esc closes, and
 * typing jumps to a matching option (open or closed, like a native select).
 */
export function Select({
  options, value, defaultValue, onChange, placeholder = "Select", name, disabled = false, size = "md",
  className = "", id, align = "left", menuMinWidth = 180, ...aria
}: SelectProps) {
  const [inner, setInner] = useState(defaultValue ?? "");
  const current = value !== undefined ? value : inner;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const btnRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const typeahead = useTypeahead();
  const uid = useId();
  const listId = `${uid}-list`;
  const selIndex = options.findIndex((o) => o.value === current);
  const selected = selIndex >= 0 ? options[selIndex] : null;

  const pick = (i: number) => {
    const o = options[i];
    if (!o || o.disabled) return;
    if (value === undefined) setInner(o.value);
    if (o.value !== current) onChange?.(o.value);
  };
  const openMenu = (at?: number) => {
    if (disabled) return;
    setActive(at ?? (selIndex >= 0 && !options[selIndex].disabled ? selIndex : firstEnabled(options)));
    setOpen(true);
  };
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) btnRef.current?.focus({ preventScroll: true });
  };

  // Keep the highlighted row in view (inside the menu only, never the page).
  useEffect(() => {
    if (!open || active < 0) return;
    const raf = requestAnimationFrame(() => {
      scrollIntoList(listRef.current, listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`) ?? null);
    });
    return () => cancelAnimationFrame(raf);
  }, [open, active]);

  const onKey = (e: React.KeyboardEvent) => {
    if (disabled) return;
    const k = e.key;
    if (!open) {
      if (k === "ArrowDown" || k === "ArrowUp" || k === "Enter" || k === " ") { e.preventDefault(); openMenu(); return; }
      if (k === "Home" || k === "End") { e.preventDefault(); openMenu(firstEnabled(options, k === "End")); return; }
      const q = !e.metaKey && !e.ctrlKey && !e.altKey ? typeahead(k) : null;
      if (q) { const j = matchLabel(options, q, selIndex); if (j >= 0) pick(j); }
      return;
    }
    if (k === "ArrowDown") { e.preventDefault(); setActive((i) => stepEnabled(options, i, 1)); }
    else if (k === "ArrowUp") { e.preventDefault(); setActive((i) => stepEnabled(options, i, -1)); }
    else if (k === "Home" || k === "End") { e.preventDefault(); setActive(firstEnabled(options, k === "End")); }
    else if (k === "Enter" || k === " ") {
      e.preventDefault();
      if (k === " ") { const q = typeahead(k); if (q) { const j = matchLabel(options, q, active); if (j >= 0) setActive(j); return; } }
      pick(active); close();
    }
    else if (k === "Tab") close(false);
    else if (k === "Escape") { e.preventDefault(); close(); }
    else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
      const q = typeahead(k);
      if (q) { const j = matchLabel(options, q, active); if (j >= 0) setActive(j); }
    }
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        id={id}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? `${uid}-o${active}` : undefined}
        aria-label={aria["aria-label"]}
        aria-labelledby={aria["aria-labelledby"]}
        disabled={disabled}
        className={`ui-field ui-sel is-${size}${open ? " is-open" : ""}${selected ? "" : " is-empty"} ${className}`}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={onKey}
      >
        {selected?.icon && <span className="ui-ico">{selected.icon}</span>}
        <span className="ui-field-text">{selected ? selected.label : placeholder}</span>
        <ChevronDown />
      </button>
      {name !== undefined && <input type="hidden" name={name} value={current} />}
      <Floating anchor={btnRef} open={open} onClose={() => close(document.activeElement === document.body)} matchWidth minWidth={menuMinWidth} align={align} className="ui-pop">
        <div ref={listRef} id={listId} role="listbox" aria-label={aria["aria-label"]} className="ui-list">
          {options.map((o, i) => (
            <div
              key={o.value}
              id={`${uid}-o${i}`}
              data-i={i}
              role="option"
              aria-selected={o.value === current}
              aria-disabled={o.disabled || undefined}
              className={`ui-opt${i === active ? " is-active" : ""}${o.value === current ? " is-on" : ""}${o.disabled ? " is-off" : ""}`}
              onMouseMove={() => { if (!o.disabled && active !== i) setActive(i); }}
              onMouseDown={(e) => e.preventDefault() /* keep focus on the button */}
              onClick={() => { if (o.disabled) return; pick(i); close(); }}
            >
              {o.icon && <span className="ui-ico">{o.icon}</span>}
              <span className="ui-opt-main">
                <span className="ui-opt-label">{o.label}</span>
                {o.hint && <span className="ui-opt-hint">{o.hint}</span>}
              </span>
              {o.value === current && <Tick />}
            </div>
          ))}
          {options.length === 0 && <div className="ui-empty">Nothing to pick</div>}
        </div>
      </Floating>
    </>
  );
}

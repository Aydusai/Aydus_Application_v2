"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Floating, X_ICON } from "../floating";
import { PersonAvatar } from "../avatar";
import { ChevronDown, Tick, focusSoon, scrollIntoList } from "./shared";

export type PickerPerson = {
  id: string;
  name: string;
  /** Photo link. Leave out to use the photo the portal already knows for this id. */
  photo?: string | null;
  /** Small grey text after the name in the list (e.g. an email or team). */
  hint?: string;
  disabled?: boolean;
};

type Common = {
  people: PickerPerson[];
  /** Grey text in the field when nobody is picked. */
  placeholder?: string;
  searchPlaceholder?: string;
  /** Hidden input(s) for forms: one <input name> per picked id. */
  name?: string;
  disabled?: boolean;
  /** md = 36px (default), sm = 32px. Multi grows with its chips. */
  size?: "sm" | "md";
  className?: string;
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  /** Text when the search matches nobody. */
  emptyText?: string;
  /** Smallest menu width in px (default 260). */
  menuMinWidth?: number;
};

export type PersonPickerProps =
  | (Common & {
      multiple?: false;
      /** Picked id; "" (or the topOption value) for none / the top option. */
      value: string;
      onChange: (id: string) => void;
      /** An extra first row, e.g. { value: "", label: "All employees" }. */
      topOption?: { value: string; label: string; icon?: ReactNode };
    })
  | (Common & {
      multiple: true;
      value: string[];
      onChange: (ids: string[]) => void;
      topOption?: undefined;
    });

const SEARCH_ICON = (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
);
const PEOPLE_ICON = (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" /><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.4c1.9.8 3 2.8 3 5.6" /></svg>
);

type Row = { kind: "top"; value: string; label: string; icon?: ReactNode } | { kind: "person"; p: PickerPerson };

/**
 * Pick one person, or several (`multiple`). Opens a popover with a search box
 * and people rows (photo + name). Single: violet tick, picking closes. Multi:
 * violet checkboxes, the list stays open, and picked people sit in the field
 * as chips with an x. Arrows + Enter work from the search box; Esc or a
 * click outside closes; Backspace in an empty search drops the last chip.
 */
export function PersonPicker(props: PersonPickerProps) {
  const {
    people, placeholder = props.multiple ? "Add people" : "Select a person", searchPlaceholder = "Search people",
    name, disabled = false, size = "md", className = "", id, emptyText = "No one found", menuMinWidth = 260,
  } = props;
  const multi = props.multiple === true;
  const picked = useMemo(() => (props.multiple ? props.value : props.value ? [props.value] : []), [props.multiple, props.value]);
  const top = props.multiple ? undefined : props.topOption;

  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const fieldRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const uid = useId();
  const listId = `${uid}-list`;

  const byId = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
  const rows: Row[] = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list: Row[] = [];
    if (top && (!needle || top.label.toLowerCase().includes(needle))) list.push({ kind: "top", ...top });
    for (const p of people) if (!needle || p.name.toLowerCase().includes(needle) || p.hint?.toLowerCase().includes(needle)) list.push({ kind: "person", p });
    return list;
  }, [people, q, top]);

  const isOn = (r: Row) => (r.kind === "top" ? !props.multiple && props.value === r.value : picked.includes(r.p.id));
  const rowOff = (r: Row) => r.kind === "person" && !!r.p.disabled;

  const openIt = () => {
    if (disabled) return;
    setQ("");
    const i = top || picked.length === 0 ? 0 : Math.max(0, people.findIndex((p) => p.id === picked[0]));
    setActive(i);
    setOpen(true);
  };
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) (btnRef.current ?? fieldRef.current)?.focus({ preventScroll: true });
  };

  const choose = (r: Row | undefined) => {
    if (!r || rowOff(r)) return;
    if (props.multiple) {
      if (r.kind !== "person") return;
      const id = r.p.id;
      props.onChange(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
      searchRef.current?.focus();
    } else {
      const v = r.kind === "top" ? r.value : r.p.id;
      if (v !== props.value) props.onChange(v);
      close();
    }
  };
  const remove = (pid: string) => { if (props.multiple) props.onChange(picked.filter((x) => x !== pid)); };

  useEffect(() => { setActive((i) => Math.min(i, Math.max(0, rows.length - 1))); }, [rows.length]);
  useEffect(() => { if (open) return focusSoon(() => searchRef.current); }, [open]);
  useEffect(() => {
    if (!open) return;
    const raf = requestAnimationFrame(() => {
      scrollIntoList(listRef.current, listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`) ?? null);
    });
    return () => cancelAnimationFrame(raf);
  }, [open, active]);

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(rows.length - 1, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    else if (e.key === "Home" && !q) { e.preventDefault(); setActive(0); }
    else if (e.key === "End" && !q) { e.preventDefault(); setActive(rows.length - 1); }
    else if (e.key === "Enter") { e.preventDefault(); choose(rows[active]); }
    else if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "Tab") close(false);
    else if (e.key === "Backspace" && !q && multi && picked.length) remove(picked[picked.length - 1]);
  };
  const onFieldKey = (e: React.KeyboardEvent) => {
    if (open || disabled) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
      if (e.target !== e.currentTarget && (e.target as HTMLElement).closest(".ui-chip-x")) return;
      e.preventDefault(); openIt();
    }
  };

  const shown = !props.multiple ? (props.value ? byId.get(props.value) : undefined) : undefined;
  const topShown = !props.multiple && top && props.value === top.value;

  return (
    <>
      {multi ? (
        <div
          ref={fieldRef}
          id={id}
          role="combobox"
          tabIndex={disabled ? -1 : 0}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-label={props["aria-label"]}
          aria-labelledby={props["aria-labelledby"]}
          aria-disabled={disabled || undefined}
          className={`ui-field ui-pp-field is-multi is-${size}${open ? " is-open" : ""}${picked.length ? "" : " is-empty"}${disabled ? " is-disabled" : ""} ${className}`}
          onClick={(e) => { if ((e.target as HTMLElement).closest(".ui-chip-x")) return; if (open) close(); else openIt(); }}
          onKeyDown={onFieldKey}
        >
          {picked.length === 0 && <span className="ui-field-text">{placeholder}</span>}
          {picked.map((pid) => {
            const p = byId.get(pid);
            const nm = p?.name ?? "Unknown";
            return (
              <span key={pid} className="ui-chip">
                <PersonAvatar name={nm} userId={pid} src={p?.photo ?? undefined} size={20} decorative />
                <span className="ui-chip-name">{nm}</span>
                {!disabled && (
                  <button type="button" className="ui-chip-x" aria-label={`Remove ${nm}`} onClick={(e) => { e.stopPropagation(); remove(pid); }}>{X_ICON}</button>
                )}
              </span>
            );
          })}
          <ChevronDown />
        </div>
      ) : (
          <button
            ref={btnRef}
            type="button"
            id={id}
            role="combobox"
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-controls={open ? listId : undefined}
            aria-label={props["aria-label"]}
            aria-labelledby={props["aria-labelledby"]}
            disabled={disabled}
            className={`ui-field ui-sel ui-pp-field is-${size}${open ? " is-open" : ""}${shown || topShown ? "" : " is-empty"} ${className}`}
            onClick={() => (open ? close() : openIt())}
            onKeyDown={onFieldKey}
          >
            {shown ? (
              <>
                <PersonAvatar name={shown.name} userId={shown.id} src={shown.photo ?? undefined} size={20} decorative />
                <span className="ui-field-text">{shown.name}</span>
              </>
            ) : topShown ? (
              <>
                <span className="ui-ico">{top.icon ?? PEOPLE_ICON}</span>
                <span className="ui-field-text">{top.label}</span>
              </>
            ) : (
              <span className="ui-field-text">{placeholder}</span>
            )}
            <ChevronDown />
          </button>
      )}
      {name !== undefined && (multi ? picked.map((pid) => <input key={pid} type="hidden" name={name} value={pid} />) : <input type="hidden" name={name} value={props.value as string} />)}
      <Floating anchor={multi ? fieldRef : btnRef} open={open} onClose={() => close(false)} matchWidth minWidth={menuMinWidth} className="ui-pop ui-pp-pop">
        <div className="ui-pp-search">
          {SEARCH_ICON}
          <input
            ref={searchRef}
            type="text"
            value={q}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            aria-controls={listId}
            aria-activedescendant={rows[active] ? `${uid}-o${active}` : undefined}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => { setQ(e.target.value); setActive(0); }}
            onKeyDown={onSearchKey}
          />
        </div>
        <div ref={listRef} id={listId} role="listbox" aria-multiselectable={multi || undefined} className="ui-list">
          {rows.map((r, i) => {
            const on = isOn(r);
            const off = rowOff(r);
            return (
              <div
                key={r.kind === "top" ? `top:${r.value}` : r.p.id}
                id={`${uid}-o${i}`}
                data-i={i}
                role="option"
                aria-selected={on}
                aria-disabled={off || undefined}
                className={`ui-opt ui-pp-row${i === active ? " is-active" : ""}${on ? " is-on" : ""}${off ? " is-off" : ""}`}
                onMouseMove={() => { if (active !== i) setActive(i); }}
                onMouseDown={(e) => e.preventDefault() /* focus stays in the search box */}
                onClick={() => choose(r)}
              >
                {multi && <span className={`ui-check${on ? " is-on" : ""}`} aria-hidden="true">{on && <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5 10 17 19 7.5" /></svg>}</span>}
                {r.kind === "top"
                  ? <span className="ui-pp-topico">{r.icon ?? PEOPLE_ICON}</span>
                  : <PersonAvatar name={r.p.name} userId={r.p.id} src={r.p.photo ?? undefined} size={24} decorative />}
                <span className="ui-opt-main is-row">
                  <span className="ui-opt-label">{r.kind === "top" ? r.label : r.p.name}</span>
                  {r.kind === "person" && r.p.hint && <span className="ui-opt-hint">{r.p.hint}</span>}
                </span>
                {!multi && on && <Tick />}
              </div>
            );
          })}
          {rows.length === 0 && <div className="ui-empty">{emptyText}</div>}
        </div>
      </Floating>
    </>
  );
}

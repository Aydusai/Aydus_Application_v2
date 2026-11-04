"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Small pieces the admin views on Leaves & WFH and Attendance share, in the
 * Flow look (classes live in src/app/styles/flow-people.css).
 */

export function Chevron({ open }: { open: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <path d={open ? "M18 15l-6-6-6 6" : "M6 9l6 6 6-6"} />
    </svg>
  );
}

export function CloseBtn({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="fl-icon-btn" aria-label="Close">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg>
    </button>
  );
}

/** A centred dialog over a scrim. Clicking the scrim closes it; the footer holds its buttons. */
export function Modal({
  title,
  onClose,
  children,
  footer,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onEsc);
    return () => document.removeEventListener("keydown", onEsc);
  }, [onClose]);
  return (
    <div onClick={onClose} className="fp-scrim">
      <div onClick={(e) => e.stopPropagation()} className="fp-modal" role="dialog" aria-modal="true" aria-label={title} style={wide ? { maxWidth: 760 } : undefined}>
        <div className="fp-modal-head">
          <h3>{title}</h3>
          <CloseBtn onClick={onClose} />
        </div>
        {children}
        {footer && <div className="fp-modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="fp-label">{label}</div>
      {children}
    </div>
  );
}

export type PersonOption = { id: string; label: string };

/**
 * One person at a time, with a search box. With `allLabel` there's also an
 * "everyone" choice (value null) — used by filters; without it a person has
 * to be picked — used by forms.
 */
export function PersonSelect({
  people,
  value,
  onChange,
  allLabel,
  placeholder = "Choose a person",
  ariaLabel = "Person",
}: {
  people: PersonOption[];
  value: string | null;
  onChange: (id: string | null) => void;
  allLabel?: string;
  placeholder?: string;
  ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);
  // A stale query would hide people the next time it opens.
  useEffect(() => { if (!open) setQuery(""); }, [open]);

  const chosen = people.find((p) => p.id === value) ?? null;
  const q = query.trim().toLowerCase();
  const shown = q ? people.filter((p) => p.label.toLowerCase().includes(q)) : people;
  const pick = (id: string | null) => { onChange(id); setOpen(false); };
  const label = chosen ? chosen.label : allLabel ?? placeholder;

  return (
    <div ref={wrapRef} className="fp-filter">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={ariaLabel}
        className={`fl-input fp-select${chosen || allLabel ? "" : " is-empty"}`}
        style={{ fontWeight: chosen || allLabel ? 500 : undefined }}
      >
        <span>{label}</span>
        <Chevron open={open} />
      </button>
      {open && (
        <div className="fp-menu">
          <input autoComplete="off" autoCorrect="off" spellCheck={false} data-1p-ignore data-lpignore="true"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search names…"
            className="fl-input"
          />
          <div className="fp-menu-list" role="listbox">
            {allLabel && (
              <button type="button" role="option" aria-selected={value === null} onClick={() => pick(null)} className="fp-option">{allLabel}</button>
            )}
            {shown.length === 0 && <div className="fp-hint" style={{ padding: 10 }}>No one matches “{query}”.</div>}
            {shown.map((p) => (
              <button key={p.id} type="button" role="option" aria-selected={value === p.id} onClick={() => pick(p.id)} className="fp-option">{p.label}</button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Pick any number of people, with a search box and Select all / Clear. An
 * empty selection means everyone, which is how the attendance view reads it.
 */
export function PeopleMultiSelect({
  people,
  selected,
  onChange,
  allLabel = "All employees",
  ariaLabel = "Choose people",
}: {
  people: PersonOption[];
  selected: string[];
  onChange: (ids: string[]) => void;
  allLabel?: string;
  ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);
  useEffect(() => { if (!open) setQuery(""); }, [open]);

  const chosen = new Set(selected);
  const q = query.trim().toLowerCase();
  const shown = q ? people.filter((p) => p.label.toLowerCase().includes(q)) : people;
  const toggle = (id: string) => onChange(chosen.has(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  const label =
    selected.length === 0 ? allLabel
    : selected.length === 1 ? people.find((p) => p.id === selected[0])?.label ?? "1 person"
    : `${selected.length} people`;

  return (
    <div ref={wrapRef} className="fp-filter">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={ariaLabel} className="fl-input fp-select" style={{ fontWeight: 500 }}>
        <span>{label}</span>
        <Chevron open={open} />
      </button>
      {open && (
        <div className="fp-menu">
          <input autoComplete="off" autoCorrect="off" spellCheck={false} data-1p-ignore data-lpignore="true"
            autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search names…" className="fl-input" />
          <div style={{ display: "flex", justifyContent: "space-between", padding: "0 4px 6px" }}>
            <button type="button" className="fp-link-btn" onClick={() => onChange(people.map((p) => p.id))}>Select all</button>
            <button type="button" className="fp-link-btn" disabled={selected.length === 0} onClick={() => onChange([])}>Clear (show everyone)</button>
          </div>
          <div className="fp-menu-list" role="listbox" aria-multiselectable="true">
            {shown.length === 0 && <div className="fp-hint" style={{ padding: 10 }}>No one matches “{query}”.</div>}
            {shown.map((p) => (
              <label key={p.id} className="fp-option" style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}>
                <input type="checkbox" checked={chosen.has(p.id)} onChange={() => toggle(p.id)} />
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.label}</span>
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

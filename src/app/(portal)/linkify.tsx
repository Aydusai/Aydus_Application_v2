"use client";

import { Fragment, useEffect, useRef, useState } from "react";

const URL_RE = /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)/gi;
// Punctuation that ends a sentence rather than the link.
const TRAIL = /[.,;:!?)\]}'"]+$/;

/** Plain text with every web address turned into a link that opens in a new tab. */
export function Linkify({ text }: { text: string }) {
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const at = m.index ?? 0;
    let url = m[0];
    const tail = url.match(TRAIL)?.[0] ?? "";
    if (tail) url = url.slice(0, -tail.length);
    if (at > last) parts.push(text.slice(last, at));
    const href = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    parts.push(<a key={at} href={href} target="_blank" rel="noopener noreferrer" className="linkified" onClick={(e) => e.stopPropagation()}>{url}</a>);
    last = at + url.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts.map((p, i) => <Fragment key={i}>{p}</Fragment>)}</>;
}

/**
 * A description you can read and edit in one place: shown with its links
 * clickable; click anywhere that isn't a link to type.
 */
export function DescriptionField({ id, value, onChange, disabled, placeholder = "Add a description…", rows = 6 }: {
  id?: string; value: string; onChange: (v: string) => void; disabled?: boolean; placeholder?: string; rows?: number;
}) {
  const [editing, setEditing] = useState(!value);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (editing && value) ref.current?.focus(); }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!editing || disabled) {
    return (
      <div id={id} className="studio-input desc-read" role={disabled ? undefined : "button"} tabIndex={disabled ? undefined : 0}
        style={{ minHeight: rows * 22, whiteSpace: "pre-wrap", overflowWrap: "anywhere", lineHeight: 1.55, cursor: disabled ? "default" : "text" }}
        onClick={() => { if (!disabled) setEditing(true); }}
        onKeyDown={(e) => { if (!disabled && e.key === "Enter") { e.preventDefault(); setEditing(true); } }}>
        {value ? <Linkify text={value} /> : <span style={{ color: "var(--faint)" }}>{disabled ? "No description." : placeholder}</span>}
      </div>
    );
  }
  return (
    <textarea ref={ref} id={id} className="studio-input" value={value} onChange={(e) => onChange(e.target.value)} rows={rows}
      placeholder={placeholder} style={{ resize: "vertical", lineHeight: 1.55 }}
      onBlur={() => { if (value.trim()) setEditing(false); }} />
  );
}

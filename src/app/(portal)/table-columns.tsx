"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Column layout shared by the Board's tables (Tasks and Weekly goals): drag a
 * header's edge to resize it, drag a header to move it, hide columns from the
 * filter button. Remembered per browser, per table.
 */
export type ColumnDef<K extends string> = {
  key: K;
  label: string;
  /** Shorter text for the header itself (the menu keeps `label`). */
  header?: string;
  width?: number;
  hideable?: boolean;
  /** Stays where it is - the row-actions column at the end. */
  fixed?: boolean;
  /** Starts hidden (until shown from Hide columns). */
  defaultHidden?: boolean;
};

export function useColumnLayout<K extends string>(storageId: string, columns: ColumnDef<K>[]) {
  const [hidden, setHidden] = useState<Set<K>>(new Set(columns.filter((c) => c.defaultHidden).map((c) => c.key)));
  const [widths, setWidths] = useState<Partial<Record<K, number>>>({});
  const [order, setOrder] = useState<K[]>(columns.map((c) => c.key));
  const save = (what: string, value: unknown) => {
    try { localStorage.setItem(`${storageId}.${what}`, JSON.stringify(value)); } catch { /* private browsing */ }
  };

  useEffect(() => {
    try {
      const raw = localStorage.getItem(`${storageId}.hiddenColumns`);
      if (raw) {
        const h = JSON.parse(raw) as K[];
        setHidden(new Set(h.filter((k) => columns.some((c) => c.key === k && c.hideable))));
      }
      setWidths(JSON.parse(localStorage.getItem(`${storageId}.columnWidths`) || "{}"));
      const saved = JSON.parse(localStorage.getItem(`${storageId}.columnOrder`) || "[]") as K[];
      setOrder(mergeOrder(saved, columns));
    } catch { /* private browsing */ }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function toggleHidden(key: K) {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      save("hiddenColumns", [...next]);
      return next;
    });
  }

  /** Put `from` where `to` is (before it, or after it when moving right). */
  function moveColumn(from: K, to: K) {
    if (from === to) return;
    setOrder((prev) => {
      const next = prev.filter((k) => k !== from);
      const at = next.indexOf(to);
      if (at === -1) return prev;
      const movingRight = prev.indexOf(from) < prev.indexOf(to);
      next.splice(movingRight ? at + 1 : at, 0, from);
      const merged = mergeOrder(next, columns);
      save("columnOrder", merged);
      return merged;
    });
  }

  const byKey = new Map(columns.map((c) => [c.key, c]));
  const visibleCols = order.map((k) => byKey.get(k)!).filter((c) => c && !hidden.has(c.key));
  const widthOf = (c: ColumnDef<K>) => widths[c.key] ?? c.width;
  // The first column stretches until someone drags it; after that every
  // column is fixed and the table is as wide as their sum.
  const first = visibleCols[0];
  const fixedTotal = first && widths[first.key] ? visibleCols.reduce((n, c) => n + (widthOf(c) ?? 0), 0) : null;

  function startResize(e: React.MouseEvent, key: K) {
    e.preventDefault();
    e.stopPropagation();
    const row = (e.currentTarget as HTMLElement).closest("tr");
    if (!row) return;
    // Freeze every visible column at its current on-screen width first.
    const measured: Partial<Record<K, number>> = {};
    Array.from(row.children).forEach((th, i) => {
      const c = visibleCols[i];
      if (c) measured[c.key] = Math.round((th as HTMLElement).getBoundingClientRect().width);
    });
    const startX = e.clientX;
    const startW = measured[key] ?? 120;
    let latest = { ...widths, ...measured };
    const onMove = (ev: MouseEvent) => {
      latest = { ...latest, [key]: Math.max(key === "task" ? 160 : 60, startW + ev.clientX - startX) };
      setWidths(latest);
    };
    const onUp = () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
      save("columnWidths", latest);
    };
    document.body.style.cursor = "col-resize";
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  }

  return { columns, hidden, visibleCols, cols: visibleCols.map((c) => c.key), widthOf, fixedTotal, toggleHidden, moveColumn, startResize };
}

export type ColumnLayout<K extends string> = ReturnType<typeof useColumnLayout<K>>;

/** Saved order, minus columns that no longer exist, plus new ones; fixed columns stay last. */
function mergeOrder<K extends string>(saved: K[], columns: ColumnDef<K>[]): K[] {
  const known = new Set(columns.map((c) => c.key));
  const movable = saved.filter((k) => known.has(k) && !columns.find((c) => c.key === k)?.fixed);
  for (const c of columns) if (!c.fixed && !movable.includes(c.key)) movable.push(c.key);
  return [...movable, ...columns.filter((c) => c.fixed).map((c) => c.key)];
}

/** `<colgroup>` plus the header row: drag a header to move it, drag its edge to resize it. */
export function ColumnHeads<K extends string>({ layout, extra }: {
  layout: ColumnLayout<K>;
  /** Content for a column's header cell in place of its label (e.g. a + button). */
  extra?: Partial<Record<K, React.ReactNode>>;
}) {
  const [dragging, setDragging] = useState<K | null>(null);
  const [over, setOver] = useState<K | null>(null);
  return (
    <>
      <colgroup>{layout.visibleCols.map((c) => { const w = layout.widthOf(c); return <col key={c.key} style={w ? { width: w } : undefined} />; })}</colgroup>
      <thead>
        <tr>
          {layout.visibleCols.map((c) => (
            <th
              key={c.key}
              data-col={c.key}
              title={c.fixed ? undefined : `${c.label} - drag to move`}
              draggable={!c.fixed}
              onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", c.key); setDragging(c.key); }}
              onDragOver={(e) => { if (!dragging || c.fixed) return; e.preventDefault(); setOver(c.key); }}
              onDragLeave={() => setOver((o) => (o === c.key ? null : o))}
              onDrop={(e) => { e.preventDefault(); if (dragging && !c.fixed) layout.moveColumn(dragging, c.key); setDragging(null); setOver(null); }}
              onDragEnd={() => { setDragging(null); setOver(null); }}
              style={{
                position: "relative", textAlign: "left", padding: "0 12px 10px 0", fontSize: 10.5, letterSpacing: ".14em",
                textTransform: "uppercase", color: "var(--soft)", fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden",
                textOverflow: "ellipsis", borderBottom: "1.5px solid var(--line)", cursor: c.fixed ? "default" : "grab",
                opacity: dragging === c.key ? 0.4 : 1,
                boxShadow: over === c.key && dragging !== c.key ? "inset 2px 0 0 var(--accent, #7F56D9)" : undefined,
              }}
            >
              {extra?.[c.key] ?? c.header ?? c.label}
              {!c.fixed && (
                <span
                  onMouseDown={(e) => layout.startResize(e, c.key)}
                  onDragStart={(e) => { e.preventDefault(); e.stopPropagation(); }}
                  draggable
                  title="Drag to resize"
                  style={{ position: "absolute", top: 0, right: 0, bottom: 0, width: 8, cursor: "col-resize", borderRight: "2px solid transparent" }}
                  onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.borderRightColor = "var(--line)"; }}
                  onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.borderRightColor = "transparent"; }}
                />
              )}
            </th>
          ))}
        </tr>
      </thead>
    </>
  );
}

/** The round filter button: Hide columns ▸ each hideable column. */
export function ColumnsButton<K extends string>({ layout, editItems = [] }: {
  layout: ColumnLayout<K>;
  /** "Edit columns ▸ Status / Priority": lists this viewer may change. */
  editItems?: { label: string; onClick: () => void }[];
}) {
  const [menu, setMenu] = useState<"closed" | "open" | "hide" | "edit">("closed");
  // Drawn on <body> at the button's spot, so a scrolling table can't clip it.
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const n = layout.hidden.size;
  function toggle() {
    if (menu !== "closed") { setMenu("closed"); return; }
    const r = btnRef.current?.getBoundingClientRect();
    if (r) setPos({ top: r.bottom + 6, left: r.left });
    setMenu("open");
  }
  return (
    <div style={{ position: "relative" }}>
      <button
        ref={btnRef}
        type="button"
        onClick={toggle}
        title="Columns"
        aria-label="Column options"
        style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 38, height: 38, borderRadius: 999, cursor: "pointer", background: n ? "var(--ink)" : "var(--sheet)", color: n ? "var(--paper)" : "var(--ink)", border: n ? "1.5px solid var(--ink)" : "1.5px solid var(--line)" }}
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><line x1="4" y1="7" x2="20" y2="7" /><line x1="7" y1="12" x2="17" y2="12" /><line x1="10" y1="17" x2="14" y2="17" /></svg>
      </button>
      {menu !== "closed" && pos && createPortal(
        <>
          <div onClick={() => setMenu("closed")} style={{ position: "fixed", inset: 0, zIndex: 79 }} />
          <div style={{ position: "fixed", top: pos.top, left: pos.left, zIndex: 80, minWidth: 190, background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 12, boxShadow: "0 14px 34px rgba(23,21,15,.14)", animation: "ui-pop-in .18s var(--ease-out)", transformOrigin: "top center", padding: "6px 0" }}>
            {editItems.length > 0 && (
              <div onMouseEnter={() => setMenu("edit")} style={{ position: "relative" }}>
                <button type="button" onClick={() => setMenu((m) => (m === "edit" ? "open" : "edit"))} style={{ ...dropItem, justifyContent: "space-between", background: menu === "edit" ? "var(--panel)" : "none" }}>
                  <span>Edit columns</span>
                  <span style={{ color: "var(--soft)" }}>›</span>
                </button>
                {menu === "edit" && (
                  <div style={{ position: "absolute", top: -6, left: "100%", marginLeft: 4, minWidth: 160, background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 12, boxShadow: "0 14px 34px rgba(23,21,15,.14)", animation: "ui-pop-in .18s var(--ease-out)", transformOrigin: "top center", padding: "6px 0" }}>
                    {editItems.map((it) => (
                      <button key={it.label} type="button" onClick={() => { setMenu("closed"); it.onClick(); }} style={dropItem}>
                        {it.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <div onMouseEnter={() => setMenu("hide")} style={{ position: "relative" }}>
              <button type="button" onClick={() => setMenu((m) => (m === "hide" ? "open" : "hide"))} style={{ ...dropItem, justifyContent: "space-between", background: menu === "hide" ? "var(--panel)" : "none" }}>
                <span>Hide columns{n ? ` (${n})` : ""}</span>
                <span style={{ color: "var(--soft)" }}>›</span>
              </button>
              {menu === "hide" && (
                <div style={{ position: "absolute", top: -6, left: "100%", marginLeft: 4, minWidth: 180, background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 12, boxShadow: "0 14px 34px rgba(23,21,15,.14)", animation: "ui-pop-in .18s var(--ease-out)", transformOrigin: "top center", padding: "6px 0" }}>
                  {layout.columns.filter((c) => c.hideable).map((c) => (
                    <button key={c.key} type="button" onClick={() => layout.toggleHidden(c.key)} style={dropItem} title={layout.hidden.has(c.key) ? "Hidden - click to show" : "Shown - click to hide"}>
                      <CheckBox checked={layout.hidden.has(c.key)} /> {c.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>,
        document.body
      )}
    </div>
  );
}

function CheckBox({ checked }: { checked: boolean }) {
  return (
    <span style={{ width: 16, height: 16, borderRadius: 4, border: "1.5px solid var(--line)", background: checked ? "var(--ink)" : "transparent", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
      {checked && <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="var(--paper)" strokeWidth="2" strokeLinecap="round"><path d="M2 6l3 3 5-5" /></svg>}
    </span>
  );
}

const dropItem: React.CSSProperties = {
  display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", background: "none", border: "none",
  cursor: "pointer", padding: "9px 14px", fontFamily: "var(--font-sans)", fontSize: 13.5, color: "var(--ink)",
};

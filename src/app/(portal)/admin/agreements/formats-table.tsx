"use client";

import Link from "next/link";
import { useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { RowMenu } from "../../row-menu";
import { EMPLOYMENT_LABEL, type EmploymentType } from "@/lib/agreements";

export type FormatRow = {
  id: string;
  name: string;
  /** Null when the format was never given a type ("Any"). */
  type: EmploymentType | null;
  version: number;
  /** "2 days ago" */
  edited: string;
  editedBy: string | null;
};

/** Ways to start a new format: the same choices the editor's picker offered. */
const NEW_FROM: { value: string; label: string }[] = [
  { value: "blank", label: "Blank" },
  { value: "draft:FULL_TIME", label: "From the employment agreement" },
  { value: "draft:INTERNSHIP", label: "From the internship draft" },
  { value: "draft:FREELANCE", label: "From the freelance draft" },
];

const newHref = (src: string) => `/admin/agreements?new=${encodeURIComponent(src)}`;

/** "+ New format", opening a small menu of what to start from. */
function NewFormatButton() {
  const router = useRouter();
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  return (
    <>
      <button type="button" className="pg-btn primary" aria-haspopup="menu" aria-expanded={!!pos}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const width = 240;
          setPos({ top: r.bottom + 6, left: Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8)) });
        }}>
        + New format
      </button>
      {pos && createPortal(
        <>
          <div onClick={() => setPos(null)} style={{ position: "fixed", inset: 0, zIndex: 79 }} />
          <div role="menu" aria-label="New format" className="board-menu" style={{ top: pos.top, left: pos.left, width: 240 }}
            onKeyDown={(e) => { if (e.key === "Escape") setPos(null); }}>
            {NEW_FROM.map((o, i) => (
              <button key={o.value} type="button" role="menuitem" autoFocus={i === 0} onClick={() => { setPos(null); router.push(newHref(o.value)); }}>
                {o.label}
              </button>
            ))}
          </div>
        </>,
        document.body,
      )}
    </>
  );
}

/**
 * Agreements › Formats: every format in a table. Click a row to edit it in
 * the document editor; "+ New format" starts one.
 */
export function FormatsTable({ rows }: { rows: FormatRow[] }) {
  const router = useRouter();
  const open = (id: string) => router.push(`/admin/agreements?id=${id}`);
  return (
    <section className="pg-card" aria-labelledby="formats-h">
      <div className="pg-card-head">
        <div className="pg-card-titles">
          <h2 id="formats-h" className="pg-card-title">Formats</h2>
          <div className="pg-card-sub">Pick one when you send a joining link. Click a format to edit it.</div>
        </div>
        <NewFormatButton />
      </div>
      {rows.length === 0 ? (
        <p className="pg-empty">No formats yet. Start one with New format.</p>
      ) : (
        <div className="sb-scroll">
          <table className="sb-t agf-t">
            <thead>
              <tr>
                <th scope="col">Template name</th>
                <th scope="col">Type</th>
                <th scope="col">Version</th>
                <th scope="col">Last edited</th>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="agf-row" onClick={() => open(r.id)}>
                  <td>
                    <Link href={`/admin/agreements?id=${r.id}`} className="clm-strong agf-name" onClick={(e) => e.stopPropagation()}>{r.name}</Link>
                  </td>
                  <td className="clm-nowrap">{r.type ? EMPLOYMENT_LABEL[r.type] : <span className="agf-any">Any</span>}</td>
                  <td className="clm-nowrap">v{r.version}</td>
                  <td className="clm-nowrap">{r.edited}{r.editedBy ? <span className="agf-by"> · {r.editedBy}</span> : null}</td>
                  <td className="clm-acts" onClick={(e) => e.stopPropagation()}>
                    <RowMenu label={`More for ${r.name}`} items={[
                      { label: "Edit", onClick: () => open(r.id) },
                      { label: "Make a copy", onClick: () => router.push(newHref(`copy:${r.id}`)) },
                    ]} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

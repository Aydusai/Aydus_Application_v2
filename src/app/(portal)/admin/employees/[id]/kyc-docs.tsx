"use client";

import { useEffect, useState } from "react";

type Doc = { kind: "aadhaar" | "pan" | "photo"; label: string; fileName: string };

/**
 * The KYC documents as tiles; clicking one opens it right here in a viewer
 * (image or PDF), streamed by the portal from the private bucket.
 */
export function KycDocs({ userId, docs }: { userId: string; docs: Doc[] }) {
  const [open, setOpen] = useState<Doc | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(null); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const src = (d: Doc) => `/api/kyc/${encodeURIComponent(userId)}/${d.kind}`;
  const isPdf = (d: Doc) => d.fileName.toLowerCase().endsWith(".pdf");
  const i = open ? docs.findIndex((d) => d.kind === open.kind) : -1;

  return (
    <>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 12 }}>
        {docs.map((d) => (
          <button key={d.kind} type="button" onClick={() => setOpen(d)} className="kyc-tile" title={`Open ${d.label}`}>
            <span className="kyc-thumb">
              {isPdf(d) ? (
                <span className="kyc-pdf">PDF</span>
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`${src(d)}?thumb=1`} alt="" loading="lazy" />
              )}
            </span>
            <span className="kyc-tile-label">{d.label}</span>
          </button>
        ))}
      </div>

      {open && (
        <div className="kyc-viewer" role="dialog" aria-modal="true" aria-label={open.label} onClick={() => setOpen(null)}>
          <div className="kyc-viewer-bar" onClick={(e) => e.stopPropagation()}>
            <strong>{open.label}</strong>
            <span className="kyc-viewer-name">{open.fileName}</span>
            <span style={{ flex: 1 }} />
            {docs.length > 1 && (
              <>
                <button type="button" className="btn btn-ghost" onClick={() => setOpen(docs[(i - 1 + docs.length) % docs.length])}>‹ Prev</button>
                <button type="button" className="btn btn-ghost" onClick={() => setOpen(docs[(i + 1) % docs.length])}>Next ›</button>
              </>
            )}
            <a className="btn btn-ghost" href={src(open)} target="_blank" rel="noopener noreferrer">Open in new tab</a>
            <button type="button" className="btn" onClick={() => setOpen(null)} aria-label="Close">Close</button>
          </div>
          <div className="kyc-viewer-body" onClick={(e) => e.stopPropagation()}>
            {isPdf(open) ? (
              <iframe key={open.kind} src={src(open)} title={open.label} />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={open.kind} src={src(open)} alt={open.label} />
            )}
          </div>
        </div>
      )}
    </>
  );
}

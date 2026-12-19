"use client";

import { useEffect, useState } from "react";

type Doc = { kind: "aadhaar" | "pan" | "photo"; label: string; fileName: string };

/**
 * The KYC documents as tiles; clicking one opens it right here in a viewer
 * (image or PDF), streamed by the portal from the private bucket.
 */
const DOC_ICON = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></svg>;

export function KycDocs({ userId, docs, variant = "tile" }: { userId: string; docs: Doc[]; variant?: "tile" | "chip" }) {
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
      <div className={variant === "tile" ? "adm2-docs" : undefined} style={variant === "chip" ? { display: "flex", flexWrap: "wrap", gap: 8 } : undefined}>
        {docs.map((d) => variant === "tile" ? (
          <button key={d.kind} type="button" onClick={() => setOpen(d)} className="adm2-doc-tile" title={`Open ${d.label}`}>
            {DOC_ICON}{d.label}
          </button>
        ) : (
          <button key={d.kind} type="button" onClick={() => setOpen(d)} className="adm2-doc" title={`Open ${d.label}`}>
            {DOC_ICON}{d.label}<span className="lnk">View</span>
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

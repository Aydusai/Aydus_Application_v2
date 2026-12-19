"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { setMyPhotoAction } from "@/app/profile-actions";
import { AVATAR_TYPES, AVATAR_MAX_ORIGINAL_BYTES } from "@/lib/avatar";

const OUT = 512; // the stored photo: 512 x 512
const VIEW = 200; // the preview circle

/**
 * Upload or change your own photo: pick a file, see it cropped to a circle
 * (centre square, with a zoom slider), Save. The browser shrinks it to a
 * 512px square before it is sent, so a 6 MB phone photo uploads as ~50 KB.
 */
export function PhotoDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !pending) onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, pending]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  function pick(file: File | undefined) {
    setError(null);
    if (!file) return;
    if (!(AVATAR_TYPES as readonly string[]).includes(file.type)) { setError("Choose a JPG, PNG or WebP image."); return; }
    if (file.size > AVATAR_MAX_ORIGINAL_BYTES) { setError("That photo is larger than 10 MB. Please choose a smaller one."); return; }
    const next = URL.createObjectURL(file);
    const el = new Image();
    el.onload = () => { setImg(el); setUrl(next); setZoom(1); };
    el.onerror = () => { URL.revokeObjectURL(next); setError("That image couldn't be opened. Please try another."); };
    el.src = next;
  }

  /** The centre square, zoomed in by `zoom`. */
  const crop = (el: HTMLImageElement) => {
    const side = Math.min(el.naturalWidth, el.naturalHeight) / zoom;
    return { sx: (el.naturalWidth - side) / 2, sy: (el.naturalHeight - side) / 2, side };
  };

  function save() {
    if (!img) return;
    const { sx, sy, side } = crop(img);
    const canvas = document.createElement("canvas");
    canvas.width = OUT; canvas.height = OUT;
    const ctx = canvas.getContext("2d");
    if (!ctx) { setError("Your browser couldn't prepare the photo."); return; }
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, OUT, OUT);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, sx, sy, side, side, 0, 0, OUT, OUT);
    canvas.toBlob((blob) => {
      if (!blob) { setError("Your browser couldn't prepare the photo."); return; }
      const form = new FormData();
      form.set("photo", new File([blob], "photo.jpg", { type: "image/jpeg" }));
      start(async () => {
        const res = await setMyPhotoAction(form);
        if (!res.ok) { setError(res.message || "Couldn't save your photo."); return; }
        router.refresh();
        onClose();
      });
    }, "image/jpeg", 0.88);
  }

  // Preview: the same crop, drawn with CSS inside the circle.
  let preview: React.CSSProperties | null = null;
  if (img) {
    const { sx, sy, side } = crop(img);
    const scale = VIEW / side;
    preview = { width: img.naturalWidth * scale, height: img.naturalHeight * scale, left: -sx * scale, top: -sy * scale };
  }

  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fx-photo-scrim" onClick={(e) => { e.stopPropagation(); if (!pending) onClose(); }}>
      <div className="fx-photo-dlg" role="dialog" aria-modal="true" aria-labelledby="fx-photo-title" onClick={(e) => e.stopPropagation()}>
        <div className="fx-photo-head">
          <h2 id="fx-photo-title" className="fx-photo-title">Your photo</h2>
          <button type="button" className="fx-photo-x" aria-label="Close" onClick={onClose} disabled={pending}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>

        <button type="button" className="fx-photo-circle" onClick={() => inputRef.current?.click()} aria-label={img ? "Choose a different photo" : "Choose a photo"}>
          {img && url && preview
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={url} alt="" style={{ position: "absolute", maxWidth: "none", ...preview }} />
            : (
              <span className="fx-photo-empty">
                <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V4M7 9l5-5 5 5" /><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" /></svg>
                Choose a photo
              </span>
            )}
        </button>
        <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" hidden
          onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />

        {img ? (
          <label className="fx-photo-zoom">
            <span>Zoom</span>
            <input type="range" min={1} max={3} step={0.01} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} aria-label="Zoom" />
          </label>
        ) : (
          <p className="fx-photo-hint">JPG, PNG or WebP, up to 10 MB.</p>
        )}
        {error && <p className="fx-photo-err" role="alert">{error}</p>}

        <div className="fx-photo-foot">
          {img && <button type="button" className="pg-btn" onClick={() => inputRef.current?.click()} disabled={pending}>Choose another</button>}
          <span style={{ flex: 1 }} />
          <button type="button" className="pg-btn" onClick={onClose} disabled={pending}>Cancel</button>
          <button type="button" className="pg-btn primary" onClick={save} disabled={!img || pending}>{pending ? "Saving..." : "Save"}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

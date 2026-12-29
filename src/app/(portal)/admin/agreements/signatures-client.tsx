"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { SignaturePad } from "@/app/signature-pad";
import { saveMySignatureAction, removeMySignatureAction } from "./actions";

export type SavedSignature = { userId: string; name: string; title: string; method: string; image: string | null; savedAt: string };

/** A saved signature as it appears on agreements. */
function Mark({ s }: { s: Pick<SavedSignature, "name" | "image"> }) {
  return s.image ? <img className="sg-img" src={s.image} alt={`${s.name}'s signature`} /> : <span className="agr-sig-typed sg-typed">{s.name}</span>;
}

/** An uploaded picture of a signature as a PNG, at most 600 px wide, so every renderer can use it. */
async function toPng(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });
    const scale = Math.min(1, 600 / img.width, 240 / img.height);
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.width * scale));
    c.height = Math.max(1, Math.round(img.height * scale));
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Signatures for the Aydus side of agreements. Yours is applied to every
 * joining link you send, with the time you sent it; anyone sending a link can
 * pick a teammate's instead.
 */
export function Signatures({ mine, team, me }: { mine: SavedSignature | null; team: SavedSignature[]; me: { name: string; title: string } }) {
  const router = useRouter();
  const [editing, setEditing] = useState(!mine);
  const [name, setName] = useState(mine?.name ?? me.name);
  const [title, setTitle] = useState(mine?.title ?? me.title);
  const [mode, setMode] = useState<"DRAWN" | "TYPED" | "UPLOADED">("DRAWN");
  const [drawn, setDrawn] = useState<string | null>(null);
  const [uploaded, setUploaded] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startT] = useTransition();

  const image = mode === "DRAWN" ? drawn : mode === "UPLOADED" ? uploaded : null;
  const ready = !!name.trim() && (mode === "TYPED" || !!image);

  function save() {
    setMsg(null);
    startT(async () => {
      const res = await saveMySignatureAction({ name, title, method: mode, image }).catch(() => ({ ok: false, message: "Couldn't save it. Try again." }));
      setMsg({ ok: res.ok, text: res.message || (res.ok ? "Saved." : "Couldn't save it.") });
      if (res.ok) { setEditing(false); router.refresh(); }
    });
  }
  function remove() {
    if (!confirm("Remove your signature? Links you already sent keep it. New links show your name printed instead until you add one.")) return;
    startT(async () => {
      const res = await removeMySignatureAction().catch(() => ({ ok: false, message: "Couldn't remove it." }));
      setMsg({ ok: res.ok, text: res.message || "" });
      if (res.ok) { setEditing(true); router.refresh(); }
    });
  }
  async function pick(list: FileList | null) {
    const f = list?.[0];
    if (!f) return;
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) { setMsg({ ok: false, text: "Upload a PNG, JPG or WebP picture." }); return; }
    if (f.size > 5 * 1024 * 1024) { setMsg({ ok: false, text: "That picture is larger than 5 MB." }); return; }
    try { setUploaded(await toPng(f)); setMsg(null); } catch { setMsg({ ok: false, text: "Couldn't read that picture." }); }
  }

  return (
    <div className="sg-grid">
      <section className="pg-card sg-card" aria-labelledby="sg-mine">
        <div className="sg-head">
          <div>
            <h2 id="sg-mine" className="pg-card-title">Your signature</h2>
            <div className="pg-card-sub">Applied to each agreement you send, with the time you sent it.</div>
          </div>
          {mine && !editing && (
            <div className="sg-acts">
              <button type="button" className="pg-btn ghost" onClick={remove} disabled={pending}>Remove</button>
              <button type="button" className="pg-btn" onClick={() => { setEditing(true); setMsg(null); }}>Change</button>
            </div>
          )}
        </div>
        {msg && <div className={msg.ok ? "clm-ok" : "ops-alert"} role="status" style={{ margin: "0 20px 12px" }}>{msg.text}</div>}
        {mine && !editing ? (
          <div className="sg-show">
            <div className="sg-mark"><Mark s={mine} /></div>
            <b>{mine.name}</b>
            <span>{[mine.title, `Saved ${mine.savedAt}`].filter(Boolean).join(" · ")}</span>
          </div>
        ) : (
          <div className="sg-form">
            <div className="sg-row">
              <label>Name as signed<input className="ax-input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
              <label>Title (optional)<input className="ax-input" value={title} maxLength={80} placeholder="Founder" onChange={(e) => setTitle(e.target.value)} /></label>
            </div>
            <div className="agr-modes sg-modes" role="tablist" aria-label="How to sign">
              {([["DRAWN", "Draw"], ["TYPED", "Type"], ["UPLOADED", "Upload"]] as const).map(([k, l]) => (
                <button key={k} type="button" role="tab" aria-selected={mode === k} className={mode === k ? "on" : ""} onClick={() => { setMode(k); setMsg(null); }}>{l}</button>
              ))}
            </div>
            {mode === "DRAWN" && <SignaturePad onChange={setDrawn} />}
            {mode === "TYPED" && <div className="sg-typed-box"><span className="agr-sig-typed">{name.trim() || "Your name"}</span></div>}
            {mode === "UPLOADED" && (
              <label className="sg-upload">
                {uploaded ? <img className="sg-img" src={uploaded} alt="Your uploaded signature" /> : <span>Choose a picture of your signature (PNG, JPG or WebP)</span>}
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => pick(e.target.files)} />
              </label>
            )}
            <div className="sg-foot">
              {mine && <button type="button" className="pg-btn" onClick={() => { setEditing(false); setMsg(null); }}>Cancel</button>}
              <button type="button" className="pg-btn primary" onClick={save} disabled={pending || !ready}>{pending ? "Saving…" : "Save signature"}</button>
            </div>
          </div>
        )}
      </section>

      <section className="pg-card sg-card" aria-labelledby="sg-team">
        <div className="sg-head">
          <div>
            <h2 id="sg-team" className="pg-card-title">Team signatories</h2>
            <div className="pg-card-sub">Can be picked to sign when a joining link is sent.</div>
          </div>
        </div>
        {team.length === 0 ? <p className="pg-empty">No one else has a signature yet.</p> : (
          <div className="sg-team">
            {team.map((s) => (
              <div key={s.userId} className="sg-team-row">
                <div className="sg-mark sm"><Mark s={s} /></div>
                <span><b>{s.name}</b><small>{[s.title, `Saved ${s.savedAt}`].filter(Boolean).join(" · ")}</small></span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

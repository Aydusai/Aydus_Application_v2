"use client";

import { useCallback, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "../../ui";
import { AgreementDocument } from "@/app/agreement-view";
import {
  BUILTIN_FIELDS, COMPANY_LEGAL_NAME, EMPLOYMENT_LABEL, EMPLOYMENT_TYPES, agreementBlocks, fieldKey, fieldsUsed, knownFieldKeys, sampleValues,
  type CustomField, type CustomFieldKind, type EmploymentType,
} from "@/lib/agreements";
import { saveAgreementTemplateAction, deleteAgreementTemplateAction, agreementHistoryAction } from "./actions";
import { RichEditor, type RichEditorHandle } from "./rich-editor";

export type Initial = {
  id: string | null;
  name: string;
  version: number;
  title: string;
  body: string;
  customFields: CustomField[];
  signatoryName: string;
  signatoryTitle: string;
  /** Full time / Internship / Freelance; null if never set. */
  type: EmploymentType | null;
};

type Version = Awaited<ReturnType<typeof agreementHistoryAction>>[number];

const svg = (d: React.ReactNode) => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
const EYE = svg(<><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>);
const CLOCK = svg(<><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5M12 7v5l3 2" /></>);
const BACK = svg(<path d="M15 18l-6-6 6-6" />);
const DOWN = svg(<path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" />);
const CHECK = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;
const X = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>;
const PEN = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>;
const KIND_LABEL: Record<CustomFieldKind, string> = { text: "Text", amount: "Amount (₹)", long: "Long text" };
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });

/**
 * One agreement format, edited like a document: formatting toolbar across the
 * top, the page on a grey canvas, and on the right the fields (click one to
 * put it where the cursor is), a preview filled with sample details, or the
 * format's history.
 */
export function AgreementEditor({ initial }: { initial: Initial }) {
  const router = useRouter();
  const ed = useRef<RichEditorHandle>(null);
  const [name, setName] = useState(initial.name);
  const [type, setType] = useState<EmploymentType | null>(initial.type);
  const [title, setTitle] = useState(initial.title);
  const [body, setBody] = useState(initial.body);
  const [touched, setTouched] = useState(false);
  const [custom, setCustom] = useState<CustomField[]>(initial.customFields);
  const [adding, setAdding] = useState(false);
  const [newField, setNewField] = useState("");
  const [newKind, setNewKind] = useState<CustomFieldKind>("text");
  const [editing, setEditing] = useState<{ key: string; label: string; kind: CustomFieldKind } | null>(null);
  const [signatoryName, setSignatoryName] = useState(initial.signatoryName);
  const [signatoryTitle, setSignatoryTitle] = useState(initial.signatoryTitle);
  const [side, setSide] = useState<"fields" | "preview" | "history">("fields");
  const [history, setHistory] = useState<Version[] | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [pending, startT] = useTransition();

  const isNew = !initial.id;
  const used = useMemo(() => new Set(fieldsUsed(body)), [body]);
  const known = useMemo(() => knownFieldKeys(custom), [custom]);
  const unknown = [...used].filter((k) => !known.has(k));
  const dirty = isNew || touched || name !== initial.name || type !== initial.type || title !== initial.title || signatoryName !== initial.signatoryName
    || signatoryTitle !== initial.signatoryTitle || JSON.stringify(custom) !== JSON.stringify(initial.customFields);
  const fieldCount = [...used].filter((k) => known.has(k)).length;
  const pickable = useMemo(() => [
    ...BUILTIN_FIELDS.map((f) => ({ key: f.key, label: f.label })),
    ...custom.flatMap((f) => [{ key: f.key, label: f.label }, ...(f.kind === "amount" ? [{ key: `${f.key}_words`, label: `${f.label} in words` }] : [])]),
  ], [custom]);

  const onBody = useCallback((b: string) => { setBody(b); setTouched(true); }, []);
  const insert = (key: string) => { ed.current?.insertField(key); setMsg(null); };

  function addField() {
    const label = newField.trim();
    const key = fieldKey(label);
    if (!label || !key) return;
    if (known.has(key)) { setMsg({ ok: false, text: `There's already a field called ${key}.` }); return; }
    setCustom([...custom, { key, label, kind: newKind }]);
    setNewField(""); setNewKind("text"); setAdding(false); setMsg(null);
  }

  /** Rename a custom field or change its type. A new name changes its {{key}} everywhere in the text too. */
  function saveField() {
    if (!editing) return;
    const label = editing.label.trim();
    const key = fieldKey(label);
    if (!label || !key) return;
    if (key !== editing.key && known.has(key)) { setMsg({ ok: false, text: `There's already a field called ${key}.` }); return; }
    setCustom(custom.map((f) => (f.key === editing.key ? { key, label, kind: editing.kind } : f)));
    if (key !== editing.key) {
      // The body is the editor's JSON: {{key}} sits inside text, so a plain replace is safe.
      const re = (k: string) => new RegExp(`\\{\\{\\s*${k}\\s*\\}\\}`, "g");
      ed.current?.setBody(body.replace(re(`${editing.key}_words`), `{{${key}_words}}`).replace(re(editing.key), `{{${key}}}`));
    }
    setEditing(null); setMsg(null);
  }

  /** Leaving for the list or a copy: ask first if there's something unsaved. */
  function leave(e: React.MouseEvent) {
    if (!dirty) return;
    const what = isNew ? "This format isn't saved yet." : "You have changes that aren't saved.";
    if (!confirm(`${what} Leave without saving?`)) e.preventDefault();
  }

  function openHistory() {
    if (side === "history") { setSide("fields"); return; }
    setSide("history");
    if (initial.id) agreementHistoryAction(initial.id).then(setHistory).catch(() => setHistory([]));
    else setHistory([]);
  }

  function restore(v: Version) {
    if (dirty && !confirm(`Load version ${v.version} into the editor? Your unsaved changes are replaced. Nothing changes until you save.`)) return;
    setTitle(v.title); setCustom(v.customFields); setSignatoryName(v.signatoryName); setSignatoryTitle(v.signatoryTitle);
    ed.current?.setBody(v.body);
    setSide("fields");
    setMsg({ ok: true, text: `Loaded version ${v.version}. Save to make it the current version.` });
  }

  function save() {
    setMsg(null);
    if (!name.trim()) { setMsg({ ok: false, text: "Name the format first, e.g. Full time - sales." }); return; }
    if (unknown.length) { setMsg({ ok: false, text: `Not a field: ${unknown.map((k) => `{{${k}}}`).join(", ")}. Add ${unknown.length > 1 ? "them" : "it"} as a custom field or fix the spelling.` }); return; }
    startT(async () => {
      const res = await saveAgreementTemplateAction({ id: initial.id ?? undefined, name, type, title, body, customFields: custom, signatoryName, signatoryTitle })
        .catch(() => ({ ok: false, message: "The app was just updated. Reload the page and try again.", id: undefined }));
      setMsg({ ok: res.ok, text: res.message || (res.ok ? "Saved." : "Couldn't save it.") });
      if (!res.ok) return;
      if (isNew && res.id) router.replace(`/admin/agreements?id=${res.id}`);
      else router.refresh();
    });
  }

  function remove() {
    if (!initial.id) return;
    startT(async () => {
      const res = await deleteAgreementTemplateAction(initial.id!).catch(() => ({ ok: false, message: "Couldn't delete it." }));
      setDeleting(false);
      if (!res.ok) { setMsg({ ok: false, text: res.message || "Couldn't delete it." }); return; }
      router.replace("/admin/agreements");
    });
  }

  return (
    <div className="agx">
      <Link href="/admin/agreements" className="agx-back" onClick={leave}>{BACK}Back to formats</Link>
      <div className="agx-bar">
        <div className="agx-crumb">
          <h2 className="agx-name">{name.trim() || initial.name || "New format"}</h2>
          <span className={`agx-state${isNew ? "" : " is-on"}`}>{isNew ? "New, not saved" : dirty ? `v${initial.version} · unsaved changes` : `v${initial.version} · saved`}</span>
        </div>
        <div className="agx-acts">
          <button type="button" className={`pg-btn ghost${side === "history" ? " is-on" : ""}`} aria-pressed={side === "history"} onClick={openHistory}>{CLOCK}History</button>
          <button type="button" className={`pg-btn ghost${side === "preview" ? " is-on" : ""}`} aria-pressed={side === "preview"} onClick={() => setSide(side === "preview" ? "fields" : "preview")}>{EYE}{side === "preview" ? "Close preview" : "Preview"}</button>
          {initial.id
            ? <a className="pg-btn ghost" href={`/api/agreements/formats/${initial.id}`} target="_blank" rel="noopener noreferrer" title={dirty ? "Exports the saved version. Save first to include your changes." : "Opens a PDF with sample details"}>{DOWN}Export PDF</a>
            : <button type="button" className="pg-btn ghost" disabled title="Save the format first">{DOWN}Export PDF</button>}
          <button type="button" className="pg-btn primary" onClick={save} disabled={pending || !dirty}>
            {pending ? "Saving…" : isNew ? "Save format" : dirty ? `Save as v${initial.version + 1}` : "Saved"}
          </button>
        </div>
      </div>
      {msg && <div className={msg.ok ? "clm-ok" : "ops-alert"} role="status" style={{ marginBottom: 14 }}>{msg.text}</div>}

      <div className={`agx-shell${side === "preview" ? " is-preview" : ""}`}>
        <RichEditor ref={ed} body={initial.body} known={known} fields={pickable} onChange={onBody}
          title={<input className="agx-title" value={title} maxLength={120} aria-label="Title" onChange={(e) => setTitle(e.target.value)} />} />

        {side === "preview" ? (
          <div className="agx-preview" aria-label="Preview">
            <div className="agx-preview-head">Preview, with sample details</div>
            <AgreementDocument blocks={agreementBlocks(title, body, sampleValues(custom))} showFields
              company={{ name: COMPANY_LEGAL_NAME, signatory: signatoryName, title: signatoryTitle, date: "Signed 4 Jan 2027, 11:20 IST" }}
              signer={{ name: "Priya Sharma", typed: "Priya Sharma", date: "Signed 5 Jan 2027, 10:05 IST" }} />
          </div>
        ) : side === "history" ? (
          <aside className="agx-side" aria-label="History">
            <div className="agx-side-h">History</div>
            <p className="agx-side-p">Every saved version. Agreements already signed keep the text they were signed with.</p>
            {history === null ? <span className="agx-none">Loading…</span>
              : history.length === 0 ? <span className="agx-none">{isNew ? "Save the format to start its history." : "Saved before history was kept. Your next save starts it."}</span>
                : (
                  <div className="agx-hist">
                    {history.map((v) => (
                      <div key={v.version} className={`agx-hist-row${v.version === initial.version ? " is-current" : ""}`}>
                        <span>
                          <b>Version {v.version}{v.version === initial.version ? " · current" : ""}</b>
                          <small>{when(v.savedAt)}{v.savedByName ? ` · ${v.savedByName}` : ""}</small>
                        </span>
                        <span className="agx-hist-acts">
                          <a href={`/api/agreements/formats/${initial.id}?v=${v.version}`} target="_blank" rel="noopener noreferrer">View</a>
                          {v.version !== initial.version && <button type="button" onClick={() => restore(v)}>Restore</button>}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
          </aside>
        ) : (
          <aside className="agx-side" aria-label="Format details and fields">
            <div className="agx-side-h">Format name</div>
            <div className="agx-sign" style={{ marginBottom: 6 }}>
              <input value={name} maxLength={80} placeholder="e.g. Full time - sales" aria-label="Format name" onChange={(e) => setName(e.target.value)} />
            </div>
            <p className="agx-side-p">Shown when you pick an agreement for a joining link.</p>

            <div className="agx-side-h" id="agx-type-h" style={{ marginTop: 14, marginBottom: 6 }}>Type</div>
            <div className="agx-seg" role="radiogroup" aria-labelledby="agx-type-h"
              onKeyDown={(e) => {
                if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
                e.preventDefault();
                const step = e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 1;
                const i = type ? EMPLOYMENT_TYPES.indexOf(type) : step > 0 ? -1 : 0;
                const next = EMPLOYMENT_TYPES[(i + step + EMPLOYMENT_TYPES.length) % EMPLOYMENT_TYPES.length];
                setType(next);
                (e.currentTarget.querySelector(`[data-type="${next}"]`) as HTMLElement | null)?.focus();
              }}>
              {EMPLOYMENT_TYPES.map((t) => (
                <button key={t} type="button" role="radio" data-type={t} aria-checked={type === t}
                  tabIndex={type ? (type === t ? 0 : -1) : (t === EMPLOYMENT_TYPES[0] ? 0 : -1)} onClick={() => setType(t)}>
                  {EMPLOYMENT_LABEL[t]}
                </button>
              ))}
            </div>
            <p className="agx-side-p">Who it&rsquo;s for. Shown in the list of formats.</p>

            <div className="agx-side-h agx-sub">Fields <span>· {fieldCount} used</span></div>
            <p className="agx-side-p">Type {"{{"} in the text, or click one to put it where the cursor is. Signing is blocked while a field is empty.</p>
            <div className="agx-list">
              {BUILTIN_FIELDS.map((f) => (
                <button key={f.key} type="button" className="agx-row" onMouseDown={(e) => e.preventDefault()} onClick={() => insert(f.key)} title={`Insert {{${f.key}}}: ${f.label}`}>
                  <span><code>{f.key}</code><small>{f.source}</small></span>
                  {used.has(f.key) && <span className="agx-ok">{CHECK}</span>}
                </button>
              ))}
            </div>

            <div className="agx-side-h agx-sub">Custom</div>
            <p className="agx-side-p">Filled in by whoever sends the joining link, like a salary or notice period.</p>
            <div className="agx-list">
              {custom.length === 0 && <span className="agx-none">None yet</span>}
              {custom.flatMap((f) => editing?.key === f.key ? [
                <div key={f.key} className="agx-new">
                  <input autoFocus value={editing.label} maxLength={60} aria-label="Field name"
                    onChange={(e) => setEditing({ ...editing, label: e.target.value })}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); saveField(); } if (e.key === "Escape") setEditing(null); }} />
                  <select aria-label="Field type" value={editing.kind} onChange={(e) => setEditing({ ...editing, kind: e.target.value as CustomFieldKind })}>
                    {(Object.keys(KIND_LABEL) as CustomFieldKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                  </select>
                  <div className="agx-new-acts">
                    <button type="button" className="pg-btn" onClick={() => setEditing(null)}>Cancel</button>
                    <button type="button" className="pg-btn primary" onClick={saveField} disabled={!editing.label.trim()}>Done</button>
                  </div>
                </div>,
              ] : [
                <div key={f.key} className="agx-row-wrap">
                  <button type="button" className="agx-row" onMouseDown={(e) => e.preventDefault()} onClick={() => insert(f.key)} title={`Insert {{${f.key}}}`}>
                    <span><code>{f.key}</code><small>{f.label}{f.kind && f.kind !== "text" ? ` · ${KIND_LABEL[f.kind]}` : ""}</small></span>
                    {used.has(f.key) && <span className="agx-ok">{CHECK}</span>}
                  </button>
                  <button type="button" className="agx-x" aria-label={`Edit ${f.label}`} title="Rename or change type" onClick={() => setEditing({ key: f.key, label: f.label, kind: f.kind ?? "text" })}>{PEN}</button>
                  <button type="button" className="agx-x" aria-label={`Remove ${f.label}`} title="Remove" onClick={() => setCustom(custom.filter((c) => c.key !== f.key))}>{X}</button>
                </div>,
                ...(f.kind === "amount" ? [
                  <button key={`${f.key}_words`} type="button" className="agx-row agx-row-in" onMouseDown={(e) => e.preventDefault()} onClick={() => insert(`${f.key}_words`)} title="Insert the same amount in words">
                    <span><code>{f.key}_words</code><small>The amount in words</small></span>
                    {used.has(`${f.key}_words`) && <span className="agx-ok">{CHECK}</span>}
                  </button>,
                ] : []),
              ])}
            </div>
            {adding ? (
              <div className="agx-new">
                <input autoFocus value={newField} maxLength={60} placeholder="e.g. Notice period" aria-label="New field name"
                  onChange={(e) => setNewField(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addField(); } if (e.key === "Escape") setAdding(false); }} />
                <select aria-label="Field type" value={newKind} onChange={(e) => setNewKind(e.target.value as CustomFieldKind)}>
                  {(Object.keys(KIND_LABEL) as CustomFieldKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                </select>
                <div className="agx-new-acts">
                  <button type="button" className="pg-btn" onClick={() => setAdding(false)}>Cancel</button>
                  <button type="button" className="pg-btn primary" onClick={addField} disabled={!newField.trim()}>Add</button>
                </div>
              </div>
            ) : (
              <button type="button" className="agx-add" onClick={() => setAdding(true)}>+ New field</button>
            )}

            <div className="agx-side-h agx-sub">Name printed for Aydus</div>
            <p className="agx-side-p">Used when whoever sends the link has no saved signature (see Signatures).</p>
            <div className="agx-sign">
              <input value={signatoryName} maxLength={80} placeholder="Name, e.g. Eashan Shetty" aria-label="Signs for Aydus" onChange={(e) => setSignatoryName(e.target.value)} />
              <input value={signatoryTitle} maxLength={80} placeholder="Title, e.g. Founder" aria-label="Their title" onChange={(e) => setSignatoryTitle(e.target.value)} />
            </div>
            {unknown.length > 0 && <p className="clm-err">Not a field: {unknown.map((k) => `{{${k}}}`).join(", ")}</p>}
            {!isNew && <Link href={`/admin/agreements?new=${encodeURIComponent(`copy:${initial.id}`)}`} className="agx-add" onClick={leave} title="Starts a new format from the saved version of this one">Make a copy</Link>}
            {!isNew && <button type="button" className="agx-add agx-del" onClick={() => setDeleting(true)} disabled={pending}>Delete this format</button>}
          </aside>
        )}
      </div>

      {deleting && (
        <ConfirmDialog
          title={`Delete ${initial.name}?`}
          body="It won't be offered for new joining links. Agreements already signed are kept, and links already sent with it still work."
          confirmLabel="Delete"
          pendingLabel="Deleting…"
          pending={pending}
          onConfirm={remove}
          onCancel={() => setDeleting(false)}
        />
      )}
    </div>
  );
}

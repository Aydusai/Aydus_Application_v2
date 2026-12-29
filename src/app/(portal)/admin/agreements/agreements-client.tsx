"use client";

import { Fragment, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "../../ui";
import { AgreementDocument } from "@/app/agreement-view";
import {
  BUILTIN_FIELDS, COMPANY_LEGAL_NAME, agreementBlocks, fieldKey, fieldsUsed, knownFieldKeys, sampleValues,
  type CustomField, type CustomFieldKind,
} from "@/lib/agreements";
import { saveAgreementTemplateAction, deleteAgreementTemplateAction } from "./actions";

export type Initial = {
  id: string | null;
  name: string;
  version: number;
  title: string;
  body: string;
  customFields: CustomField[];
  signatoryName: string;
  signatoryTitle: string;
};

const EYE = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>;
const CHECK = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;
const X = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>;
const PEN = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>;
const FIELD_RE = /(\{\{\s*[a-z0-9_]+\s*\}\})/g;
const KIND_LABEL: Record<CustomFieldKind, string> = { text: "Text", amount: "Amount (₹)", long: "Long text" };

/**
 * The agreement text with its {{fields}} highlighted. It sits in the page
 * flow and sets the height; the textarea lies on top of it, transparent, with
 * exactly the same type and wrapping, so you edit plain text but see the
 * fields stand out, and the box never has to be measured or resized.
 */
function Highlighted({ text, known }: { text: string; known: Set<string> }) {
  const lines = text.split("\n");
  return (
    <>
      {lines.map((line, i) => {
        const heading = /^#{1,2}\s/.test(line);
        const parts = line.split(FIELD_RE).map((p, j) => {
          const m = /^\{\{\s*([a-z0-9_]+)\s*\}\}$/.exec(p);
          if (!m) return <Fragment key={j}>{p}</Fragment>;
          return <mark key={j} className={`agx-f${known.has(m[1]) ? "" : " is-bad"}`}>{p}</mark>;
        });
        return (
          <Fragment key={i}>
            {heading ? <span className="agx-h">{parts}</span> : parts}
            {i < lines.length - 1 ? "\n" : "​\n"}
          </Fragment>
        );
      })}
    </>
  );
}

/**
 * One agreement format, laid out like a document: the text on the left with
 * fields highlighted, the fields on the right (click one to put it where you
 * last clicked in the text). Preview shows it filled in, in the right half.
 */
export function AgreementEditor({ initial, formats }: {
  initial: Initial;
  formats: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [name, setName] = useState(initial.name);
  const [title, setTitle] = useState(initial.title);
  const [body, setBody] = useState(initial.body);
  const [custom, setCustom] = useState<CustomField[]>(initial.customFields);
  const [adding, setAdding] = useState(false);
  const [newField, setNewField] = useState("");
  const [newKind, setNewKind] = useState<CustomFieldKind>("text");
  const [editing, setEditing] = useState<{ key: string; label: string; kind: CustomFieldKind } | null>(null);
  const [signatoryName, setSignatoryName] = useState(initial.signatoryName);
  const [signatoryTitle, setSignatoryTitle] = useState(initial.signatoryTitle);
  const [preview, setPreview] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [pending, startT] = useTransition();
  const area = useRef<HTMLTextAreaElement>(null);
  // Where the cursor was last put in the text. Null until someone clicks in it:
  // before that the browser reports the very end, which is why inserting used
  // to drop fields at the bottom and jump the page there.
  const caret = useRef<{ a: number; b: number } | null>(null);
  const remember = () => { const el = area.current; if (el) caret.current = { a: el.selectionStart, b: el.selectionEnd }; };

  const isNew = !initial.id;
  const used = useMemo(() => new Set(fieldsUsed(body)), [body]);
  const known = useMemo(() => knownFieldKeys(custom), [custom]);
  const unknown = [...used].filter((k) => !known.has(k));
  const dirty = isNew || name !== initial.name || title !== initial.title || body !== initial.body || signatoryName !== initial.signatoryName
    || signatoryTitle !== initial.signatoryTitle || JSON.stringify(custom) !== JSON.stringify(initial.customFields);

  /** Put the cursor back without scrolling the page. */
  function placeCaret(at: number) {
    const el = area.current;
    if (!el) return;
    requestAnimationFrame(() => { el.focus({ preventScroll: true }); el.setSelectionRange(at, at); caret.current = { a: at, b: at }; });
  }

  function insert(key: string) {
    const c = caret.current;
    if (!c) { setMsg({ ok: false, text: "Click in the text where the field should go, then pick it." }); return; }
    const token = `{{${key}}}`;
    setBody(body.slice(0, c.a) + token + body.slice(c.b));
    setMsg(null);
    placeCaret(c.a + token.length);
  }

  /** Turn the line the cursor is on into a section heading, or back into text. */
  function toggleHeading() {
    const c = caret.current;
    if (!c) { setMsg({ ok: false, text: "Click in the line you want as a heading first." }); return; }
    const lineStart = body.lastIndexOf("\n", c.a - 1) + 1;
    const isHeading = body.startsWith("## ", lineStart);
    const next = isHeading ? body.slice(0, lineStart) + body.slice(lineStart + 3) : body.slice(0, lineStart) + "## " + body.slice(lineStart);
    setBody(next);
    setMsg(null);
    placeCaret(Math.max(lineStart, c.a + (isHeading ? -3 : 3)));
  }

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
      const re = (k: string) => new RegExp(`\\{\\{\\s*${k}\\s*\\}\\}`, "g");
      setBody(body.replace(re(`${editing.key}_words`), `{{${key}_words}}`).replace(re(editing.key), `{{${key}}}`));
    }
    setEditing(null); setMsg(null);
  }

  function go(value: string) {
    if (!value || value === initial.id) return;
    if (dirty && !isNew && !confirm("You have changes that aren't saved. Leave without saving?")) return;
    router.push(value.startsWith("new:") ? `/admin/agreements?new=${encodeURIComponent(value.slice(4))}` : `/admin/agreements?id=${value}`);
  }

  function save() {
    setMsg(null);
    if (!name.trim()) { setMsg({ ok: false, text: "Name the format first, e.g. Full time - sales." }); return; }
    if (unknown.length) { setMsg({ ok: false, text: `Not a field: ${unknown.map((k) => `{{${k}}}`).join(", ")}. Add ${unknown.length > 1 ? "them" : "it"} as a custom field or fix the spelling.` }); return; }
    startT(async () => {
      const res = await saveAgreementTemplateAction({ id: initial.id ?? undefined, name, title, body, customFields: custom, signatoryName, signatoryTitle })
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

  const fieldCount = [...used].filter((k) => known.has(k)).length;

  return (
    <div className="agx">
      <div className="agx-bar">
        <div className="agx-crumb">
          <select className="agx-type" aria-label="Agreement format" value={initial.id ?? ""} onChange={(e) => go(e.target.value)}>
            {isNew && <option value="">{name.trim() || "New format"}</option>}
            {formats.length > 0 && (
              <optgroup label="Formats">
                {formats.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </optgroup>
            )}
            <optgroup label="New format">
              <option value="new:blank">+ Blank</option>
              {initial.id && <option value={`new:copy:${initial.id}`}>+ Copy of {initial.name}</option>}
              <option value="new:draft:FULL_TIME">+ From the employment agreement</option>
              <option value="new:draft:INTERNSHIP">+ From the internship draft</option>
              <option value="new:draft:FREELANCE">+ From the freelance draft</option>
            </optgroup>
          </select>
          <span className={`agx-state${isNew ? "" : " is-on"}`}>{isNew ? "New, not saved" : `v${initial.version}`}</span>
          {!isNew && dirty && <span className="agx-dirty">Unsaved changes</span>}
        </div>
        <div className="agx-acts">
          <button type="button" className={`pg-btn${preview ? " is-on" : ""}`} aria-pressed={preview} onClick={() => setPreview(!preview)}>{EYE}{preview ? "Close preview" : "Preview"}</button>
          <button type="button" className="pg-btn primary" onClick={save} disabled={pending || !dirty}>
            {pending ? "Saving…" : isNew ? "Save format" : `Save as v${initial.version + 1}`}
          </button>
        </div>
      </div>
      {msg && <div className={msg.ok ? "clm-ok" : "ops-alert"} role="status" style={{ marginBottom: 14 }}>{msg.text}</div>}

      <div className={`agx-grid${preview ? " is-preview" : ""}`}>
        <div className="agx-paper">
          <div className="agx-tools" role="toolbar" aria-label="Formatting">
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={toggleHeading} title="Make the line you're on a section heading (##)">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M5 5v14M15 5v14M5 12h10M19 9v10" /></svg>Heading
            </button>
            <span className="agx-tsep" aria-hidden="true" />
            <select aria-label="Insert a field" value="" onChange={(e) => { if (e.target.value) insert(e.target.value); }}>
              <option value="">{"{ }"} Insert field</option>
              {BUILTIN_FIELDS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
              {custom.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
            </select>
            <span className="agx-tnote">{fieldCount} {fieldCount === 1 ? "field" : "fields"} in use</span>
          </div>
          <input className="agx-title" value={title} maxLength={120} aria-label="Title" onChange={(e) => setTitle(e.target.value)} />
          <div className="agx-ed">
            <div className="agx-mirror" aria-hidden="true"><Highlighted text={body} known={known} /></div>
            <textarea ref={area} className="agx-ta" value={body} aria-label="Agreement text" spellCheck
              onChange={(e) => { setBody(e.target.value); remember(); }} onSelect={remember} onKeyUp={remember} onMouseUp={remember} />
          </div>
          <p className="agx-hint">Start a line with ## for a heading. Leave a blank line between paragraphs.</p>
        </div>

        {preview ? (
          <div className="agx-preview" aria-label="Preview">
            <div className="agx-preview-head">Preview, with sample details</div>
            <AgreementDocument blocks={agreementBlocks(title, body, sampleValues(custom))} showFields
              company={{ name: COMPANY_LEGAL_NAME, signatory: signatoryName, title: signatoryTitle }}
              signer={{ name: "Priya Sharma", date: "Signed 5 January 2027" }} />
          </div>
        ) : (
          <aside className="agx-side" aria-label="Format details and fields">
            <div className="agx-side-h">Format name</div>
            <div className="agx-sign" style={{ marginBottom: 6 }}>
              <input value={name} maxLength={80} placeholder="e.g. Full time - sales" aria-label="Format name" onChange={(e) => setName(e.target.value)} />
            </div>
            <p className="agx-side-p">Shown when you pick an agreement for a joining link.</p>

            <div className="agx-side-h agx-sub">Fields <span>· {fieldCount} used</span></div>
            <p className="agx-side-p">Click in the text, then click a field to put it there. Signing is blocked while a field is empty.</p>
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

            <div className="agx-side-h agx-sub">Signs for Aydus</div>
            <div className="agx-sign">
              <input value={signatoryName} maxLength={80} placeholder="Name, e.g. Eashan Shetty" aria-label="Signs for Aydus" onChange={(e) => setSignatoryName(e.target.value)} />
              <input value={signatoryTitle} maxLength={80} placeholder="Title, e.g. Founder" aria-label="Their title" onChange={(e) => setSignatoryTitle(e.target.value)} />
            </div>
            {unknown.length > 0 && <p className="clm-err">Not a field: {unknown.map((k) => `{{${k}}}`).join(", ")}</p>}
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

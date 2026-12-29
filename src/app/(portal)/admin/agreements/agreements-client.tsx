"use client";

import { Fragment, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "../../ui";
import { AgreementDocument } from "@/app/agreement-view";
import {
  BUILTIN_FIELDS, COMPANY_LEGAL_NAME, EMPLOYMENT_LABEL, agreementBlocks, fieldKey, fieldsUsed, knownFieldKeys, sampleValues,
  type CustomField, type CustomFieldKind, type EmploymentType,
} from "@/lib/agreements";
import { saveAgreementTemplateAction, turnOffAgreementAction } from "./actions";

type Initial = {
  employmentType: EmploymentType;
  live: boolean;
  version: number;
  updatedAt: string | null;
  title: string;
  body: string;
  customFields: CustomField[];
  signatoryName: string;
  signatoryTitle: string;
};

const EYE = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>;
const CHECK = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;
const X = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>;
const FIELD_RE = /(\{\{\s*[a-z0-9_]+\s*\}\})/g;

/**
 * The agreement text with its {{fields}} highlighted, drawn underneath a
 * transparent textarea with exactly the same type and wrapping, so you edit
 * plain text but see the fields stand out.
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
 * One employment type's agreement, laid out like a document: the text on the
 * left with fields highlighted, the fields on the right (click one to put it
 * where the cursor is). Preview shows it filled in, in the right half.
 */
export function AgreementEditor({ initial, types }: {
  initial: Initial;
  types: { type: EmploymentType; on: boolean }[];
}) {
  const router = useRouter();
  const [title, setTitle] = useState(initial.title);
  const [body, setBody] = useState(initial.body);
  const [custom, setCustom] = useState<CustomField[]>(initial.customFields);
  const [adding, setAdding] = useState(false);
  const [newField, setNewField] = useState("");
  const [newKind, setNewKind] = useState<CustomFieldKind>("text");
  const [signatoryName, setSignatoryName] = useState(initial.signatoryName);
  const [signatoryTitle, setSignatoryTitle] = useState(initial.signatoryTitle);
  const [preview, setPreview] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [turningOff, setTurningOff] = useState(false);
  const [pending, startT] = useTransition();
  const area = useRef<HTMLTextAreaElement>(null);

  const used = useMemo(() => new Set(fieldsUsed(body)), [body]);
  const known = useMemo(() => knownFieldKeys(custom), [custom]);
  const unknown = [...used].filter((k) => !known.has(k));
  const dirty = title !== initial.title || body !== initial.body || signatoryName !== initial.signatoryName
    || signatoryTitle !== initial.signatoryTitle || JSON.stringify(custom) !== JSON.stringify(initial.customFields);
  const label = EMPLOYMENT_LABEL[initial.employmentType];

  // The textarea grows with the text, so the page scrolls, not the box.
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [body, preview]);

  function insert(key: string) {
    const el = area.current;
    const token = `{{${key}}}`;
    if (!el) { setBody(body + token); return; }
    const a = el.selectionStart ?? body.length, b = el.selectionEnd ?? body.length;
    setBody(body.slice(0, a) + token + body.slice(b));
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + token.length, a + token.length); });
  }

  /** Turn the line the cursor is on into a section heading, or back into text. */
  function toggleHeading() {
    const el = area.current;
    if (!el) return;
    const at = el.selectionStart ?? 0;
    const lineStart = body.lastIndexOf("\n", at - 1) + 1;
    const isHeading = body.startsWith("## ", lineStart);
    const next = isHeading ? body.slice(0, lineStart) + body.slice(lineStart + 3) : body.slice(0, lineStart) + "## " + body.slice(lineStart);
    const moved = at + (isHeading ? -3 : 3);
    setBody(next);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(Math.max(lineStart, moved), Math.max(lineStart, moved)); });
  }

  function addField() {
    const name = newField.trim();
    const key = fieldKey(name);
    if (!name || !key) return;
    if (known.has(key)) { setMsg({ ok: false, text: `There's already a field called ${key}.` }); return; }
    setCustom([...custom, { key, label: name, kind: newKind }]);
    setNewField(""); setNewKind("text"); setAdding(false); setMsg(null);
  }

  function switchType(t: EmploymentType) {
    if (t === initial.employmentType) return;
    if (dirty && !confirm("You have changes that aren't saved. Leave without saving?")) return;
    router.push(`/admin/agreements?type=${t}`);
  }

  function save() {
    setMsg(null);
    if (unknown.length) { setMsg({ ok: false, text: `Not a field: ${unknown.map((k) => `{{${k}}}`).join(", ")}. Add ${unknown.length > 1 ? "them" : "it"} as a custom field or fix the spelling.` }); return; }
    startT(async () => {
      const res = await saveAgreementTemplateAction({ employmentType: initial.employmentType, title, body, customFields: custom, signatoryName, signatoryTitle })
        .catch(() => ({ ok: false, message: "The app was just updated. Reload the page and try again." }));
      setMsg({ ok: res.ok, text: res.message || (res.ok ? "Saved." : "Couldn't save it.") });
      if (res.ok) router.refresh();
    });
  }

  function turnOff() {
    startT(async () => {
      const res = await turnOffAgreementAction(initial.employmentType);
      setTurningOff(false);
      if (!res.ok) setMsg({ ok: false, text: res.message || "Couldn't turn it off." });
      else router.refresh();
    });
  }

  const fieldCount = [...used].filter((k) => known.has(k)).length;

  return (
    <div className="agx">
      <div className="agx-bar">
        <div className="agx-crumb">
          <select className="agx-type" aria-label="Employment type" value={initial.employmentType} onChange={(e) => switchType(e.target.value as EmploymentType)}>
            {types.map((t) => <option key={t.type} value={t.type}>{EMPLOYMENT_LABEL[t.type]} agreement{t.on ? "" : " (off)"}</option>)}
          </select>
          <span className={`agx-state${initial.live ? " is-on" : ""}`}>
            {initial.live ? `v${initial.version} · On` : "Off"}
          </span>
          {dirty && <span className="agx-dirty">Unsaved changes</span>}
        </div>
        <div className="agx-acts">
          <button type="button" className={`pg-btn${preview ? " is-on" : ""}`} aria-pressed={preview} onClick={() => setPreview(!preview)}>{EYE}{preview ? "Close preview" : "Preview"}</button>
          {initial.live && <button type="button" className="pg-btn" onClick={() => setTurningOff(true)} disabled={pending}>Turn off</button>}
          <button type="button" className="pg-btn primary" onClick={save} disabled={pending || (initial.live && !dirty)}>
            {pending ? "Saving…" : initial.live ? `Save as v${initial.version + 1}` : "Save and turn on"}
          </button>
        </div>
      </div>
      {!initial.live && (
        <p className="agx-note">
          {label} joiners don&rsquo;t sign anything yet. {initial.employmentType === "FULL_TIME" ? "This is Aydus’s Employment Agreement" : "This is a starting draft"}: check it, then save to turn it on.
        </p>
      )}
      {msg && <div className={msg.ok ? "clm-ok" : "ops-alert"} role="status" style={{ marginBottom: 14 }}>{msg.text}</div>}

      <div className={`agx-grid${preview ? " is-preview" : ""}`}>
        <div className="agx-paper">
          <div className="agx-tools" role="toolbar" aria-label="Formatting">
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={toggleHeading} title="Make this line a section heading (##)">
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
              onChange={(e) => setBody(e.target.value)} />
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
          <aside className="agx-side" aria-label="Fields">
            <div className="agx-side-h">Fields <span>· {fieldCount} used</span></div>
            <p className="agx-side-p">Click one to put it where the cursor is. Signing is blocked while a field is empty.</p>
            <div className="agx-list">
              {BUILTIN_FIELDS.map((f) => (
                <button key={f.key} type="button" className="agx-row" onClick={() => insert(f.key)} title={`Insert {{${f.key}}}: ${f.label}`}>
                  <span><code>{f.key}</code><small>{f.source}</small></span>
                  {used.has(f.key) && <span className="agx-ok">{CHECK}</span>}
                </button>
              ))}
            </div>

            <div className="agx-side-h agx-sub">Custom</div>
            <p className="agx-side-p">Filled in by whoever sends the joining link, like a salary or notice period.</p>
            <div className="agx-list">
              {custom.length === 0 && <span className="agx-none">None yet</span>}
              {custom.flatMap((f) => [
                <div key={f.key} className="agx-row-wrap">
                  <button type="button" className="agx-row" onClick={() => insert(f.key)} title={`Insert {{${f.key}}}`}>
                    <span><code>{f.key}</code><small>{f.kind === "amount" ? "Amount (₹)" : f.kind === "long" ? "Long text" : f.label}</small></span>
                    {used.has(f.key) && <span className="agx-ok">{CHECK}</span>}
                  </button>
                  <button type="button" className="agx-x" aria-label={`Remove ${f.label}`} onClick={() => setCustom(custom.filter((c) => c.key !== f.key))}>{X}</button>
                </div>,
                ...(f.kind === "amount" ? [
                  <button key={`${f.key}_words`} type="button" className="agx-row agx-row-in" onClick={() => insert(`${f.key}_words`)} title="Insert the same amount in words">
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
                  <option value="text">Text</option>
                  <option value="amount">Amount (₹)</option>
                  <option value="long">Long text</option>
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
          </aside>
        )}
      </div>

      {turningOff && (
        <ConfirmDialog
          title={`Turn off the ${label.toLowerCase()} agreement?`}
          body="New joining links of this type won't ask for a signature. Agreements people already signed are kept, and links sent earlier stop asking too."
          confirmLabel="Turn off"
          pendingLabel="Turning off…"
          pending={pending}
          onConfirm={turnOff}
          onCancel={() => setTurningOff(false)}
        />
      )}
    </div>
  );
}

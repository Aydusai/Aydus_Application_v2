"use client";

import { useMemo, useRef, useState, useTransition } from "react";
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

/**
 * Edit one employment type's agreement: the text with {{fields}}, the custom
 * fields asked for on the joining link, and who signs for Aydus. Preview
 * shows it filled with sample values, as a new joiner would see it.
 */
export function AgreementEditor({ initial }: { initial: Initial }) {
  const router = useRouter();
  const [title, setTitle] = useState(initial.title);
  const [body, setBody] = useState(initial.body);
  const [custom, setCustom] = useState<CustomField[]>(initial.customFields);
  const [newField, setNewField] = useState("");
  const [newKind, setNewKind] = useState<CustomFieldKind>("text");
  const [signatoryName, setSignatoryName] = useState(initial.signatoryName);
  const [signatoryTitle, setSignatoryTitle] = useState(initial.signatoryTitle);
  const [view, setView] = useState<"edit" | "preview">("edit");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [turningOff, setTurningOff] = useState(false);
  const [pending, startT] = useTransition();
  const area = useRef<HTMLTextAreaElement>(null);

  const used = useMemo(() => new Set(fieldsUsed(body)), [body]);
  const known = useMemo(() => knownFieldKeys(custom), [custom]);
  const unknown = [...used].filter((k) => !known.has(k));
  const dirty = title !== initial.title || body !== initial.body || signatoryName !== initial.signatoryName
    || signatoryTitle !== initial.signatoryTitle || JSON.stringify(custom) !== JSON.stringify(initial.customFields);

  function insert(key: string) {
    const el = area.current;
    const token = `{{${key}}}`;
    if (!el) { setBody(body + token); return; }
    const a = el.selectionStart ?? body.length, b = el.selectionEnd ?? body.length;
    const next = body.slice(0, a) + token + body.slice(b);
    setBody(next);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + token.length, a + token.length); });
  }

  function addField() {
    const label = newField.trim();
    const key = fieldKey(label);
    if (!label || !key) return;
    if (known.has(key)) { setMsg({ ok: false, text: `There's already a field called ${key}.` }); return; }
    setCustom([...custom, { key, label, kind: newKind }]);
    setNewField("");
    setNewKind("text");
    setMsg(null);
  }

  function save() {
    setMsg(null);
    if (unknown.length) { setMsg({ ok: false, text: `Unknown field${unknown.length > 1 ? "s" : ""}: ${unknown.map((k) => `{{${k}}}`).join(", ")}. Add ${unknown.length > 1 ? "them" : "it"} as a custom field or fix the spelling.` }); return; }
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

  const blocks = agreementBlocks(title, body, sampleValues(custom));
  const label = EMPLOYMENT_LABEL[initial.employmentType];

  return (
    <section className="pg-card" aria-labelledby="agr-h">
      <div className="pg-card-head">
        <div className="pg-card-titles">
          <h2 id="agr-h" className="pg-card-title">{label} agreement</h2>
          <div className="pg-card-sub">
            {initial.live
              ? `On: version ${initial.version}, saved ${initial.updatedAt}. Every ${label.toLowerCase()} joining link asks for a signature.`
              : initial.employmentType === "FULL_TIME"
                ? "Off: full time joiners don't sign anything yet. This is Aydus's Employment Agreement: check it, then save to turn it on."
                : `Off: ${label.toLowerCase()} joiners don't sign anything yet. This is a starting draft: replace it with your own wording, then save to turn it on.`}
          </div>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", gap: 8, flexWrap: "wrap" }}>
          <div className="agr-modes" role="tablist" aria-label="View" style={{ margin: 0 }}>
            <button type="button" role="tab" aria-selected={view === "edit"} className={view === "edit" ? "on" : ""} onClick={() => setView("edit")}>Edit</button>
            <button type="button" role="tab" aria-selected={view === "preview"} className={view === "preview" ? "on" : ""} onClick={() => setView("preview")}>Preview</button>
          </div>
          {initial.live && <button type="button" className="fl-btn ghost" onClick={() => setTurningOff(true)} disabled={pending}>Turn off</button>}
          <button type="button" className="fl-btn" onClick={save} disabled={pending || (initial.live && !dirty)}>
            {pending ? "Saving…" : initial.live ? "Save changes" : "Save and turn on"}
          </button>
        </div>
      </div>
      {msg && <div className={msg.ok ? "clm-ok" : "ops-alert"} role="status" style={{ margin: "0 20px 14px" }}>{msg.text}</div>}

      {view === "preview" ? (
        <div className="agr-preview-wrap">
          <AgreementDocument blocks={blocks} showFields
            company={{ name: COMPANY_LEGAL_NAME, signatory: signatoryName, title: signatoryTitle }}
            signer={{ name: "Priya Sharma", date: "Signed 23 December 2026" }} />
        </div>
      ) : (
        <div className="agr-edit">
          <div className="ops-fields">
            <label>
              <span className="ops-label">Title</span>
              <input className="fl-input" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label>
              <span className="ops-label">Agreement text</span>
              <textarea ref={area} value={body} onChange={(e) => setBody(e.target.value)} spellCheck />
              <p className="clm-hint">Start a line with ## for a section heading. Leave a blank line between paragraphs. Click a field on the right to insert it where the cursor is.</p>
            </label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <label>
                <span className="ops-label">Signs for Aydus</span>
                <input className="fl-input" value={signatoryName} maxLength={80} placeholder="e.g. Sathya Bhargav" onChange={(e) => setSignatoryName(e.target.value)} />
              </label>
              <label>
                <span className="ops-label">Their title</span>
                <input className="fl-input" value={signatoryTitle} maxLength={80} placeholder="e.g. Founder" onChange={(e) => setSignatoryTitle(e.target.value)} />
              </label>
            </div>
          </div>
          <aside className="agr-side" aria-label="Fields">
            <h3>Fields</h3>
            <p>Filled in from the joining form and link. Signing is blocked while a field is empty.</p>
            <div className="agr-chips">
              {BUILTIN_FIELDS.map((f) => (
                <button key={f.key} type="button" className={`agr-chip${used.has(f.key) ? " used" : ""}`} onClick={() => insert(f.key)} title={`Insert {{${f.key}}}: ${f.label}`}>
                  <code>{f.key}</code><span>{f.source}</span>
                </button>
              ))}
            </div>
            <h3>Custom</h3>
            <p>Filled in by whoever sends the joining link, e.g. a stipend or notice period.</p>
            <div className="agr-chips">
              {custom.length === 0 && <span className="clm-hint" style={{ margin: "0 0 6px" }}>None yet</span>}
              {custom.map((f) => (
                <div key={f.key} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <button type="button" className={`agr-chip${used.has(f.key) ? " used" : ""}`} onClick={() => insert(f.key)} title={`Insert {{${f.key}}}`}>
                    <code>{f.key}</code><span>{f.kind === "amount" ? "Amount (₹)" : f.label}</span>
                  </button>
                  {f.kind === "amount" && (
                    <button type="button" className={`agr-chip${used.has(`${f.key}_words`) ? " used" : ""}`} onClick={() => insert(`${f.key}_words`)} title="Insert the same amount in words">
                      <code>{f.key}_words</code><span>In words</span>
                    </button>
                  )}
                  <button type="button" className="clm-file-x" aria-label={`Remove ${f.label}`} onClick={() => setCustom(custom.filter((c) => c.key !== f.key))}>
                    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
                  </button>
                </div>
              ))}
            </div>
            <div className="agr-custom-row">
              <input value={newField} maxLength={60} placeholder="New field, e.g. Notice period" aria-label="New custom field"
                onChange={(e) => setNewField(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addField(); } }} />
              <select aria-label="Field type" value={newKind} onChange={(e) => setNewKind(e.target.value as CustomFieldKind)} style={{ height: 32, borderRadius: 8, border: "1px solid var(--c-line)", font: "inherit", fontSize: 12.5 }}>
                <option value="text">Text</option>
                <option value="amount">Amount (₹)</option>
                <option value="long">Long text</option>
              </select>
              <button type="button" className="fl-btn ghost sm" onClick={addField} disabled={!newField.trim()}>Add</button>
            </div>
            {unknown.length > 0 && <p className="clm-err">Not a field: {unknown.map((k) => `{{${k}}}`).join(", ")}</p>}
          </aside>
        </div>
      )}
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
    </section>
  );
}

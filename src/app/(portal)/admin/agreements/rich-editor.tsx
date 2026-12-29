"use client";

import { useEffect, useImperativeHandle, useRef, forwardRef, useState } from "react";
import { useEditor, EditorContent, type Editor } from "@tiptap/react";
import { Extension } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import TextAlign from "@tiptap/extension-text-align";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as PMNode } from "@tiptap/pm/model";
import { isRichBody, textToDoc } from "@/lib/agreements";

const FIELDS = new PluginKey("agreement-fields");
const FIELD_RE = /\{\{\s*([a-z0-9_]+)\s*\}\}/g;

function decorate(doc: PMNode, known: Set<string>) {
  const out: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return;
    for (const m of node.text.matchAll(FIELD_RE)) {
      out.push(Decoration.inline(pos + m.index!, pos + m.index! + m[0].length, { class: `agx-f${known.has(m[1]) ? "" : " is-bad"}`, title: known.has(m[1]) ? m[1] : `${m[1]} isn't a field` }));
    }
  });
  return DecorationSet.create(doc, out);
}

/** Highlights every {{field}} in the text; unknown ones in red. */
function fieldHighlight(getKnown: () => Set<string>) {
  return Extension.create({
    name: "agreementFields",
    addProseMirrorPlugins() {
      return [new Plugin({
        key: FIELDS,
        state: {
          init: (_, { doc }) => decorate(doc, getKnown()),
          apply: (tr, old) => (tr.docChanged || tr.getMeta(FIELDS) ? decorate(tr.doc, getKnown()) : old),
        },
        props: { decorations: (state) => FIELDS.getState(state) },
      })];
    },
  });
}

/** Stored body (editor JSON, or older plain text with ## headings) as editor content. */
export function bodyToContent(body: string): object {
  if (isRichBody(body)) {
    try { return JSON.parse(body); } catch { /* shown as text below */ }
  }
  return textToDoc(body);
}

export type RichEditorHandle = {
  insertField: (key: string) => void;
  setBody: (body: string) => void;
};

const I = {
  bold: <path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z" />,
  italic: <path d="M19 5h-9M14 19H5M15 5 9 19" />,
  underline: <path d="M7 4v7a5 5 0 0 0 10 0V4M5 20h14" />,
  strike: <path d="M5 12h14M16 6.5C15.3 5 13.8 4 12 4c-2.5 0-4 1.4-4 3.2 0 1.3.8 2.2 2 2.8M8 17.5c.7 1.5 2.2 2.5 4 2.5 2.5 0 4-1.4 4-3.2 0-.6-.1-1.1-.4-1.6" />,
  ul: <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />,
  ol: <path d="M10 6h10M10 12h10M10 18h10M4 4.5h1.5v4M4 8.5h3M4 14.5c.5-.7 2.5-.9 2.5.6 0 1-2.5 1.6-2.5 3h2.6" />,
  outdent: <path d="M21 6H11M21 12H11M21 18H11M7 8l-4 4 4 4" />,
  indent: <path d="M21 6H11M21 12H11M21 18H11M3 8l4 4-4 4" />,
  left: <path d="M4 6h16M4 10h10M4 14h16M4 18h10" />,
  center: <path d="M4 6h16M7 10h10M4 14h16M7 18h10" />,
  right: <path d="M4 6h16M10 10h10M4 14h16M10 18h10" />,
  justify: <path d="M4 6h16M4 10h16M4 14h16M4 18h16" />,
  hr: <path d="M4 12h16M8 6h8M8 18h8" />,
  undo: <path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />,
  redo: <path d="m15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" />,
};
const Icon = ({ d }: { d: React.ReactNode }) => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
);

function Btn({ on, label, onClick, disabled, children }: { on?: boolean; label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" className={`agx-tb${on ? " on" : ""}`} aria-label={label} title={label} aria-pressed={on} disabled={disabled}
      onMouseDown={(e) => e.preventDefault()} onClick={onClick}>{children}</button>
  );
}

function Toolbar({ editor, fields }: { editor: Editor; fields: { key: string; label: string }[] }) {
  // Re-render on every selection or content change, so buttons show what's on.
  const [, tick] = useState(0);
  useEffect(() => {
    const f = () => tick((n) => n + 1);
    editor.on("transaction", f);
    return () => { editor.off("transaction", f); };
  }, [editor]);
  const c = () => editor.chain().focus();
  const style = editor.isActive("heading", { level: 1 }) ? "h1" : editor.isActive("heading", { level: 2 }) ? "h2" : editor.isActive("heading", { level: 3 }) ? "h3" : "p";
  const inList = editor.isActive("listItem");
  return (
    <div className="agx-toolbar" role="toolbar" aria-label="Formatting">
      <select className="agx-tsel" aria-label="Paragraph style" value={style} onChange={(e) => {
        const v = e.target.value;
        if (v === "p") c().setParagraph().run(); else c().setHeading({ level: Number(v.slice(1)) as 1 | 2 | 3 }).run();
      }}>
        <option value="p">Body text</option>
        <option value="h1">Heading 1</option>
        <option value="h2">Heading 2</option>
        <option value="h3">Heading 3</option>
      </select>
      <span className="agx-tsep" aria-hidden="true" />
      <Btn label="Bold" on={editor.isActive("bold")} onClick={() => c().toggleBold().run()}><Icon d={I.bold} /></Btn>
      <Btn label="Italic" on={editor.isActive("italic")} onClick={() => c().toggleItalic().run()}><Icon d={I.italic} /></Btn>
      <Btn label="Underline" on={editor.isActive("underline")} onClick={() => c().toggleUnderline().run()}><Icon d={I.underline} /></Btn>
      <Btn label="Strikethrough" on={editor.isActive("strike")} onClick={() => c().toggleStrike().run()}><Icon d={I.strike} /></Btn>
      <span className="agx-tsep" aria-hidden="true" />
      <Btn label="Bulleted list" on={editor.isActive("bulletList")} onClick={() => c().toggleBulletList().run()}><Icon d={I.ul} /></Btn>
      <Btn label="Numbered list" on={editor.isActive("orderedList")} onClick={() => c().toggleOrderedList().run()}><Icon d={I.ol} /></Btn>
      <Btn label="Decrease indent" disabled={!inList} onClick={() => c().liftListItem("listItem").run()}><Icon d={I.outdent} /></Btn>
      <Btn label="Increase indent" disabled={!inList} onClick={() => c().sinkListItem("listItem").run()}><Icon d={I.indent} /></Btn>
      <span className="agx-tsep" aria-hidden="true" />
      {(["left", "center", "right", "justify"] as const).map((a) => (
        <Btn key={a} label={`Align ${a}`} on={editor.isActive({ textAlign: a }) || (a === "left" && !["center", "right", "justify"].some((x) => editor.isActive({ textAlign: x })))}
          onClick={() => c().setTextAlign(a).run()}><Icon d={I[a]} /></Btn>
      ))}
      <span className="agx-tsep" aria-hidden="true" />
      <Btn label="Divider line" onClick={() => c().setHorizontalRule().run()}><Icon d={I.hr} /></Btn>
      <span className="agx-tsep" aria-hidden="true" />
      <Btn label="Undo" disabled={!editor.can().undo()} onClick={() => c().undo().run()}><Icon d={I.undo} /></Btn>
      <Btn label="Redo" disabled={!editor.can().redo()} onClick={() => c().redo().run()}><Icon d={I.redo} /></Btn>
      <span className="agx-tsep" aria-hidden="true" />
      <select className="agx-tsel agx-tfield" aria-label="Insert a field" value="" onChange={(e) => { if (e.target.value) c().insertContent(`{{${e.target.value}}}`).run(); }}>
        <option value="">{"{ }"} Insert field</option>
        {fields.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
      </select>
    </div>
  );
}

/**
 * The agreement text, edited like a document: headings, bold/italic/
 * underline/strikethrough, lists, alignment and divider lines, all of which
 * carry through to the signing page and the signed PDF. {{fields}} are typed
 * in or picked, and stand out as you write.
 */
export const RichEditor = forwardRef<RichEditorHandle, {
  body: string;
  known: Set<string>;
  fields: { key: string; label: string }[];
  onChange: (body: string) => void;
  title: React.ReactNode;
}>(function RichEditor({ body, known, fields, onChange, title }, ref) {
  const knownRef = useRef(known);
  knownRef.current = known;
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: false, code: false, codeBlock: false, blockquote: false }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      fieldHighlight(() => knownRef.current),
    ],
    content: bodyToContent(body),
    immediatelyRender: false,
    editorProps: { attributes: { class: "agx-pm", spellcheck: "true", "aria-label": "Agreement text" } },
    onUpdate({ editor }) { onChange(JSON.stringify(editor.getJSON())); },
  });

  // New or removed custom fields change which {{keys}} are valid.
  useEffect(() => {
    if (editor) editor.view.dispatch(editor.state.tr.setMeta(FIELDS, true));
  }, [editor, known]);

  useImperativeHandle(ref, () => ({
    insertField: (key) => { editor?.chain().focus().insertContent(`{{${key}}}`).run(); },
    setBody: (b) => { if (editor) { editor.commands.setContent(bodyToContent(b)); onChange(JSON.stringify(editor.getJSON())); } },
  }), [editor, onChange]);

  return (
    <div className="agx-doc">
      {editor ? <Toolbar editor={editor} fields={fields} /> : <div className="agx-toolbar" />}
      <div className="agx-canvas">
        <div className="agx-page">
          {title}
          {editor ? <EditorContent editor={editor} /> : <p className="agx-hint">Loading…</p>}
        </div>
      </div>
    </div>
  );
});

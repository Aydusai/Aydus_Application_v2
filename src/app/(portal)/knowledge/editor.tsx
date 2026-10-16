"use client";

import { useEditor, EditorContent, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import TextAlign from "@tiptap/extension-text-align";
import Link from "@tiptap/extension-link";
import { useEffect } from "react";

/**
 * The document body.
 *
 * Content is stored as the editor's own JSON rather than HTML: it survives
 * re-editing, and nothing a person typed is ever handed back to the browser as
 * markup. `editable` false renders the same document read-only, so a reader and
 * a writer see identical formatting rather than two renderings that drift.
 */
export function DocEditor({
  content,
  editable,
  onChange,
  toolbarExtra,
}: {
  content: string;
  editable: boolean;
  onChange?: (json: string, text: string) => void;
  /** Rendered at the right-hand end of the toolbar's own row - a status
   *  line that belongs with the controls rather than as a row of its own. */
  toolbarExtra?: React.ReactNode;
}) {
  const editor = useEditor({
    editable,
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      Link.configure({ openOnClick: true, autolink: true, linkOnPaste: true, HTMLAttributes: { target: "_blank", rel: "noopener noreferrer" } }),
    ],
    content: parse(content),
    // Rendered on the client only - the editor builds its DOM from the document,
    // which can't be reproduced during server rendering.
    immediatelyRender: false,
    editorProps: {
      attributes: { class: "doc-body", spellcheck: "true" },
    },
    onUpdate({ editor }) {
      onChange?.(JSON.stringify(editor.getJSON()), editor.getText());
    },
  });

  useEffect(() => {
    editor?.setEditable(editable);
  }, [editor, editable]);

  if (!editor) {
    return <div className="faint" style={{ fontSize: 14, padding: "20px 0" }}>Loading…</div>;
  }

  return (
    <div>
      {editable && <Toolbar editor={editor} extra={toolbarExtra} />}
      <EditorContent editor={editor} />
    </div>
  );
}

/** Stored JSON, or an empty document when there's nothing yet. */
function parse(content: string) {
  if (!content.trim()) return "";
  try {
    return JSON.parse(content);
  } catch {
    // Anything unparseable is shown as plain text rather than lost.
    return content;
  }
}

function Toolbar({ editor, extra }: { editor: Editor; extra?: React.ReactNode }) {
  return (
    <div
      style={{
        display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10,
        padding: "8px 0 12px", borderBottom: "1px solid var(--line)", marginBottom: 18,
      }}
    >
      <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
      <Group>
        <Btn on={editor.isActive("heading", { level: 1 })} onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()} label="Heading" title="Heading">H1</Btn>
        <Btn on={editor.isActive("heading", { level: 2 })} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} label="Subheading" title="Subheading">H2</Btn>
        <Btn on={editor.isActive("heading", { level: 3 })} onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()} label="Small heading" title="Small heading">H3</Btn>
        <Btn on={editor.isActive("paragraph")} onClick={() => editor.chain().focus().setParagraph().run()} label="Body text" title="Body text">¶</Btn>
      </Group>

      <Divider />

      <Group>
        <Btn on={editor.isActive("bold")} onClick={() => editor.chain().focus().toggleBold().run()} label="Bold" title="Bold"><b>B</b></Btn>
        <Btn on={editor.isActive("italic")} onClick={() => editor.chain().focus().toggleItalic().run()} label="Italic" title="Italic"><i>I</i></Btn>
        <Btn on={editor.isActive("strike")} onClick={() => editor.chain().focus().toggleStrike().run()} label="Strikethrough" title="Strikethrough"><s>S</s></Btn>
        <Btn on={editor.isActive("code")} onClick={() => editor.chain().focus().toggleCode().run()} label="Code" title="Code">{"</>"}</Btn>
      </Group>

      <Divider />

      <Group>
        <Btn on={editor.isActive({ textAlign: "left" })} onClick={() => editor.chain().focus().setTextAlign("left").run()} label="Align left" title="Align left">⇤</Btn>
        <Btn on={editor.isActive({ textAlign: "center" })} onClick={() => editor.chain().focus().setTextAlign("center").run()} label="Align centre" title="Align centre">↔</Btn>
        <Btn on={editor.isActive({ textAlign: "right" })} onClick={() => editor.chain().focus().setTextAlign("right").run()} label="Align right" title="Align right">⇥</Btn>
      </Group>

      <Divider />

      <Group>
        <Btn on={editor.isActive("bulletList")} onClick={() => editor.chain().focus().toggleBulletList().run()} label="Bulleted list" title="Bulleted list">•</Btn>
        <Btn on={editor.isActive("orderedList")} onClick={() => editor.chain().focus().toggleOrderedList().run()} label="Numbered list" title="Numbered list">1.</Btn>
        <Btn on={editor.isActive("blockquote")} onClick={() => editor.chain().focus().toggleBlockquote().run()} label="Quote" title="Quote">❝</Btn>
        <Btn on={false} onClick={() => editor.chain().focus().setHorizontalRule().run()} label="Divider" title="Divider">―</Btn>
      </Group>

      <Divider />

      <Group>
        <Btn on={editor.isActive("link")} onClick={() => setLink(editor)} label="Link" title="Link">🔗</Btn>
      </Group>
      </div>

      {extra}
    </div>
  );
}

function setLink(editor: Editor) {
  const existing = editor.getAttributes("link").href as string | undefined;
  const url = window.prompt("Link address", existing ?? "https://");
  if (url === null) return; // cancelled
  if (url.trim() === "") {
    editor.chain().focus().extendMarkRange("link").unsetLink().run();
    return;
  }
  editor.chain().focus().extendMarkRange("link").setLink({ href: url.trim() }).run();
}

function Group({ children }: { children: React.ReactNode }) {
  return <div style={{ display: "flex", gap: 2 }}>{children}</div>;
}

function Divider() {
  return <div style={{ width: 1, background: "var(--line)", margin: "4px 6px" }} />;
}

function Btn({
  on,
  onClick,
  label,
  title,
  children,
}: {
  on: boolean;
  onClick: () => void;
  label: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={on}
      title={title}
      style={{
        minWidth: 32, height: 30, padding: "0 8px", cursor: "pointer",
        fontFamily: "var(--font-sans)", fontSize: 13, lineHeight: 1,
        borderRadius: 7, border: `1px solid ${on ? "var(--ink)" : "transparent"}`,
        background: on ? "var(--ink)" : "transparent",
        color: on ? "var(--paper)" : "var(--soft)",
      }}
    >
      {children}
    </button>
  );
}

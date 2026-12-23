import type { Block } from "@/lib/agreements";

/**
 * A filled-in agreement, as the new joiner reads it and as the editor
 * previews it. Fields show their value; a field with no value is marked so
 * it's obvious something is missing.
 */
export function AgreementDocument({ blocks, company, signer, showFields = false }: {
  blocks: Block[];
  company: { name: string; signatory: string; title: string };
  /** The person's side of the signature block: a drawn image, a typed name, or blank. */
  signer: { name: string; image?: string | null; typed?: string | null; date?: string };
  /** Editor preview: show which words are fields. */
  showFields?: boolean;
}) {
  return (
    <article className="agr-doc">
      {blocks.map((b, i) => {
        const body = b.segments.map((s, j) => {
          if ("text" in s) return <span key={j}>{s.text}</span>;
          if (s.value === null) return <span key={j} className="agr-field agr-missing" title="No value yet">{`{{${s.field}}}`}</span>;
          return showFields ? <span key={j} className="agr-field" title={s.field}>{s.value}</span> : <b key={j} style={{ fontWeight: 600 }}>{s.value}</b>;
        });
        return b.kind === "h1" ? <h1 key={i}>{body}</h1> : b.kind === "h2" ? <h2 key={i}>{body}</h2> : <p key={i}>{body}</p>;
      })}
      <div className="agr-sig-block">
        <div className="agr-sig">
          <span className="agr-sig-typed">{company.signatory || company.name}</span>
          <b>For {company.name}</b>
          {[company.signatory, company.title].filter(Boolean).join(", ")}
        </div>
        <div className="agr-sig">
          {signer.image ? <img src={signer.image} alt={`${signer.name}'s signature`} />
            : signer.typed ? <span className="agr-sig-typed">{signer.typed}</span>
              : <span className="agr-sig-typed" style={{ color: "#CBD5E1" }}>Your signature</span>}
          <b>{signer.name || "Your name"}</b>
          {signer.date ?? ""}
        </div>
      </div>
    </article>
  );
}

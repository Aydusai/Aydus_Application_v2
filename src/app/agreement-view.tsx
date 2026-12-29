import type { Block, Segment } from "@/lib/agreements";

/** Who signs, as shown under the agreement: a drawn/uploaded image, a typed name, or blank. */
export type SignerView = { name: string; title?: string; image?: string | null; typed?: string | null; date?: string };

function Run({ s, showFields }: { s: Segment; showFields: boolean }) {
  let el: React.ReactNode;
  if ("text" in s) el = s.text;
  else if (s.value === null) el = <span className="agr-field agr-missing" title="No value yet">{`{{${s.field}}}`}</span>;
  else el = showFields ? <span className="agr-field" title={s.field}>{s.value}</span> : <b style={{ fontWeight: 600 }}>{s.value}</b>;
  if (s.s) el = <s>{el}</s>;
  if (s.u) el = <u>{el}</u>;
  if (s.i) el = <em>{el}</em>;
  if (s.b) el = <strong>{el}</strong>;
  return <>{el}</>;
}

/**
 * A filled-in agreement, as the new joiner reads it and as the editor
 * previews it. Fields show their value; a field with no value is marked so
 * it's obvious something is missing. Ends with both signatures, each with
 * the date and time it was made.
 */
export function AgreementDocument({ blocks, company, signer, showFields = false }: {
  blocks: Block[];
  company: { name: string; signatory: string; title: string; image?: string | null; typed?: string | null; date?: string };
  /** The person's side of the signature block. */
  signer: SignerView;
  /** Editor preview: show which words are fields. */
  showFields?: boolean;
}) {
  return (
    <article className="agr-doc">
      {blocks.map((b, i) => {
        const body = b.segments.length ? b.segments.map((s, j) => <Run key={j} s={s} showFields={showFields} />) : " ";
        const style = b.align && b.align !== "left" ? { textAlign: b.align } : undefined;
        if (b.kind === "hr") return <hr key={i} />;
        if (b.kind === "h1") return <h1 key={i} style={style}>{body}</h1>;
        if (b.kind === "h2") return <h2 key={i} style={style}>{body}</h2>;
        if (b.kind === "h3") return <h3 key={i} style={style}>{body}</h3>;
        if (b.kind === "li") {
          return (
            <p key={i} className="agr-li" style={{ ...style, paddingLeft: `${(b.depth ?? 1) * 22}px` }}>
              <span className="agr-bullet" aria-hidden={b.bullet === "•"}>{b.bullet}</span>{body}
            </p>
          );
        }
        return <p key={i} style={style}>{body}</p>;
      })}
      <div className="agr-sig-block">
        <div className="agr-sig">
          {company.image ? <img src={company.image} alt={`${company.signatory}'s signature`} />
            : <span className="agr-sig-typed">{company.typed || company.signatory || company.name}</span>}
          <b>For {company.name}</b>
          {[company.signatory, company.title].filter(Boolean).join(", ")}
          {company.date && <span className="agr-sig-when">{company.date}</span>}
        </div>
        <div className="agr-sig">
          {signer.image ? <img src={signer.image} alt={`${signer.name}'s signature`} />
            : signer.typed ? <span className="agr-sig-typed">{signer.typed}</span>
              : <span className="agr-sig-typed" style={{ color: "#CBD5E1" }}>Your signature</span>}
          <b>{signer.name || "Your name"}</b>
          {signer.date && <span className="agr-sig-when">{signer.date}</span>}
        </div>
      </div>
    </article>
  );
}

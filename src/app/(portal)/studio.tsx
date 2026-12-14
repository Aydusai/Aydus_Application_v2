/**
 * The tinted header card every Studio page opens with: the page's name, a
 * line on what it's for, and whatever belongs beside them (tabs, the page's
 * main action). Server-safe - no state - so pages render it directly.
 */
const TINTS = {
  blue: { bg: "var(--studio-blue-tint)", deco: "var(--kb-C9D3FF)" },
  peach: { bg: "var(--studio-peach)", deco: "var(--kb-FFD2BA)" },
  mint: { bg: "var(--studio-mint)", deco: "var(--kb-BFE8D3)" },
} as const;

export function StudioHead({
  title,
  subtitle,
  tint = "blue",
  back,
  children,
}: {
  title: string;
  /** A back arrow before the title: where it goes and what it's called. */
  back?: { href: string; label: string };
  subtitle?: React.ReactNode;
  tint?: keyof typeof TINTS;
  /** Tabs and actions, on the right (below on a phone). */
  children?: React.ReactNode;
}) {
  const t = TINTS[tint];
  return (
    <section className="studio-head" style={{ background: t.bg }}>
      <span aria-hidden="true" className="studio-head-deco" style={{ background: t.deco }} />
      <div style={{ position: "relative", minWidth: 0, display: "flex", alignItems: "center", gap: 14 }}>
        {back && (
          <a href={back.href} aria-label={back.label} title={back.label} className="studio-back">
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
          </a>
        )}
        <div style={{ minWidth: 0 }}>
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
      </div>
      {children && (
        <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>{children}</div>
      )}
    </section>
  );
}

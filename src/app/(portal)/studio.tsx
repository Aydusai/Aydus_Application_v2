/**
 * The tinted header card every Studio page opens with: the page's name, a
 * line on what it's for, and whatever belongs beside them (tabs, the page's
 * main action). Server-safe - no state - so pages render it directly.
 */
const TINTS = {
  blue: { bg: "var(--studio-blue-tint)", deco: "#C9D3FF" },
  peach: { bg: "var(--studio-peach)", deco: "#FFD2BA" },
  mint: { bg: "var(--studio-mint)", deco: "#BFE8D3" },
} as const;

export function StudioHead({
  title,
  subtitle,
  tint = "blue",
  children,
}: {
  title: string;
  subtitle?: React.ReactNode;
  tint?: keyof typeof TINTS;
  /** Tabs and actions, on the right (below on a phone). */
  children?: React.ReactNode;
}) {
  const t = TINTS[tint];
  return (
    <section className="studio-head" style={{ background: t.bg }}>
      <span aria-hidden="true" className="studio-head-deco" style={{ background: t.deco }} />
      <div style={{ position: "relative", minWidth: 0 }}>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {children && (
        <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>{children}</div>
      )}
    </section>
  );
}

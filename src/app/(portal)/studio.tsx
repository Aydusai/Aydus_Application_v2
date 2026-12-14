/**
 * The header every Studio page opens with, as on campaigns.aydus.co: the
 * page's name, a short line under it, and its tabs and main action on the
 * right, over a hairline. Server-safe - no state - so pages render it directly.
 */
type Tint = "blue" | "peach" | "mint";

export function StudioHead({
  title,
  subtitle,
  back,
  children,
}: {
  title: string;
  /** A back arrow before the title: where it goes and what it's called. */
  back?: { href: string; label: string };
  subtitle?: React.ReactNode;
  /** Kept for callers; the header is plain in every theme now. */
  tint?: Tint;
  /** Tabs and actions, on the right (below on a phone). */
  children?: React.ReactNode;
}) {
  return (
    <section className="studio-head">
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

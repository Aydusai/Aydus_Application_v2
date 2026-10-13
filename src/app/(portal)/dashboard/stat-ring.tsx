/** A ring chart card: each segment's share of the total, with the total in the middle. */
export type RingSegment = { label: string; count: number; color: string };

export function StatRingCard({ title, segments, href, empty, tint }: { title: string; segments: RingSegment[]; href?: string; empty: string; tint: string }) {
  const total = segments.reduce((n, s) => n + s.count, 0);
  const r = 46;
  const c = 2 * Math.PI * r;
  let offset = 0;

  return (
    <section style={{ boxSizing: "border-box", borderRadius: 28, background: tint, padding: "24px 26px", display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <h2 style={{ margin: 0, fontFamily: "var(--font-studio-display)", fontWeight: 700, fontSize: 22, letterSpacing: "-0.01em" }}>{title}</h2>
        {href && (
          <a href={href} style={{ display: "inline-flex", alignItems: "center", minHeight: 36, padding: "0 14px", borderRadius: 999, background: "#fff", color: "var(--studio-ink)", textDecoration: "none", fontSize: 14, fontWeight: 600 }}>
            Open
          </a>
        )}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 22, flexWrap: "wrap" }}>
        <svg width="120" height="120" viewBox="0 0 120 120" role="img" aria-label={`${title}: ${total} total`} style={{ flexShrink: 0 }}>
          <circle cx="60" cy="60" r={r} fill="none" stroke="#fff" strokeWidth="16" />
          {total > 0 &&
            segments.map((s) => {
              if (s.count === 0) return null;
              const len = (s.count / total) * c;
              const el = (
                <circle
                  key={s.label}
                  cx="60" cy="60" r={r} fill="none" stroke={s.color} strokeWidth="16"
                  strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset}
                  transform="rotate(-90 60 60)"
                />
              );
              offset += len;
              return el;
            })}
          <text x="60" y="61" textAnchor="middle" style={{ fontSize: 30, fontWeight: 800, fill: "var(--studio-ink)", fontFamily: "var(--font-studio-display)" }}>{total}</text>
          <text x="60" y="80" textAnchor="middle" style={{ fontSize: 10, fontWeight: 700, fill: "#3A3F4F", fontFamily: "var(--font-studio)", letterSpacing: ".1em" }}>TOTAL</text>
        </svg>
        <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: 1, minWidth: 130 }}>
          {total === 0 ? (
            <span style={{ fontSize: 15, color: "#3A3F4F" }}>{empty}</span>
          ) : (
            segments.map((s) => (
              <div key={s.label} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 15 }}>
                <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: "50%", background: s.color, flexShrink: 0 }} />
                <span style={{ flex: 1 }}>{s.label}</span>
                <strong style={{ fontWeight: 700 }}>{s.count}</strong>
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
}

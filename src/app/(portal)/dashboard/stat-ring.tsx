/** A ring chart card: each segment's share of the total, with the total in the middle. */
export type RingSegment = { label: string; count: number; color: string };

export function StatRingCard({ title, segments, href, empty }: { title: string; segments: RingSegment[]; href?: string; empty: string }) {
  const total = segments.reduce((n, s) => n + s.count, 0);
  const r = 46;
  const c = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div className="card" style={{ padding: "22px 22px 24px", display: "flex", flexDirection: "column", gap: 18 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10 }}>
        <div className="faint" style={{ fontSize: 11, letterSpacing: ".16em", textTransform: "uppercase", fontWeight: 700 }}>{title}</div>
        {href && <a href={href} className="link" style={{ fontSize: 12.5 }}>Open</a>}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 24, flexWrap: "wrap" }}>
        <svg width="120" height="120" viewBox="0 0 120 120" role="img" aria-label={`${title}: ${total}`} style={{ flexShrink: 0 }}>
          <circle cx="60" cy="60" r={r} fill="none" stroke="var(--line)" strokeWidth="14" />
          {total > 0 &&
            segments.map((s) => {
              if (s.count === 0) return null;
              const len = (s.count / total) * c;
              const el = (
                <circle
                  key={s.label}
                  cx="60" cy="60" r={r} fill="none" stroke={s.color} strokeWidth="14"
                  strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset}
                  transform="rotate(-90 60 60)"
                />
              );
              offset += len;
              return el;
            })}
          <text x="60" y="58" textAnchor="middle" style={{ fontSize: 26, fontWeight: 700, fill: "var(--ink)", fontFamily: "var(--font-sans)" }}>{total}</text>
          <text x="60" y="76" textAnchor="middle" style={{ fontSize: 10, fill: "var(--soft)", fontFamily: "var(--font-sans)", letterSpacing: ".08em" }}>TOTAL</text>
        </svg>
        <div style={{ display: "flex", flexDirection: "column", gap: 9, flex: 1, minWidth: 140 }}>
          {total === 0 ? (
            <span className="serif muted" style={{ fontSize: 15 }}>{empty}</span>
          ) : (
            segments.map((s) => (
              <div key={s.label} style={{ display: "flex", alignItems: "center", gap: 9, fontSize: 13.5 }}>
                <span style={{ width: 9, height: 9, borderRadius: "50%", background: s.color, flexShrink: 0 }} />
                <span style={{ flex: 1 }}>{s.label}</span>
                <strong style={{ fontWeight: 700 }}>{s.count}</strong>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

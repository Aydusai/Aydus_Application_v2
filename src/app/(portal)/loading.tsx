// Shown instantly while a portal page's server component is fetching, so a
// click gives immediate feedback instead of appearing to hang on the old page.
// The sidebar lives in the layout and stays put; only this main area swaps.
export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading" style={{ maxWidth: 820 }}>
      <div className="sk-line" style={{ height: 34, width: "42%", marginBottom: 18 }} />
      <div className="sk-line" style={{ height: 16, width: "70%", marginBottom: 30 }} />
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {[0, 1, 2].map((i) => (
          <div key={i} className="sk-card" style={{ height: 84 }} />
        ))}
      </div>
    </div>
  );
}

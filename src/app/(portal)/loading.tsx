// Shown instantly while a portal page's server component is fetching, so a
// click gives immediate feedback instead of appearing to hang on the old page.
// The sidebar lives in the layout and stays put; only this main area swaps.
// Drawn in the Studio layout: a tinted header card, then white cards.
export default function Loading() {
  return (
    <div className="studio-page" aria-busy="true" aria-label="Loading" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <section className="studio-head" style={{ background: "var(--studio-blue-tint)", minHeight: 128, alignItems: "center" }}>
        <span aria-hidden="true" className="studio-head-deco" style={{ background: "#C9D3FF" }} />
        <div style={{ position: "relative", flex: "1 1 260px", display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="sk-line sk-on-tint" style={{ height: 34, width: "min(320px, 70%)" }} />
          <div className="sk-line sk-on-tint" style={{ height: 14, width: "min(460px, 90%)" }} />
        </div>
        <div className="sk-line sk-on-tint" style={{ position: "relative", height: 42, width: 150, borderRadius: 999 }} />
      </section>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(260px, 100%), 1fr))", gap: 14 }}>
        {[0, 1, 2].map((i) => (
          <div key={i} className="studio-card" style={{ display: "flex", flexDirection: "column", gap: 12, minHeight: 150 }}>
            <div className="sk-line" style={{ height: 22, width: "45%" }} />
            <div className="sk-line" style={{ height: 13, width: "80%" }} />
            <div className="sk-line" style={{ height: 13, width: "60%" }} />
          </div>
        ))}
      </div>
      <div className="studio-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="sk-line" style={{ height: 22, width: "30%", marginBottom: 6 }} />
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="sk-line" style={{ height: 44, borderRadius: 14 }} />
        ))}
      </div>
    </div>
  );
}

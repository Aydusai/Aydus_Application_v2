// Shown instantly while a portal page's server component is fetching, so a
// click gives immediate feedback instead of appearing to hang on the old page.
// The menu lives in the layout and stays put; only the page sheet swaps.
// Drawn like the pages themselves: a title, a tab line, then quiet rows.
export default function Loading() {
  return (
    <div className="studio-page fl-page" aria-busy="true" aria-label="Loading" style={{ maxWidth: 1110 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16, marginTop: 38 }}>
        <div className="sk-line" style={{ height: 26, width: "min(260px, 60%)" }} />
        <div className="sk-line" style={{ height: 12, width: "min(220px, 50%)" }} />
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 14 }}>
        <div className="sk-line" style={{ height: 12, width: 140 }} />
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <div className="sk-line" style={{ height: 20, width: 20, borderRadius: "50%" }} />
            <div className="sk-line" style={{ height: 14, flex: 1, maxWidth: `${70 - i * 8}%` }} />
            <div className="sk-line" style={{ height: 12, width: 54, marginLeft: "auto" }} />
          </div>
        ))}
      </div>
    </div>
  );
}

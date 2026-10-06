"use client";

export type BoardMode = "goals" | "tasks";

/** The Board page's two halves: Weekly goals | Tasks. Same page, same address. */
export function BoardModeSwitch({ mode, onChange }: { mode: BoardMode; onChange: (m: BoardMode) => void }) {
  const tab = (active: boolean): React.CSSProperties => ({
    fontFamily: "var(--font-sans)", fontSize: 12.5, fontWeight: 600, padding: "8px 16px", border: "none", cursor: "pointer",
    background: active ? "var(--ink)" : "var(--sheet)", color: active ? "var(--paper)" : "var(--soft)",
  });
  return (
    <div style={{ display: "inline-flex", border: "1px solid var(--line)", borderRadius: 9, overflow: "hidden" }}>
      <button type="button" aria-pressed={mode === "goals"} onClick={() => onChange("goals")} style={tab(mode === "goals")}>Weekly goals</button>
      <button type="button" aria-pressed={mode === "tasks"} onClick={() => onChange("tasks")} style={tab(mode === "tasks")}>Tasks</button>
    </div>
  );
}

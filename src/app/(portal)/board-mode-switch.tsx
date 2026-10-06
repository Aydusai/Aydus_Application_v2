"use client";

import Link from "next/link";

/** The Board page's two halves, for the same person: Weekly goals | Tasks. */
export function BoardModeSwitch({ mode, goalsHref, tasksHref }: { mode: "goals" | "tasks"; goalsHref: string; tasksHref: string }) {
  const tab = (active: boolean): React.CSSProperties => ({
    fontFamily: "var(--font-sans)", fontSize: 12.5, fontWeight: 600, padding: "8px 16px", textDecoration: "none",
    background: active ? "var(--ink)" : "var(--sheet)", color: active ? "var(--paper)" : "var(--soft)",
  });
  return (
    <div style={{ display: "inline-flex", border: "1px solid var(--line)", borderRadius: 9, overflow: "hidden" }}>
      <Link href={goalsHref} aria-current={mode === "goals" ? "page" : undefined} style={tab(mode === "goals")}>Weekly goals</Link>
      <Link href={tasksHref} aria-current={mode === "tasks" ? "page" : undefined} style={tab(mode === "tasks")}>Tasks</Link>
    </div>
  );
}

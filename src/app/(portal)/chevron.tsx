/**
 * The one collapse/expand and dropdown arrow used everywhere in the portal -
 * sidebar sections, the Goals table's space and "Completed goals" folds, a
 * Kanban list's status groups, the Creators table's status pills and its
 * Active/Inactive toggle. A plain ▾/▸ character, sized to actually read as a
 * toggle rather than a faint dot - an SVG-drawn chevron was tried here too,
 * but read as too heavy inside a small colored pill; this is the one design
 * every one of those spots settled on.
 *
 * Rotate 0 for pointing down (expanded / open), -90 for pointing right
 * (collapsed / closed) - the one rotation this app actually uses, so every
 * collapse toggle in the codebase should read `rotate={open ? 0 : -90}`.
 */
export function Chevron({
  size = 14,
  color = "currentColor",
  rotate = 0,
}: {
  size?: number;
  color?: string;
  rotate?: number;
}) {
  return (
    <span
      aria-hidden
      style={{
        display: "inline-flex", alignItems: "center", justifyContent: "center",
        fontSize: size, lineHeight: 1, color, flexShrink: 0,
      }}
    >
      {rotate === -90 ? "▸" : "▾"}
    </span>
  );
}

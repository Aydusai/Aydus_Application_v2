/**
 * The one collapse/expand and dropdown arrow used everywhere in the portal —
 * sidebar sections, the Goals table's space and "Completed goals" folds, a
 * Kanban list's status groups, the Creators table's status pills. A drawn
 * triangle reads as a real toggle at a glance; the "▾"/"▸" text characters it
 * replaced rendered at whatever weight and size the surrounding font gave
 * them, which is why they used to look inconsistent from one screen to the
 * next — same nominal size, visibly different actual weight.
 *
 * Rotate 0 for pointing down (expanded / open), -90 for pointing right
 * (collapsed / closed) — that's the one rotation this app actually uses, so
 * every collapse toggle in the codebase should read `rotate={open ? 0 : -90}`.
 */
export function Chevron({
  size = 12,
  color = "currentColor",
  rotate = 0,
}: {
  size?: number;
  color?: string;
  rotate?: number;
}) {
  return (
    <svg
      width={size}
      height={size * 0.6}
      viewBox="0 0 10 6"
      fill="none"
      style={{ transform: `rotate(${rotate}deg)`, flexShrink: 0, transition: "transform .12s ease" }}
    >
      <path d="M1 1L5 5L9 1" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

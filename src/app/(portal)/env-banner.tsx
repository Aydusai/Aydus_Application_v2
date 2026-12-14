/**
 * A fixed pill on non-production copies of the portal, so nobody mistakes the
 * test deployment for team.aydus.co. Renders nothing when the label is unset.
 */
export function EnvBanner() {
  // ENV_LABEL is read at runtime; NEXT_PUBLIC_ENV_LABEL only works if set at build time.
  const label = process.env.ENV_LABEL || process.env.NEXT_PUBLIC_ENV_LABEL;
  if (!label) return null;
  return (
    <div
      role="status"
      style={{
        position: "fixed", left: "50%", bottom: 12, transform: "translateX(-50%)", zIndex: 90,
        background: "var(--kb-B42318)", color: "var(--kf-FFFFFF)", fontSize: 12, fontWeight: 700, letterSpacing: ".06em",
        textTransform: "uppercase", padding: "6px 14px", borderRadius: 999,
        boxShadow: "0 4px 14px rgba(20,22,31,.25)", pointerEvents: "none",
      }}
    >
      {label}
    </div>
  );
}

// Pure pieces for the Access screens (no hooks), safe to use from server pages.
// Styles live in src/app/styles/rd-access.css (classes prefixed "ax-").

const STATUS_TONE: Record<string, string> = {
  DONE: "green", ACTIVE: "green", COMPLETE: "green", ONBOARDED: "green",
  PENDING: "blue", RUNNING: "blue", PROVISIONING: "blue", REVOKING: "blue",
  MANUAL: "amber", WAITING: "amber", AWAITING_APPROVAL: "amber", MANUAL_PENDING: "amber", MANUAL_REVOKE_PENDING: "amber",
  PARTIAL: "orange", FAILED: "red", REVOKE_FAILED: "red", ACCESS_LEFT: "red", REJECTED: "red",
  REVOKED: "grey", SKIPPED: "grey", WAIVED: "grey", CANCELLED: "grey", EXITED: "grey",
  PRE_JOINING: "violet", READY: "teal",
};

export const STATUS_LABEL: Record<string, string> = {
  PENDING: "Pending", RUNNING: "Running", DONE: "Done", MANUAL: "Task open", FAILED: "Failed", SKIPPED: "Skipped",
  WAIVED: "Waived", WAITING: "Waiting on tasks", AWAITING_APPROVAL: "Waiting for approval", REJECTED: "Turned down", COMPLETE: "Complete", PARTIAL: "Partly done", CANCELLED: "Cancelled",
  ACTIVE: "Active", PROVISIONING: "Provisioning", MANUAL_PENDING: "Task open", REVOKING: "Revoking", REVOKED: "Revoked",
  MANUAL_REVOKE_PENDING: "Removal task open", REVOKE_FAILED: "Revoke failed",
  PRE_JOINING: "Pre-joining", READY: "Ready to onboard", ONBOARDED: "Onboarded", ACCESS_LEFT: "Exited, access left", EXITED: "Exited",
};

export function Pill({ tone = "grey", children }: { tone?: string; children: React.ReactNode }) {
  return <span className={`ax-pill t-${tone}`}>{children}</span>;
}

export function StatusPill({ status }: { status: string }) {
  return <Pill tone={STATUS_TONE[status] ?? "grey"}>{STATUS_LABEL[status] ?? status}</Pill>;
}

/** Card title row: violet icon tile, title and sub-line, then any buttons. */
export function CardHead({ icon, title, sub, children }: { icon: React.ReactNode; title: string; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="pg-card-head">
      <span className="pg-ico">{icon}</span>
      <div className="pg-card-titles">
        <h2 className="pg-card-title">{title}</h2>
        {sub != null && <div className="pg-card-sub">{sub}</div>}
      </div>
      {children}
    </div>
  );
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const TZ = "Asia/Kolkata";
function parts(iso: string) {
  const d = new Date(iso);
  const get = (o: Intl.DateTimeFormatOptions) => d.toLocaleString("en-GB", { timeZone: TZ, ...o });
  const year = get({ year: "numeric" });
  const time = d.toLocaleString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit", hour12: true }).replace(/\s/g, "").toLowerCase();
  const nowYear = new Date().toLocaleString("en-GB", { timeZone: TZ, year: "numeric" });
  return { date: `${get({ day: "numeric" })} ${get({ month: "short" })}${year === nowYear ? "" : ` ${year}`}`, time };
}
/** "15 Dec" (with the year when it isn't this year). */
export const fmtDay = (iso: string) => parts(iso).date;
/** "17 Dec, 11:02am". */
export const fmtAt = (iso: string) => { const p = parts(iso); return `${p.date}, ${p.time}`; };
/** "11:04am" when it's the same day as `since`, else the full "17 Dec, 11:04am". */
export const fmtAfter = (iso: string, since: string) => { const a = parts(iso); return a.date === parts(since).date ? a.time : `${a.date}, ${a.time}`; };

const svg = (d: React.ReactNode, size = 16) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
);

export const Icon = {
  people: svg(<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.5 3.4-5 6.5-5s5.7 1.5 6.5 5M16 4.5a3.5 3.5 0 0 1 0 7M18 15c2 .6 3.2 2.2 3.5 5" /></>),
  person: svg(<><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4.5-6 8-6s7 2 8 6" /></>),
  personSm: svg(<><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4.5-6 8-6s7 2 8 6" /></>, 15),
  check: svg(<><circle cx="12" cy="12" r="9" /><path d="m8.5 12.5 2.5 2.5 4.5-5" /></>),
  key: svg(<><circle cx="8" cy="15" r="4" /><path d="m11 12 9-9M17 6l2 2M15 8l2 2" /></>),
  play: svg(<><circle cx="12" cy="12" r="9" /><path d="M10 8.5v7l6-3.5z" /></>),
  grid: svg(<><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>),
  inbox: svg(<path d="M3 13h5l1.5 3h5L16 13h5M5 5h14l2 8v6H3v-6z" />),
  plus: svg(<path d="M12 5v14M5 12h14" />, 15),
  search: svg(<><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>, 14),
  back: svg(<path d="m15 6-6 6 6 6" />, 14),
  eye: svg(<><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>, 15),
  retry: svg(<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" />, 15),
  x: svg(<path d="M6 6l12 12M18 6 6 18" />),
};

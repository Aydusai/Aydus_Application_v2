export type LeaveType = "EL" | "SL" | "ML" | "WFH" | "COMPOFF" | "LEAVE";
export type LeaveStatus = "PENDING" | "APPROVED" | "DENIED" | "CANCELLED";

export const TYPE_LABEL: Record<LeaveType, string> = { EL: "Earned Leave", SL: "Sick Leave", ML: "Menstrual Leave", WFH: "Work from home", COMPOFF: "Comp off", LEAVE: "Leave (earlier Time Off)" };
/**
 * The type to show for a record. Leave copied in from the old Time Off module
 * is counted as Earned Leave once its paid days come off the balance, so it
 * reads as Earned Leave; with no paid days it was unpaid leave.
 */
export function typeLabelOf(r: { type: LeaveType; elDays: number }): string {
  if (r.type !== "LEAVE") return TYPE_LABEL[r.type];
  return r.elDays > 0 ? "Earned Leave" : "Unpaid leave";
}

export const STATUS_LABEL: Record<LeaveStatus, string> = { PENDING: "Pending", APPROVED: "Approved", DENIED: "Denied", CANCELLED: "Cancelled" };

/** "3 Nov 2026" from a YYYY-MM-DD date. */
export function fmtDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
}

/** "3 Nov 2026" from a stored instant, as the team reads it (IST). */
export function fmtInstantDay(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });
}

/** "2 EL + 1 SL + 1 unpaid" once a request has been decided; null before then. */
export function splitLabel(r: { elDays: number; slDays: number; mlDays: number; lopDays: number; creditDays?: number }): string | null {
  const parts = [
    r.creditDays && r.creditDays > 0 ? `+${r.creditDays} Earned Leave credited` : null,
    r.elDays > 0 ? `${r.elDays} EL` : null,
    r.slDays > 0 ? `${r.slDays} SL` : null,
    r.mlDays > 0 ? `${r.mlDays} ML` : null,
    r.lopDays > 0 ? `${r.lopDays} unpaid (LOP)` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" + ") : null;
}

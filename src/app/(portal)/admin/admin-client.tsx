"use client";

import { useMemo, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { DatePicker } from "@/app/(portal)/timeoff/timeoff-client";
import { AccessPicker, AccessChip, TYPE_LABEL, type Access } from "./people-table";
import { createEmployee, updateEmployee, setUserGrant, resetEmployeePasswordAction, deleteEmployeeAction, createInviteAction, revokeInviteAction, type EmployeeInput } from "@/app/actions";

// ==========================================
// 1. AdminNav Component
// ==========================================

export function AdminNav({ userPermissions }: { userPermissions: string[] }) {
  const pathname = usePathname();

  // The Employees tab covers both reading the lists and changing them.
  const canManageUsers = userPermissions.includes("users.manage") || userPermissions.includes("users.view");
  const canManagePermissions = userPermissions.includes("permissions.manage");

  const items = [
    { key: "employees", href: "/admin/employees", label: "Employees", show: canManageUsers },
    { key: "permissions", href: "/admin/permissions", label: "Permissions", show: canManagePermissions },
    // New: who approves whose Leave/WFH requests (see /admin/managers). Same
    // access as the Employees tab - it's a per-person setting, same spirit.
    { key: "managers", href: "/admin/managers", label: "Managers", show: canManageUsers },
    // New: download online clock events as .xlsx (see /admin/attendance).
    { key: "attendance", href: "/admin/attendance", label: "Export attendance", show: canManageUsers },
    // New: the Public Holiday calendar (see /admin/holidays).
    { key: "holidays", href: "/admin/holidays", label: "Public holidays", show: canManageUsers },
    // New: everyone's leave balances, with add/remove days (see /admin/leave-balances).
    { key: "leave-balances", href: "/admin/leave-balances", label: "Leave balances", show: canManageUsers },
  ].filter((i) => i.show);

  let active = "employees";
  if (pathname.startsWith("/admin/permissions")) {
    active = "permissions";
  } else if (pathname.startsWith("/admin/managers")) {
    active = "managers";
  } else if (pathname.startsWith("/admin/attendance")) {
    active = "attendance";
  } else if (pathname.startsWith("/admin/holidays")) {
    active = "holidays";
  } else if (pathname.startsWith("/admin/leave-balances")) {
    active = "leave-balances";
  }

  if (items.length < 2) return null;
  return (
    <nav className="studio-tabs" aria-label="Administration">
      {items.map((i) => (
        <Link key={i.key} href={i.href} aria-current={i.key === active ? "page" : undefined} className={`studio-tab${i.key === active ? " is-active" : ""}`}>
          {i.label}
        </Link>
      ))}
    </nav>
  );
}


// ==========================================
// 2. EmployeeForm Component
// ==========================================

type RoleOption = { id: string; label: string };

export function EmployeeForm({
  roles,
  mode,
  userId,
  initial,
  canGrantAdmin = false,
}: {
  roles: RoleOption[];
  mode: "create" | "edit";
  userId?: string;
  initial?: Partial<EmployeeInput>;
  canAssignRole?: boolean;
  /** Offer Admin / Employee when adding someone (needs Toggle permissions). */
  canGrantAdmin?: boolean;
}) {
  const router = useRouter();
  const [name, setName] = useState(initial?.name ?? "");
  const [email, setEmail] = useState(initial?.email ?? "");
  const [joinDate, setJoinDate] = useState(initial?.joinDate ?? "");
  const [dateOfBirth, setDateOfBirth] = useState(initial?.dateOfBirth ?? "");
  const [status, setStatus] = useState<"ACTIVE" | "EXITED">((initial?.status as "ACTIVE" | "EXITED") ?? "ACTIVE");
  const [exitDate, setExitDate] = useState(initial?.exitDate ?? "");
  // Not editable any more: new people are always employees. An existing
  // external login keeps its type when edited rather than being converted.
  const userType: "EMPLOYEE" | "EXTERNAL" = (initial?.userType as "EMPLOYEE" | "EXTERNAL") ?? "EMPLOYEE";
  const [employmentType, setEmploymentType] = useState(initial?.employmentType ?? "");
  const [personalEmail, setPersonalEmail] = useState(initial?.personalEmail ?? "");
  // OFFICE | REMOTE — set by the admin here, never by the employee. Governs
  // whether the Attendance tab's online clock-in is open to them at all; see
  // src/lib/attendance-leave.ts (canClockInToday).
  const [workMode, setWorkMode] = useState<"OFFICE" | "REMOTE">((initial?.workMode as "OFFICE" | "REMOTE") ?? "OFFICE");
  // "" | FEMALE | MALE — admin-set, same as workMode. Only gates Menstrual
  // Leave eligibility in the leave engine; never shown to or set by the
  // employee themselves.
  const [gender, setGender] = useState<"" | "FEMALE" | "MALE">((initial?.gender as "" | "FEMALE" | "MALE") ?? "");
  const [access, setAccess] = useState<Access>("EMPLOYEE");
  const [error, setError] = useState("");
  const [okMsg, setOkMsg] = useState("");
  const [pending, startT] = useTransition();
  // Remounts the DOB picker after a successful add so its selects clear too.
  const [formKey, setFormKey] = useState(0);

  const isEmployee = userType === "EMPLOYEE";
  const isCreate = mode === "create";

  // Find Employee role ID default
  const defaultRoleId = initial?.roleId ?? roles.find((r) => r.label === "Employee")?.id ?? roles[0]?.id ?? "";

  function submit() {
    setError(""); setOkMsg("");
    if (isEmployee && !employmentType) { setError("Choose an employment type."); return; }
    if (!joinDate) { setError("Choose a join date."); return; }
    if (/@aydus\.co$/i.test(personalEmail.trim())) { setError("Personal email can't be an aydus.co address. Use their own email, like Gmail."); return; }

    const payload: EmployeeInput = {
      name,
      email,
      joinDate,
      dateOfBirth,
      annualEntitlement: 18, // Fixed default 18 annual leaves for everyone
      roleId: defaultRoleId, // Fixed default Employee role
      status: isCreate ? "ACTIVE" : status,
      exitDate: !isCreate && status === "EXITED" ? exitDate : "",
      userType,
      employmentType: employmentType as EmployeeInput["employmentType"],
      personalEmail,
      workMode,
      gender,
      ...(isCreate && isEmployee ? { access } : {}),
    };

    startT(async () => {
      const res = isCreate
        ? await createEmployee(payload)
        : await updateEmployee(userId!, payload);
      if (!res.ok) { setError(res.message || "Couldn't save."); return; }
      if (isCreate) {
        setName(""); setEmail(""); setJoinDate(""); setDateOfBirth("");
        setEmploymentType(""); setPersonalEmail(""); setAccess("EMPLOYEE"); setFormKey((k) => k + 1);
        // Includes the one-time temporary password - share it with the employee.
        setOkMsg(res.message || "Employee added.");
        router.refresh();
      } else {
        setOkMsg("Saved.");
        router.refresh();
      }
    });
  }

  return (
    <div className="card" style={{ padding: "24px 24px" }}>
      {error && <Banner kind="err">{error}</Banner>}
      {okMsg && <Banner kind="ok">{okMsg}</Banner>}

      <div key={formKey} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 22 }}>
        {isEmployee && (
          <Field label="Employment type" required>
            <EmploymentTypeSelect value={employmentType} onChange={setEmploymentType} />
          </Field>
        )}
        <Field label="Full name" required>
          <input style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Doe" />
        </Field>
        <Field label="Work email" required>
          <input style={inputStyle} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="jane@aydus.co" />
        </Field>
        {isEmployee && (
          <Field label="Personal email">
            <input style={inputStyle} value={personalEmail} onChange={(e) => setPersonalEmail(e.target.value)} placeholder="jane@gmail.com" />
          </Field>
        )}
        {isEmployee && (
          <Field label="Date of birth">
            <DobInput value={dateOfBirth} onChange={setDateOfBirth} />
          </Field>
        )}
        <Field label="Join date" required>
          <DatePicker line value={joinDate} onChange={setJoinDate} />
        </Field>
        {/* Everyone starts Active. Status is only changed later, from Edit. */}
        {!isCreate && (
          <Field label="Status">
            <select style={selectStyle} value={status} onChange={(e) => setStatus(e.target.value as "ACTIVE" | "EXITED")}>
              <option value="ACTIVE">Active</option>
              <option value="EXITED">Exited</option>
            </select>
          </Field>
        )}
        {!isCreate && status === "EXITED" && (
          <Field label="Exit date">
            <DatePicker line value={exitDate} onChange={setExitDate} />
          </Field>
        )}
        {/* Admin-only: never shown to, or settable by, the employee themselves. */}
        {!isCreate && isEmployee && (
          <Field label="Attendance work mode">
            <select style={selectStyle} value={workMode} onChange={(e) => setWorkMode(e.target.value as "OFFICE" | "REMOTE")}>
              <option value="OFFICE">In-office</option>
              <option value="REMOTE">Remote (WFH)</option>
            </select>
          </Field>
        )}
        {/* Admin-only. Only gates Menstrual Leave eligibility. */}
        {!isCreate && isEmployee && (
          <Field label="Gender">
            <select style={selectStyle} value={gender} onChange={(e) => setGender(e.target.value as "" | "FEMALE" | "MALE")}>
              <option value="">Not set</option>
              <option value="FEMALE">Female</option>
              <option value="MALE">Male</option>
            </select>
          </Field>
        )}
      </div>

      {isCreate && isEmployee && canGrantAdmin && (
        <div style={{ marginTop: 22 }}>
          <div className="adm-label">Access</div>
          <AccessPicker value={access} onChange={setAccess} />
        </div>
      )}

      <div style={{ marginTop: 24 }}>
        <button className="btn" onClick={submit} disabled={pending}>
          {pending ? "Saving…" : isCreate ? "Add employee" : "Save changes"}
        </button>
      </div>
    </div>
  );
}

function EmploymentTypeSelect({ value, onChange }: { value: string; onChange: (v: EmployeeInput["employmentType"] & string) => void }) {
  return (
    <select style={selectStyle} value={value} onChange={(e) => onChange(e.target.value as EmployeeInput["employmentType"] & string)}>
      <option value="">- Select -</option>
      <option value="FULL_TIME">Full time</option>
      <option value="INTERNSHIP">Internship</option>
      <option value="FREELANCE">Freelance</option>
    </select>
  );
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Day / Month / Year selects rather than the calendar picker: paging a
 * month-at-a-time calendar back thirty years to someone's birthday is miserable.
 * Emits "YYYY-MM-DD" once all three are chosen and form a real date, else "".
 */
export function DobInput({ value, onChange, selectStyle: styleOverride }: { value: string; onChange: (v: string) => void; selectStyle?: React.CSSProperties }) {
  const [y0, m0, d0] = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.split("-") : ["", "", ""];
  const [y, setY] = useState(y0);
  const [m, setM] = useState(m0);
  const [d, setD] = useState(d0);

  const thisYear = new Date().getUTCFullYear();
  const years = useMemo(() => Array.from({ length: 70 }, (_, i) => String(thisYear - 14 - i)), [thisYear]);

  function emit(ny: string, nm: string, nd: string) {
    if (!ny || !nm || !nd) { onChange(""); return; }
    const dt = new Date(Date.UTC(Number(ny), Number(nm) - 1, Number(nd)));
    const real = dt.getUTCMonth() === Number(nm) - 1; // rejects 31 Feb etc.
    onChange(real ? `${ny}-${nm}-${nd}` : "");
  }

  const small: React.CSSProperties = { ...(styleOverride ?? selectStyle), width: "auto", flex: 1, minWidth: 0 };
  return (
    <div style={{ display: "flex", gap: 10 }}>
      <select aria-label="Day" style={small} value={d} onChange={(e) => { setD(e.target.value); emit(y, m, e.target.value); }}>
        <option value="">Day</option>
        {Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, "0")).map((v) => (
          <option key={v} value={v}>{Number(v)}</option>
        ))}
      </select>
      <select aria-label="Month" style={small} value={m} onChange={(e) => { setM(e.target.value); emit(y, e.target.value, d); }}>
        <option value="">Month</option>
        {MONTH_NAMES.map((label, i) => (
          <option key={label} value={String(i + 1).padStart(2, "0")}>{label}</option>
        ))}
      </select>
      <select aria-label="Year" style={small} value={y} onChange={(e) => { setY(e.target.value); emit(e.target.value, m, d); }}>
        <option value="">Year</option>
        {years.map((v) => <option key={v} value={v}>{v}</option>)}
      </select>
    </div>
  );
}

/**
 * "Add a person" as a top-right action rather than a form permanently occupying
 * the page. The list is what you come here to read; adding someone is
 * occasional, and the form is long enough now to be worth tucking away.
 */
export function AddPersonButton({ roles, canGrantAdmin = false }: { roles: RoleOption[]; canGrantAdmin?: boolean }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" className="btn" style={{ padding: "10px 20px", fontSize: 13.5 }} onClick={() => setOpen(true)}>
        Add a person
      </button>

      {open && (
        <div onClick={() => setOpen(false)} style={overlay}>
          <div onClick={(e) => e.stopPropagation()} style={modal}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
              <h3 style={{ fontSize: 19, margin: 0 }}>Add a person</h3>
              <button
                onClick={() => setOpen(false)}
                style={{ background: "none", border: "none", cursor: "pointer", fontSize: 15, color: "var(--soft)" }}
                aria-label="Close"
              >
                ✕
              </button>
            </div>
            {/* The form keeps its own success banner - it carries the one-time
                temporary password, so the modal stays open until dismissed. */}
            <EmployeeForm roles={roles} mode="create" canGrantAdmin={canGrantAdmin} />
          </div>
        </div>
      )}
    </>
  );
}

/**
 * "Invite a person": the admin fixes who the link is for (work email) and how
 * they're employed; the person fills in the rest themselves and picks their
 * own password. The link is shown to copy, and emailed when an address is given.
 */
export function InvitePersonButton({ canGrantAdmin = false }: { canGrantAdmin?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [employmentType, setEmploymentType] = useState("");
  const [sendTo, setSendTo] = useState("");
  const [sendToTouched, setSendToTouched] = useState(false);
  const [access, setAccess] = useState<Access>("EMPLOYEE");
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ url: string; message: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, startT] = useTransition();

  function reset() {
    setEmail(""); setEmploymentType(""); setSendTo(""); setSendToTouched(false); setAccess("EMPLOYEE");
    setError(""); setResult(null); setCopied(false);
  }
  function close() { setOpen(false); reset(); }

  function submit() {
    setError("");
    if (!email.trim()) { setError("Enter the person's work email."); return; }
    if (!employmentType) { setError("Choose an employment type."); return; }
    startT(async () => {
      const res = await createInviteAction({
        email,
        employmentType: employmentType as "FULL_TIME" | "INTERNSHIP" | "FREELANCE",
        sendTo: sendTo.trim(),
        access,
      });
      if (!res.ok || !res.url) { setError(res.message || "Couldn't create the invite."); return; }
      setResult({ url: res.url, message: res.message || "Invite created." });
      router.refresh();
    });
  }

  async function copy() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <>
      <button type="button" className="btn btn-ghost" style={{ padding: "10px 20px", fontSize: 13.5 }} onClick={() => setOpen(true)}>
        Invite a person
      </button>

      {open && (
        <div onClick={close} style={overlay}>
          <div onClick={(e) => e.stopPropagation()} style={{ ...modal, maxWidth: 560 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
              <h3 style={{ fontSize: 19, margin: 0 }}>Invite a person</h3>
              <button onClick={close} style={{ background: "none", border: "none", cursor: "pointer", fontSize: 15, color: "var(--soft)" }} aria-label="Close">✕</button>
            </div>
            <p className="faint" style={{ fontSize: 13, margin: "0 0 20px" }}>
              They get a one-time link, valid for 7 days, to fill in their details and choose a password.
            </p>

            <div className="card" style={{ padding: "24px 24px" }}>
              {error && <Banner kind="err">{error}</Banner>}

              {result ? (
                <div>
                  <Banner kind="ok">{result.message}</Banner>
                  <label style={{ display: "block", fontSize: 11, letterSpacing: ".14em", textTransform: "uppercase", fontWeight: 600, color: "var(--soft)", margin: "0 0 9px" }}>
                    Invite link
                  </label>
                  <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                    <input readOnly value={result.url} onFocus={(e) => e.target.select()}
                      style={{ ...inputStyle, fontFamily: "var(--font-sans)", fontSize: 13 }} />
                    <button type="button" className="btn" style={{ padding: "8px 16px", fontSize: 12.5, whiteSpace: "nowrap" }} onClick={copy}>
                      {copied ? "Copied" : "Copy link"}
                    </button>
                  </div>
                  <p className="faint" style={{ fontSize: 12, margin: "12px 0 0" }}>
                    This is the only time the link is shown. If it's lost, create a new invite; the old one stops working.
                  </p>
                  <div style={{ marginTop: 20 }}>
                    <button type="button" className="btn btn-ghost" style={{ padding: "8px 16px", fontSize: 12.5 }} onClick={reset}>
                      Invite someone else
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 22 }}>
                    <Field label="Work email" required>
                      <input style={inputStyle} value={email} placeholder="jane@aydus.co"
                        onChange={(e) => { setEmail(e.target.value); if (!sendToTouched) setSendTo(e.target.value); }} />
                    </Field>
                    <Field label="Employment type" required>
                      <EmploymentTypeSelect value={employmentType} onChange={setEmploymentType} />
                    </Field>
                    <Field label="Email the invite to">
                      <input style={inputStyle} value={sendTo} placeholder="jane@gmail.com"
                        onChange={(e) => { setSendTo(e.target.value); setSendToTouched(true); }} />
                    </Field>
                  </div>
                  {canGrantAdmin && (
                    <div style={{ marginTop: 20 }}>
                      <div className="adm-label">Access</div>
                      <AccessPicker value={access} onChange={setAccess} />
                    </div>
                  )}
                  <p className="faint" style={{ fontSize: 12, margin: "14px 0 0" }}>
                    Leave &ldquo;Email the invite to&rdquo; blank to just copy the link and send it yourself.
                  </p>
                  <div style={{ marginTop: 22 }}>
                    <button className="btn" onClick={submit} disabled={pending}>
                      {pending ? "Creating…" : sendTo.trim() ? "Create and email invite" : "Create invite link"}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export type PendingInvite = {
  id: string; email: string; employmentType: string; sentTo: string | null;
  createdAt: string; expiresAt: string; expired: boolean; access: Access;
};

/** Invites not yet used or revoked. Links can't be re-shown (only a hash is kept), so the only action is Revoke. */
export function PendingInvites({ invites, typeLabels }: { invites: PendingInvite[]; typeLabels: Record<string, string> }) {
  const router = useRouter();
  const [pending, startT] = useTransition();
  const [busyId, setBusyId] = useState("");
  const [err, setErr] = useState("");

  if (invites.length === 0) return null;

  function revoke(id: string, email: string) {
    if (!confirm(`Revoke the invite for ${email}? The link will stop working.`)) return;
    setErr(""); setBusyId(id);
    startT(async () => {
      const res = await revokeInviteAction(id);
      setBusyId("");
      if (!res.ok) { setErr(res.message || "Couldn't revoke."); return; }
      router.refresh();
    });
  }

  return (
    <section className="studio-card adm-card">
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <h2 className="studio-card-title">Pending invites</h2>
        <span className="studio-count">{invites.length}</span>
      </div>
      {err && <p style={{ color: "var(--err)", fontSize: 13, margin: 0 }}>{err}</p>}
      <div className="adm-scroll">
        <table className="adm-table adm-invites">
          <tbody>
            {invites.map((i) => (
              <tr key={i.id} className="adm-row">
                <td><b style={{ fontWeight: 600 }}>{i.email}</b></td>
                <td><span className={`adm-type ${({ FULL_TIME: "ft", INTERNSHIP: "in", FREELANCE: "fl" } as Record<string, string>)[i.employmentType] ?? ""}`}>{TYPE_LABEL[i.employmentType] ?? typeLabels[i.employmentType] ?? i.employmentType}</span></td>
                <td><AccessChip person={{ id: i.id, access: i.access }} canSet={false} /></td>
                <td className="soft">{i.expired ? <span className="badge">Expired</span> : <>Sent {i.createdAt}{i.sentTo ? ` to ${i.sentTo}` : ""}</>}</td>
                <td className="r">
                  <button type="button" className="adm-ghost" disabled={pending && busyId === i.id} onClick={() => revoke(i.id, i.email)}>
                    {pending && busyId === i.id ? "Revoking…" : "Revoke"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const overlay: React.CSSProperties = {
  position: "fixed", inset: 0, background: "rgba(23,21,15,.4)", animation: "ui-scrim-in .2s ease", zIndex: 60,
  display: "flex", alignItems: "center", justifyContent: "center", padding: 24,
};
const modal: React.CSSProperties = {
  animation: "ui-sheet-in .3s var(--ease-out)",
  background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 16,
  padding: "24px 24px", width: "100%", maxWidth: 720, maxHeight: "88vh", overflowY: "auto",
};

export function ResetPasswordButton({ userId, userEmail }: { userId: string; userEmail: string }) {
  const [temp, setTemp] = useState("");
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  const [pending, startT] = useTransition();

  const handleReset = () => {
    if (!confirm(`Generate a new temporary password for ${userEmail}?\n\nTheir current password keeps working. If they sign in with the temporary one instead, they'll be asked to set a new password.`)) return;
    setErr(""); setTemp(""); setCopied(false);
    startT(async () => {
      const res = await resetEmployeePasswordAction(userId);
      if (!res.ok) { setErr(res.message || "Couldn't reset the password."); return; }
      // Stays on screen until dismissed, so it can be copied and passed on.
      setTemp((res.message || "").replace(/^(Password reset to|Temporary password):\s*/, ""));
    });
  };

  async function copy() {
    try { await navigator.clipboard.writeText(temp); } catch {
      // No clipboard access: select the text so Ctrl/Cmd+C works.
      const el = document.getElementById(`temp-pass-${userId}`);
      if (el) { const r = document.createRange(); r.selectNodeContents(el); const sel = window.getSelection(); sel?.removeAllRanges(); sel?.addRange(r); }
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
      {err && <span className="badge badge-err" style={{ fontSize: 12, textTransform: "none", letterSpacing: 0 }}>{err}</span>}
      {temp && (
        <span className="temp-pass" role="status">
          <span className="temp-pass-label">Temporary password</span>
          <code id={`temp-pass-${userId}`}>{temp}</code>
          <button type="button" onClick={copy} className={copied ? "is-done" : ""} aria-label="Copy password">
            {copied
              ? <svg aria-hidden="true" width="13" height="13" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M2 6l3 3 5-5" /></svg>
              : <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>}
            {copied ? "Copied" : "Copy"}
          </button>
          <button type="button" onClick={() => setTemp("")} aria-label="Dismiss" title="Dismiss" className="temp-pass-x">
            <svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </span>
      )}
      <button type="button" className="btn btn-ghost" onClick={handleReset} disabled={pending}>
        {pending ? "Resetting…" : "Reset password"}
      </button>
    </div>
  );
}

export function DeleteEmployeeButton({ userId, userLabel }: { userId: string; userLabel: string }) {
  const router = useRouter();
  const [pending, startT] = useTransition();
  const [err, setErr] = useState("");

  function remove() {
    if (!confirm(`Delete ${userLabel}? This permanently removes the account and their leave history. This can’t be undone.`)) return;
    startT(async () => {
      const res = await deleteEmployeeAction(userId);
      if (!res.ok) { setErr(res.message || "Couldn’t delete this employee."); return; }
      router.push("/admin/employees");
      router.refresh();
    });
  }

  return (
    <div style={{ marginTop: 26 }}>
      <div style={{ height: 1, background: "var(--line)", margin: "0 0 18px" }} />
      {err && <p style={{ color: "var(--err)", fontSize: 13, margin: "0 0 10px" }}>{err}</p>}
      <button
        type="button"
        onClick={remove}
        disabled={pending}
        style={{ background: "none", border: "1px solid var(--err-ln)", color: "var(--err)", borderRadius: 999, padding: "10px 18px", fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "var(--font-sans)" }}
      >
        {pending ? "Deleting…" : "Delete employee"}
      </button>
      <p className="faint" style={{ fontSize: 12, margin: "10px 0 0" }}>
        Removes the account and their leave history. This can’t be undone.
      </p>
    </div>
  );
}

function Field({ label, required = false, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div>
      <label style={{ display: "block", fontSize: 11, letterSpacing: ".14em", textTransform: "uppercase", fontWeight: 600, color: "var(--soft)", margin: "0 0 9px" }}>
        {label}
        {required && <span aria-hidden="true" style={{ color: "var(--studio-red, #D9362B)", marginLeft: 3 }}>*</span>}
        {required && <span className="sr-only"> (required)</span>}
      </label>
      {children}
    </div>
  );
}

function Banner({ kind, children }: { kind: "err" | "ok"; children: React.ReactNode }) {
  return (
    <div
      className={kind === "err" ? "badge-err" : "badge-ok"}
      style={{ display: "block", padding: "10px 14px", borderRadius: 10, fontSize: 13.5, marginBottom: 18, textTransform: "none", letterSpacing: 0, fontWeight: 400 }}
    >
      {children}
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  width: "100%", fontFamily: "var(--font-serif)", fontSize: 18, color: "var(--ink)",
  background: "transparent", border: 0, borderBottom: "1px solid var(--line)",
  padding: "6px 2px 11px", outline: "none",
};
const selectStyle: React.CSSProperties = { ...inputStyle, fontFamily: "var(--font-sans)", fontSize: 15 };


// ==========================================
// 3. PermissionMatrix Component (Per-Employee)
// ==========================================

export type MatrixEmployee = { id: string; name: string | null; email: string };
export type MatrixPerm = { key: string; label: string; description?: string | null; category: string };

export function PermissionMatrix({
  employees,
  permissions,
  grants,
  single = false,
}: {
  employees: MatrixEmployee[];
  permissions: MatrixPerm[];
  grants: Record<string, string[]>; // userId -> array of permission keys
  /** One person's page: just their switches, no people list or name card. */
  single?: boolean;
}) {
  const [state, setState] = useState<Record<string, Set<string>>>(() => {
    const s: Record<string, Set<string>> = {};
    for (const emp of employees) s[emp.id] = new Set(grants[emp.id] ?? []);
    return s;
  });
  const [pending, startT] = useTransition();
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState(employees[0]?.id ?? "");
  const [query, setQuery] = useState("");
  const selected = employees.find((e) => e.id === selectedId) ?? employees[0];
  const q = query.trim().toLowerCase();
  const shownPeople = q ? employees.filter((e) => `${e.name ?? ""} ${e.email}`.toLowerCase().includes(q)) : employees;

  const byCategory = useMemo(() => {
    const map = new Map<string, MatrixPerm[]>();
    for (const p of permissions) {
      if (!map.has(p.category)) map.set(p.category, []);
      map.get(p.category)!.push(p);
    }
    return [...map.entries()];
  }, [permissions]);

  function has(userId: string, key: string) {
    return state[userId]?.has(key) ?? false;
  }

  function toggle(userId: string, key: string) {
    if (pending) return;
    const enabled = !has(userId, key);
    setError("");

    setState((prev) => {
      const next = { ...prev, [userId]: new Set(prev[userId]) };
      if (enabled) next[userId].add(key);
      else next[userId].delete(key);
      return next;
    });

    startT(async () => {
      const res = await setUserGrant(userId, key, enabled);
      if (!res.ok) {
        setState((prev) => {
          const next = { ...prev, [userId]: new Set(prev[userId]) };
          if (enabled) next[userId].delete(key);
          else next[userId].add(key);
          return next;
        });
        setError(res.message || "Couldn't save that change.");
      }
    });
  }

  if (employees.length === 0) {
    return (
      <div className="studio-card" style={{ padding: "36px 24px", textAlign: "center" }}>
        <p style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>
          No employees added yet.
        </p>
        <p className="faint" style={{ fontSize: 13, marginTop: 8 }}>
          Add employees in the Employees tab to customize feature permissions per employee.
        </p>
      </div>
    );
  }

  const nameOf = (e: MatrixEmployee) => e.name?.trim() || e.email.split("@")[0];
  const initialsOf = (e: MatrixEmployee) => nameOf(e).split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("");
  const TINTS = [
    { bg: "var(--studio-peach)", fg: "#8A3A0E" },
    { bg: "var(--studio-mint)", fg: "var(--studio-mint-ink)" },
    { bg: "var(--studio-blue-tint)", fg: "var(--studio-blue-ink)" },
  ];
  const tintOf = (e: MatrixEmployee) => TINTS[[...e.id].reduce((n, c) => n + c.charCodeAt(0), 0) % TINTS.length];
  const onCount = (id: string) => permissions.filter((p) => has(id, p.key)).length;

  return (
    <div>
      {error && (
        <div className="badge-err" style={{ display: "block", padding: "10px 14px", borderRadius: 12, fontSize: 13.5, margin: "0 0 14px", textTransform: "none", letterSpacing: 0, fontWeight: 400 }}>
          {error}
        </div>
      )}

      <div className={single ? undefined : "perm-layout"}>
        {/* Everyone, on the left: pick a person to edit. */}
        {!single && <aside className="studio-card perm-people" style={{ padding: 12 }}>
          <div style={{ position: "relative", marginBottom: 8 }}>
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ position: "absolute", left: 13, top: "50%", transform: "translateY(-50%)", color: "var(--faint)" }}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input autoComplete="off" autoCorrect="off" spellCheck={false} data-1p-ignore data-lpignore="true" className="studio-input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search people" aria-label="Search people" style={{ paddingLeft: 36, borderRadius: 999 }} />
          </div>
          <div className="studio-scroll perm-people-list" role="listbox" aria-label="People">
            {shownPeople.length === 0 && <div className="faint" style={{ fontSize: 13.5, padding: "12px 10px" }}>No one matches.</div>}
            {shownPeople.map((emp) => {
              const on = emp.id === selected?.id;
              const t = tintOf(emp);
              return (
                <button
                  key={emp.id}
                  type="button"
                  role="option"
                  aria-selected={on}
                  onClick={() => setSelectedId(emp.id)}
                  style={{ display: "flex", alignItems: "center", gap: 11, width: "100%", padding: "9px 10px", border: 0, borderRadius: 14, cursor: "pointer", textAlign: "left", fontFamily: "inherit", background: on ? "var(--studio-ink)" : "transparent", color: on ? "#fff" : "var(--ink)" }}
                >
                  <span aria-hidden="true" style={{ width: 34, height: 34, borderRadius: "50%", flexShrink: 0, background: t.bg, color: t.fg, display: "grid", placeItems: "center", fontSize: 12, fontWeight: 700 }}>{initialsOf(emp)}</span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: "block", fontSize: 14.5, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{nameOf(emp)}</span>
                    <span style={{ display: "block", fontSize: 12.5, opacity: 0.7, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{emp.email}</span>
                  </span>
                  <span style={{ flexShrink: 0, fontSize: 12, fontWeight: 700, minWidth: 24, height: 22, padding: "0 7px", borderRadius: 999, display: "inline-flex", alignItems: "center", justifyContent: "center", background: on ? "rgba(255,255,255,.18)" : "var(--studio-ground)", color: on ? "#fff" : "var(--soft)" }}>{onCount(emp.id)}</span>
                </button>
              );
            })}
          </div>
        </aside>}

        {selected && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
            {!single && <div className="studio-card" style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
              <span aria-hidden="true" style={{ width: 52, height: 52, borderRadius: "50%", flexShrink: 0, background: tintOf(selected).bg, color: tintOf(selected).fg, display: "grid", placeItems: "center", fontSize: 17, fontWeight: 700 }}>{initialsOf(selected)}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: "var(--font-studio-display)", fontSize: 22, fontWeight: 700, letterSpacing: "-0.01em", overflowWrap: "anywhere" }}>{nameOf(selected)}</div>
                <div className="faint" style={{ fontSize: 14, overflowWrap: "anywhere" }}>{selected.email}</div>
              </div>
              <span style={{ display: "inline-flex", alignItems: "center", height: 32, padding: "0 14px", borderRadius: 999, background: "var(--studio-blue-tint)", color: "var(--studio-blue-ink)", fontSize: 13.5, fontWeight: 700 }}>
                {onCount(selected.id)} of {permissions.length} on
              </span>
            </div>}

            {byCategory.map(([category, perms]) => (
              <section key={category} className="studio-card" style={{ padding: "16px 22px 6px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
                  <h2 className="studio-card-title" style={{ fontSize: 18 }}>{category}</h2>
                  <span className="studio-count">{perms.filter((p) => has(selected.id, p.key)).length}/{perms.length}</span>
                </div>
                {perms.map((p, i) => (
                  <label key={p.key} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 18, padding: "13px 0", borderTop: i ? "1px solid var(--line)" : "none", cursor: "pointer" }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 15, fontWeight: 600 }}>{p.label}</div>
                      {p.description && <div className="faint" style={{ fontSize: 13.5, marginTop: 3, lineHeight: 1.5, maxWidth: "70ch" }}>{p.description}</div>}
                    </div>
                    <Toggle on={has(selected.id, p.key)} onClick={() => toggle(selected.id, p.key)} />
                  </label>
                ))}
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Toggle({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={onClick}
      title={on ? "Enabled for employee" : "Disabled for employee"}
      style={{
        width: 44, height: 26, flexShrink: 0, borderRadius: 999, border: 0,
        background: on ? "var(--studio-blue)" : "#D9DCE5",
        position: "relative", cursor: "pointer",
        transition: "background .15s", verticalAlign: "middle",
      }}
    >
      <span
        style={{
          position: "absolute", top: 3, left: on ? 21 : 3, width: 20, height: 20, borderRadius: "50%",
          background: "#fff", boxShadow: "0 1px 3px rgba(20,22,31,.25)", transition: "left .15s",
        }}
      />
    </button>
  );
}

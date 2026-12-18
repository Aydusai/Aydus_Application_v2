"use client";

import { useMemo, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { DatePicker } from "@/app/(portal)/timeoff/timeoff-client";
import { AccessPicker, AccessChip, TYPE_LABEL, type Access } from "./people-table";
import { createEmployee, updateEmployee, setUserGrant, resetEmployeePasswordAction, deleteEmployeeAction, createInviteAction, revokeInviteAction, createOnboardingInviteAction, revokeOnboardingInviteAction, type EmployeeInput } from "@/app/actions";

// ==========================================
// 1. AdminNav Component
// ==========================================

export function AdminNav({ userPermissions }: { userPermissions: string[] }) {
  const pathname = usePathname();

  // The Employees tab covers both reading the lists and changing them.
  const canManageUsers = userPermissions.includes("users.manage") || userPermissions.includes("users.view");
  const canManagePermissions = userPermissions.includes("permissions.manage");

  // Permissions live on each person's page now (/admin/permissions only
  // redirects to Employees), so there's no separate tab for them.
  const items = [
    { key: "employees", href: "/admin/employees", label: "Employees", show: canManageUsers || canManagePermissions },
    // New: who approves whose Leave/WFH requests (see /admin/managers). Same
    // access as the Employees tab - it's a per-person setting, same spirit.
    { key: "managers", href: "/admin/managers", label: "Managers", show: canManageUsers },
    // Joining forms people sent in, waiting for someone to press Onboard.
    { key: "requests", href: "/admin/requests", label: "Requests", show: userPermissions.includes("users.manage") },
    // Public holidays moved to the Attendance page (Holidays, top right).
  ].filter((i) => i.show);

  let active = "employees";
  if (pathname.startsWith("/admin/managers")) {
    active = "managers";
  } else if (pathname.startsWith("/admin/requests")) {
    active = "requests";
  }

  if (items.length < 2) return null;
  return (
    <nav className="fl-tabs ops-adm-tabs" aria-label="Administration">
      {items.map((i) => (
        <Link key={i.key} href={i.href} aria-current={i.key === active ? "page" : undefined}>
          {i.label}
        </Link>
      ))}
    </nav>
  );
}

/**
 * Every Administration page opens the same way: the title, a line on what
 * this tab is for, the tab's actions on the right, and the tabs underneath.
 */
export function AdminHead({
  sub, userPermissions, title = "Administration", back, children,
}: {
  sub?: React.ReactNode;
  userPermissions: string[];
  title?: string;
  back?: { href: string; label: string };
  children?: React.ReactNode;
}) {
  return (
    <header className="ops-adm-head">
      <div className="fl-head" style={{ alignItems: "flex-start", gap: 16 }}>
        <div style={{ flex: 1, minWidth: "min(260px, 100%)" }}>
          {back && (
            <Link href={back.href} className="ops-back" style={{ marginBottom: 6 }}>
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
              {back.label}
            </Link>
          )}
          <h1 className="fl-title" style={{ overflowWrap: "anywhere" }}>{title}</h1>
          {sub && <p className="fl-sub" style={{ fontSize: 12.5, overflowWrap: "anywhere" }}>{sub}</p>}
        </div>
        {children && <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>{children}</div>}
      </div>
      {!back && <AdminNav userPermissions={userPermissions} />}
    </header>
  );
}


// ==========================================
// 2. EmployeeForm Component
// ==========================================

type RoleOption = { id: string; label: string };

const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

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
    if (name.trim().length < 2) { setError("Enter their full name."); return; }
    if (!EMAIL_OK.test(email.trim())) { setError("Enter a valid work email, like jane@aydus.co."); return; }
    if (isCreate && isEmployee && !/@aydus\.co$/i.test(email.trim())) { setError("Work email must be an @aydus.co address."); return; }
    if (personalEmail.trim() && !EMAIL_OK.test(personalEmail.trim())) { setError("That personal email doesn't look right."); return; }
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
    <div>
      {error && <Banner kind="err">{error}</Banner>}
      {okMsg && <Banner kind="ok">{okMsg}</Banner>}

      <div key={formKey} className="ops-form-grid">
        {isEmployee && (
          <Field label="Employment type" required>
            <EmploymentTypeSelect value={employmentType} onChange={setEmploymentType} />
          </Field>
        )}
        <Field label="Full name" required>
          <input className="fl-input" value={name} onChange={(e) => setName(e.target.value.replace(/[^A-Za-z .'-]/g, "").replace(/\s{2,}/g, " ").slice(0, 80))} placeholder="Jane Doe" autoComplete="off" />
        </Field>
        <Field label="Work email" required>
          <input className="fl-input" type="email" value={email} onChange={(e) => setEmail(e.target.value.replace(/\s/g, "").toLowerCase())} placeholder="jane@aydus.co" autoComplete="off" />
        </Field>
        {isEmployee && (
          <Field label="Personal email">
            <input className="fl-input" type="email" value={personalEmail} onChange={(e) => setPersonalEmail(e.target.value.replace(/\s/g, "").toLowerCase())} placeholder="jane@gmail.com" autoComplete="off" />
          </Field>
        )}
        {isEmployee && (
          <Field label="Date of birth">
            <DobInput value={dateOfBirth} onChange={setDateOfBirth} />
          </Field>
        )}
        <Field label="Join date" required>
          <DatePicker value={joinDate} onChange={setJoinDate} />
        </Field>
        {/* Everyone starts Active. Status is only changed later, from Edit. */}
        {!isCreate && (
          <Field label="Status">
            <select className="fl-input" value={status} onChange={(e) => setStatus(e.target.value as "ACTIVE" | "EXITED")}>
              <option value="ACTIVE">Active</option>
              <option value="EXITED">Exited</option>
            </select>
          </Field>
        )}
        {!isCreate && status === "EXITED" && (
          <Field label="Exit date">
            <DatePicker value={exitDate} onChange={setExitDate} />
          </Field>
        )}
        {/* Admin-only: never shown to, or settable by, the employee themselves. */}
        {!isCreate && isEmployee && (
          <Field label="Attendance work mode">
            <select className="fl-input" value={workMode} onChange={(e) => setWorkMode(e.target.value as "OFFICE" | "REMOTE")}>
              <option value="OFFICE">In-office</option>
              <option value="REMOTE">Remote (WFH)</option>
            </select>
          </Field>
        )}
        {/* Admin-only. Only gates Menstrual Leave eligibility. */}
        {!isCreate && isEmployee && (
          <Field label="Gender">
            <select className="fl-input" value={gender} onChange={(e) => setGender(e.target.value as "" | "FEMALE" | "MALE")}>
              <option value="">Not set</option>
              <option value="FEMALE">Female</option>
              <option value="MALE">Male</option>
            </select>
          </Field>
        )}
      </div>

      {isCreate && isEmployee && canGrantAdmin && (
        <div style={{ marginTop: 18 }}>
          <div className="ops-label">Access</div>
          <AccessPicker value={access} onChange={setAccess} />
        </div>
      )}

      <div style={{ marginTop: 22, display: "flex", justifyContent: isCreate ? "flex-end" : "flex-start" }}>
        <button type="button" className="fl-btn" onClick={submit} disabled={pending}>
          {pending ? "Saving…" : isCreate ? "Add employee" : "Save changes"}
        </button>
      </div>
    </div>
  );
}

function EmploymentTypeSelect({ value, onChange }: { value: string; onChange: (v: EmployeeInput["employmentType"] & string) => void }) {
  return (
    <select className="fl-input" value={value} onChange={(e) => onChange(e.target.value as EmployeeInput["employmentType"] & string)}>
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

  // With no override, the selects take the Flow input look from .ops-dob.
  const small: React.CSSProperties | undefined = styleOverride ? { ...styleOverride, width: "auto", flex: 1, minWidth: 0 } : undefined;
  const cls = styleOverride ? undefined : "fl-input";
  return (
    <div className="ops-dob">
      <select aria-label="Day" className={cls} style={small} value={d} onChange={(e) => { setD(e.target.value); emit(y, m, e.target.value); }}>
        <option value="">Day</option>
        {Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, "0")).map((v) => (
          <option key={v} value={v}>{Number(v)}</option>
        ))}
      </select>
      <select aria-label="Month" className={cls} style={small} value={m} onChange={(e) => { setM(e.target.value); emit(y, e.target.value, d); }}>
        <option value="">Month</option>
        {MONTH_NAMES.map((label, i) => (
          <option key={label} value={String(i + 1).padStart(2, "0")}>{label}</option>
        ))}
      </select>
      <select aria-label="Year" className={cls} style={small} value={y} onChange={(e) => { setY(e.target.value); emit(e.target.value, m, d); }}>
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
  const [mode, setMode] = useState<"fill" | "link">("fill");
  const close = () => { setOpen(false); setMode("fill"); };

  return (
    <>
      <button type="button" className="fl-btn" onClick={() => setOpen(true)}>
        Add a person
      </button>

      {open && (
        <div onClick={close} className="ops-scrim">
          <div role="dialog" aria-modal="true" aria-labelledby="dlg-add-person" onClick={(e) => e.stopPropagation()} className="ops-dialog wide">
            <div className="ops-dialog-head">
              <h3 id="dlg-add-person">Add a person</h3>
              <button type="button" className="ops-x" onClick={close} aria-label="Close">{X_ICON}</button>
            </div>
            {/* Two ways in: HR fills the details now, or sends the new hire a
                link to fill them (with KYC) themselves. */}
            <div role="tablist" aria-label="How to add them" style={{ display: "inline-flex", gap: 4, padding: 4, borderRadius: 10, background: "var(--t-fill)", margin: "2px 0 18px" }}>
              {([["fill", "I'll fill in their details"], ["link", "Send them a link to fill"]] as const).map(([m, label]) => (
                <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)}
                  style={{ border: 0, cursor: "pointer", padding: "7px 14px", borderRadius: 7, fontSize: 13, fontWeight: 600, fontFamily: "inherit",
                    background: mode === m ? "var(--t-card)" : "transparent", color: mode === m ? "var(--t-ink)" : "var(--t-soft)",
                    boxShadow: mode === m ? "0 1px 2px rgba(0,0,0,.1)" : "none" }}>
                  {label}
                </button>
              ))}
            </div>
            {/* The form keeps its own success banner - it carries the one-time
                temporary password, so the modal stays open until dismissed. */}
            {mode === "fill"
              ? <EmployeeForm roles={roles} mode="create" canGrantAdmin={canGrantAdmin} />
              : <IntakeLinkPanel onCancel={close} />}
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
      <button type="button" className="fl-btn ghost" onClick={() => setOpen(true)}>
        Invite a person
      </button>

      {open && (
        <div onClick={close} className="ops-scrim">
          <div role="dialog" aria-modal="true" aria-labelledby="dlg-invite" onClick={(e) => e.stopPropagation()} className="ops-dialog wide" style={{ maxWidth: 560 }}>
            <div className="ops-dialog-head" style={{ marginBottom: 4 }}>
              <h3 id="dlg-invite">Invite a person</h3>
              <button type="button" className="ops-x" onClick={close} aria-label="Close">{X_ICON}</button>
            </div>
            <p style={{ fontSize: 12.5, color: "var(--kf-8A867F)", margin: "0 0 18px" }}>
              They get a one-time link, valid for 7 days, to fill in their details and choose a password.
            </p>

            <div>
              {error && <Banner kind="err">{error}</Banner>}

              {result ? (
                <div>
                  <Banner kind="ok">{result.message}</Banner>
                  <label className="ops-label" htmlFor="invite-link">Invite link</label>
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <input id="invite-link" readOnly value={result.url} onFocus={(e) => e.target.select()}
                      className="fl-input" style={{ fontSize: 13 }} />
                    <button type="button" className="fl-btn" onClick={copy}>
                      {copied ? "Copied" : "Copy link"}
                    </button>
                  </div>
                  <p className="ops-note" style={{ marginTop: 10 }}>
                    This is the only time the link is shown. If it's lost, create a new invite; the old one stops working.
                  </p>
                  <div style={{ marginTop: 20 }}>
                    <button type="button" className="fl-btn ghost" onClick={reset}>
                      Invite someone else
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="ops-form-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(200px, 100%), 1fr))" }}>
                    <Field label="Work email" required>
                      <input className="fl-input" value={email} placeholder="jane@aydus.co"
                        onChange={(e) => { setEmail(e.target.value); if (!sendToTouched) setSendTo(e.target.value); }} />
                    </Field>
                    <Field label="Employment type" required>
                      <EmploymentTypeSelect value={employmentType} onChange={setEmploymentType} />
                    </Field>
                    <Field label="Email the invite to">
                      <input className="fl-input" value={sendTo} placeholder="jane@gmail.com"
                        onChange={(e) => { setSendTo(e.target.value); setSendToTouched(true); }} />
                    </Field>
                  </div>
                  {canGrantAdmin && (
                    <div style={{ marginTop: 18 }}>
                      <div className="ops-label">Access</div>
                      <AccessPicker value={access} onChange={setAccess} />
                    </div>
                  )}
                  <p className="ops-note" style={{ marginTop: 14 }}>
                    Leave &ldquo;Email the invite to&rdquo; blank to just copy the link and send it yourself.
                  </p>
                  <div className="ops-dialog-foot" style={{ marginTop: 22 }}>
                    <button type="button" className="fl-btn ghost" onClick={close} disabled={pending}>Cancel</button>
                    <button type="button" className="fl-btn" onClick={submit} disabled={pending}>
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
    <section aria-labelledby="inv-h">
      <div className="ops-sec-head">
        <h2 id="inv-h" className="fl-h">Pending invites</h2>
        <span className="n">{invites.length}</span>
      </div>
      {err && <p className="fl-error" style={{ margin: "0 0 6px" }}>{err}</p>}
      {invites.map((i) => (
        <div key={i.id} className="ops-invite">
          <span className="who">
            <b>{i.email}</b>
            <span>{TYPE_LABEL[i.employmentType] ?? typeLabels[i.employmentType] ?? i.employmentType}</span>
          </span>
          <AccessChip person={{ id: i.id, access: i.access }} canSet={false} />
          <span className="sent">
            {i.expired ? <span className="fl-chip">Expired</span> : <>Sent {i.createdAt}{i.sentTo ? ` to ${i.sentTo}` : ""}</>}
          </span>
          <button type="button" className="ops-small-btn" disabled={pending && busyId === i.id} onClick={() => revoke(i.id, i.email)}>
            {pending && busyId === i.id ? "Revoking…" : "Revoke"}
          </button>
        </div>
      ))}
    </section>
  );
}

const X_ICON = <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18M6 6l12 12" /></svg>;

/**
 * "New hire intake link": unlike Invite a person, HR doesn't know the work
 * email yet (there's no Google account to put it in) - just the employment
 * type. The candidate's own submission generates the work email and feeds
 * Access provisioning, which is where Google account creation happens.
 */
function IntakeLinkPanel({ onCancel }: { onCancel: () => void }) {
  const router = useRouter();
  const [employmentType, setEmploymentType] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ url: string; message: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, startT] = useTransition();

  function reset() {
    setEmploymentType(""); setError(""); setResult(null); setCopied(false);
  }

  function submit() {
    setError("");
    if (!employmentType) { setError("Choose an employment type."); return; }
    startT(async () => {
      const res = await createOnboardingInviteAction({ employmentType: employmentType as "FULL_TIME" | "INTERNSHIP" | "FREELANCE" });
      if (!res.ok || !res.url) { setError(res.message || "Couldn't create the link."); return; }
      setResult({ url: res.url, message: res.message || "Link created." });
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
            <p style={{ fontSize: 12.5, color: "var(--kf-8A867F)", margin: "0 0 18px" }}>
              They fill in their own details, KYC and bank details. HR gets an email at talent@aydus.co when they submit.
            </p>

            <div>
              {error && <Banner kind="err">{error}</Banner>}

              {result ? (
                <div>
                  <Banner kind="ok">{result.message}</Banner>
                  <label className="ops-label" htmlFor="intake-link">Joining link</label>
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <input id="intake-link" readOnly value={result.url} onFocus={(e) => e.target.select()}
                      className="fl-input" style={{ fontSize: 13 }} />
                    <button type="button" className="fl-btn" onClick={copy}>
                      {copied ? "Copied" : "Copy link"}
                    </button>
                  </div>
                  <p className="ops-note" style={{ marginTop: 10 }}>
                    This is the only time the link is shown. If it's lost, create a new one; the old one stops working.
                  </p>
                  <div style={{ marginTop: 20 }}>
                    <button type="button" className="fl-btn ghost" onClick={reset}>
                      Create another
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <Field label="Employment type" required>
                    <EmploymentTypeSelect value={employmentType} onChange={setEmploymentType} />
                  </Field>
                  <div className="ops-dialog-foot" style={{ marginTop: 22 }}>
                    <button type="button" className="fl-btn ghost" onClick={onCancel} disabled={pending}>Cancel</button>
                    <button type="button" className="fl-btn" onClick={submit} disabled={pending}>
                      {pending ? "Creating…" : "Create link"}
                    </button>
                  </div>
                </>
              )}
            </div>
    </>
  );
}

export type PendingOnboardingInvite = {
  id: string; employmentType: string; createdAt: string; expiresAt: string; expired: boolean;
};

/** Intake links not yet used or revoked. Links can't be re-shown (only a hash is kept), so the only action is Revoke. */
export function PendingOnboardingInvites({ invites, typeLabels }: { invites: PendingOnboardingInvite[]; typeLabels: Record<string, string> }) {
  const router = useRouter();
  const [pending, startT] = useTransition();
  const [busyId, setBusyId] = useState("");
  const [err, setErr] = useState("");

  if (invites.length === 0) return null;

  function revoke(id: string) {
    if (!confirm("Revoke this intake link? The link will stop working.")) return;
    setErr(""); setBusyId(id);
    startT(async () => {
      const res = await revokeOnboardingInviteAction(id);
      setBusyId("");
      if (!res.ok) { setErr(res.message || "Couldn't revoke."); return; }
      router.refresh();
    });
  }

  return (
    <section aria-labelledby="intake-h">
      <div className="ops-sec-head">
        <h2 id="intake-h" className="fl-h">Pending intake links</h2>
        <span className="n">{invites.length}</span>
      </div>
      {err && <p className="fl-error" style={{ margin: "0 0 6px" }}>{err}</p>}
      {invites.map((i) => (
        <div key={i.id} className="ops-invite">
          <span className="who">
            <b>{TYPE_LABEL[i.employmentType] ?? typeLabels[i.employmentType] ?? i.employmentType}</b>
            <span>Intake link</span>
          </span>
          <span className="sent">
            {i.expired ? <span className="fl-chip">Expired</span> : <>Created {i.createdAt}</>}
          </span>
          <button type="button" className="ops-small-btn" disabled={pending && busyId === i.id} onClick={() => revoke(i.id)}>
            {pending && busyId === i.id ? "Revoking…" : "Revoke"}
          </button>
        </div>
      ))}
    </section>
  );
}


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
      {err && <span className="fl-error">{err}</span>}
      {temp && (
        <span className="ops-temp" role="status">
          <span>Temporary password</span>
          <code id={`temp-pass-${userId}`}>{temp}</code>
          <button type="button" onClick={copy} className="fl-btn sm" aria-label="Copy password">
            {copied
              ? <svg aria-hidden="true" width="13" height="13" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M2 6l3 3 5-5" /></svg>
              : <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>}
            {copied ? "Copied" : "Copy"}
          </button>
          <button type="button" onClick={() => setTemp("")} aria-label="Dismiss" title="Dismiss" className="ops-dots">
            <svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </span>
      )}
      <button type="button" className="fl-btn ghost" onClick={handleReset} disabled={pending}>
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
    <div style={{ marginTop: 26, paddingTop: 18, borderTop: "1px solid var(--kl-ECEAE6)" }}>
      {err && <p className="fl-error" style={{ margin: "0 0 10px" }}>{err}</p>}
      <button type="button" className="fl-btn danger" onClick={remove} disabled={pending}>
        {pending ? "Deleting…" : "Delete employee"}
      </button>
      <p className="ops-note" style={{ marginTop: 10 }}>
        Removes the account and their leave history. This can’t be undone.
      </p>
    </div>
  );
}

function Field({ label, required = false, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div style={{ minWidth: 0 }}>
      <label className="ops-label">
        {label}
        {required && <span aria-hidden="true" className="req">*</span>}
        {required && <span className="sr-only"> (required)</span>}
      </label>
      {children}
    </div>
  );
}

function Banner({ kind, children }: { kind: "err" | "ok"; children: React.ReactNode }) {
  return (
    <div className={`ops-alert${kind === "ok" ? " ok" : ""}`} role={kind === "err" ? "alert" : "status"} style={{ marginBottom: 16, overflowWrap: "anywhere" }}>
      {children}
    </div>
  );
}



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
      <div className="fl-empty">
        <p style={{ fontWeight: 600, color: "var(--kf-1C1B1A)", margin: 0 }}>No employees added yet.</p>
        <p style={{ fontSize: 12.5, margin: "6px 0 0" }}>
          Add employees in the Employees tab to customize feature permissions per employee.
        </p>
      </div>
    );
  }

  const nameOf = (e: MatrixEmployee) => e.name?.trim() || e.email.split("@")[0];
  const initialsOf = (e: MatrixEmployee) => nameOf(e).split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("");
  const onCount = (id: string) => permissions.filter((p) => has(id, p.key)).length;

  return (
    <div>
      {error && <div className="ops-alert" role="alert">{error}</div>}

      <div className={single ? undefined : "perm-layout"}>
        {/* Everyone, on the left: pick a person to edit. */}
        {!single && <aside className="fl-box perm-people" style={{ padding: 8 }}>
          <label className="ops-search" style={{ width: "100%", marginBottom: 6 }}>
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input autoComplete="off" autoCorrect="off" spellCheck={false} data-1p-ignore data-lpignore="true" className="fl-input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search people" aria-label="Search people" />
          </label>
          <div className="perm-people-list" role="listbox" aria-label="People">
            {shownPeople.length === 0 && <div className="fl-muted" style={{ fontSize: 13.5, padding: "12px 10px" }}>No one matches.</div>}
            {shownPeople.map((emp) => {
              const on = emp.id === selected?.id;
              return (
                <button
                  key={emp.id}
                  type="button"
                  role="option"
                  aria-selected={on}
                  onClick={() => setSelectedId(emp.id)}
                  style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "8px 10px", border: 0, borderRadius: 8, cursor: "pointer", textAlign: "left", font: "inherit", background: on ? "#EBE9E5" : "transparent", color: "var(--kf-1C1B1A)" }}
                >
                  <span aria-hidden="true" className="ops-av" style={{ width: 28, height: 28, fontSize: 11 }}>{initialsOf(emp)}</span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: "block", fontSize: 14, fontWeight: on ? 600 : 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{nameOf(emp)}</span>
                    <span style={{ display: "block", fontSize: 12.5, color: "var(--kf-8A867F)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{emp.email}</span>
                  </span>
                  <span className="fl-count">{onCount(emp.id)}</span>
                </button>
              );
            })}
          </div>
        </aside>}

        {selected && (
          <div style={{ display: "flex", flexDirection: "column", gap: 24, minWidth: 0 }}>
            {!single && <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <span aria-hidden="true" className="ops-av" style={{ width: 40, height: 40, fontSize: 14 }}>{initialsOf(selected)}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 17, fontWeight: 600, overflowWrap: "anywhere" }}>{nameOf(selected)}</div>
                <div style={{ fontSize: 12.5, color: "var(--kf-8A867F)", overflowWrap: "anywhere" }}>{selected.email}</div>
              </div>
              <span className="fl-chip">{onCount(selected.id)} of {permissions.length} on</span>
            </div>}

            {byCategory.map(([category, perms]) => (
              <section key={category}>
                <div className="ops-sec-head">
                  <h3 className="fl-h">{category}</h3>
                  <span className="n">{perms.filter((p) => has(selected.id, p.key)).length}/{perms.length}</span>
                </div>
                {perms.map((p) => (
                  <label key={p.key} className="ops-perm">
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="l">{p.label}</div>
                      {p.description && <div className="d">{p.description}</div>}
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
      className="ops-switch"
    >
      <span />
    </button>
  );
}

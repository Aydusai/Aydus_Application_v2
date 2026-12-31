"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { DatePicker } from "@/app/(portal)/timeoff/timeoff-client";
import { PersonPhoto } from "@/app/(portal)/avatar";
import { Select, ConfirmDialog } from "@/app/(portal)/ui";
import { RolePicker } from "@/app/(portal)/role-picker";
import { TYPE_LABEL, X_ICON } from "./people-table";
import { createEmployee, updateEmployee, setUserGrant, resetEmployeePasswordAction, offboardEmployeeAction, createInviteAction, revokeInviteAction, revokeOnboardingInviteAction, createOnboardingInviteAction, type EmployeeInput } from "@/app/actions";
import { agreementFormatsForInviteAction, agreementSignersAction } from "./agreements/actions";
import { parseAmount, rupeesInWords, type CustomField } from "@/lib/agreements";

// ==========================================
// 1. AdminNav Component
// ==========================================

/**
 * Administration's tabs. Employees is the people list (Managers moved into its
 * Managers column, joining forms into Pending invites). Tool access lives here
 * too: Apps, Job roles and Approvals, for whoever may manage access (and
 * Approvals for a manager with a request waiting on them).
 */
export function AdminNav({ userPermissions, accessTabs = false, approvalsTab = false, approvalsPending = 0 }: {
  userPermissions: string[];
  /** May manage tool access (canManageAccess): Apps, Job roles, Approvals, and the people list. */
  accessTabs?: boolean;
  /** Show the Approvals tab even without accessTabs (a manager deciding for their own people). */
  approvalsTab?: boolean;
  approvalsPending?: number;
}) {
  const pathname = usePathname();
  // Administration (admin.access) covers the whole page; the older switches resolve through it.
  const admin = userPermissions.includes("admin.access");
  const people = accessTabs || admin;
  const items = [
    { href: "/admin/employees", label: "Employees", show: people },
    // Offers accepted in Ashby, waiting for their joining link.
    { href: "/admin/joining", label: "Joining", show: people },
    // Roles are Designations; each lists the apps it gets (the catalog is under Manage apps).
    { href: "/admin/apps", label: "Apps and roles", show: accessTabs },
    // What new joiners sign on their joining link (users.manage, like the links themselves).
    { href: "/admin/agreements", label: "Agreements", show: admin },
    // Team boards (private boards, give access) is hidden: each person shares
    // their own board from the menu now. The page redirects here.
    { href: "/admin/boards", label: "Team boards", show: false },
    { href: "/admin/approvals", label: "Approvals", show: false, count: approvalsPending },
  ].filter((t) => t.show);
  if (items.length === 0) return null;
  return (
    <nav className="adm2-tabs" aria-label="Sections">
      {items.map((t) => (
        <Link key={t.href} href={t.href} className={`adm2-tab${pathname.startsWith(t.href) ? " on" : ""}`}
          aria-current={pathname === t.href ? "page" : undefined}>
          {t.label}
          {!!t.count && <span className="adm2-tab-count" title={`${t.count} waiting for your approval`}>{t.count}</span>}
        </Link>
      ))}
    </nav>
  );
}

const BACK_ICON = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>;

/**
 * Every Administration page opens the same way: a white title bar with the
 * title (and a back link on a person's page), the page's actions on the
 * right, and the tabs underneath on the list.
 */
export function AdminHead({
  sub, userPermissions, title = "Administration", back, children, accessTabs = false, approvalsTab = false, approvalsPending = 0,
}: {
  sub?: React.ReactNode;
  userPermissions: string[];
  title?: string;
  back?: { href: string; label: string };
  children?: React.ReactNode;
  accessTabs?: boolean;
  approvalsTab?: boolean;
  approvalsPending?: number;
}) {
  return (
    <header className={`adm2-head${back ? "" : " has-tabs"}`}>
      {back && <Link href={back.href} className="adm2-back">{BACK_ICON}{back.label}</Link>}
      <div className="adm2-head-row">
        <div className="adm2-head-titles">
          <h1 className="pg-title" style={{ overflowWrap: "anywhere" }}>{title}</h1>
          {sub && <p className="adm2-head-sub">{sub}</p>}
        </div>
        {children && <div className="adm2-head-acts">{children}</div>}
      </div>
      {!back && <AdminNav userPermissions={userPermissions} accessTabs={accessTabs} approvalsTab={approvalsTab} approvalsPending={approvalsPending} />}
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
  footer,
}: {
  roles: RoleOption[];
  mode: "create" | "edit";
  userId?: string;
  initial?: Partial<EmployeeInput>;
  canAssignRole?: boolean;
  /** Create mode: renders the popup footer around the Add button. */
  footer?: (addButton: React.ReactNode) => React.ReactNode;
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
  // Job title, e.g. "Creator Manager". Edit only (the person can also set it from the sidebar).
  const [designation, setDesignation] = useState(initial?.designation ?? "");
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
      designation,
    };

    startT(async () => {
      const res = isCreate
        ? await createEmployee(payload)
        : await updateEmployee(userId!, payload);
      if (!res.ok) { setError(res.message || "Couldn't save."); return; }
      if (isCreate) {
        setName(""); setEmail(""); setJoinDate(""); setDateOfBirth("");
        setEmploymentType(""); setPersonalEmail(""); setFormKey((k) => k + 1);
        // Includes the one-time temporary password - share it with the employee.
        setOkMsg(res.message || "Employee added.");
        router.refresh();
      } else {
        setOkMsg("Saved.");
        router.refresh();
      }
    });
  }

  const typeField = isEmployee && (
    <Field label="Employment type">
      <EmploymentTypeSelect value={employmentType} onChange={setEmploymentType} />
    </Field>
  );
  const nameField = (
    <Field label="Full name">
      <input className="adm2-input" value={name} onChange={(e) => setName(e.target.value.replace(/[^A-Za-z .'-]/g, "").replace(/\s{2,}/g, " ").slice(0, 80))} placeholder="Jane Doe" autoComplete="off" />
    </Field>
  );
  const workField = (
    <Field label="Work email">
      <input className="adm2-input" type="email" value={email} onChange={(e) => setEmail(e.target.value.replace(/\s/g, "").toLowerCase())} placeholder="jane@aydus.co" autoComplete="off" />
    </Field>
  );
  const personalField = isEmployee && (
    <Field label="Personal email">
      <input className="adm2-input" type="email" value={personalEmail} onChange={(e) => setPersonalEmail(e.target.value.replace(/\s/g, "").toLowerCase())} placeholder="jane@gmail.com" autoComplete="off" />
    </Field>
  );
  const dobField = isEmployee && (
    <Field label="Date of birth">
      <DobInput value={dateOfBirth} onChange={setDateOfBirth} />
    </Field>
  );
  const joinField = (
    <Field label="Join date">
      <DatePicker flow value={joinDate} onChange={setJoinDate} placeholder="Choose a date" align="right" />
    </Field>
  );

  if (isCreate) {
    // "Add a person" popup: the fields, then Cancel / Add employee in the footer.
    return (
      <>
        <div key={formKey} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {typeField}
          <div className="adm2-row2">{nameField}<label className="adm2-field"><span>Role</span><RolePicker className="adm2-input" value={designation} onChange={setDesignation} /></label></div>
          <div className="adm2-row2">{workField}{personalField}</div>
          <div className="adm2-row2">{dobField}{joinField}</div>
          {error && <Banner kind="err">{error}</Banner>}
          {/* Carries the one-time temporary password, so the popup stays open until closed. */}
          {okMsg && <Banner kind="ok">{okMsg}</Banner>}
        </div>
        {footer?.(
          <button type="button" className="pg-btn primary" onClick={submit} disabled={pending}>
            {pending ? "Saving…" : "Add employee"}
          </button>
        )}
      </>
    );
  }

  return (
    <>
      <div className="adm2-grid2">
        {nameField}
        {typeField}
        {workField}
        {personalField}
        {dobField}
        {joinField}
        <Field label="Status">
          <Select aria-label="Status" value={status}
            options={[{ value: "ACTIVE", label: "Active" }, { value: "EXITED", label: "Exited" }]}
            onChange={(v) => setStatus(v as "ACTIVE" | "EXITED")} />
        </Field>
        {/* Admin-only: never shown to, or settable by, the employee themselves. */}
        {isEmployee && (
          <Field label="Attendance work mode">
            <Select aria-label="Attendance work mode" value={workMode}
              options={[{ value: "OFFICE", label: "In-office" }, { value: "REMOTE", label: "Remote (WFH)" }]}
              onChange={(v) => setWorkMode(v as "OFFICE" | "REMOTE")} />
          </Field>
        )}
        {/* Admin-only. Only gates Menstrual Leave eligibility. */}
        {isEmployee && (
          <Field label="Gender">
            <Select aria-label="Gender" value={gender}
              options={[{ value: "", label: "Not set" }, { value: "FEMALE", label: "Female" }, { value: "MALE", label: "Male" }]}
              onChange={(v) => setGender(v as "" | "FEMALE" | "MALE")} />
          </Field>
        )}
        <label className="adm2-field">
          <span>Role</span>
          <RolePicker className="adm2-input" value={designation} onChange={setDesignation} />
        </label>
        {status === "EXITED" && (
          <Field label="Exit date">
            <DatePicker flow value={exitDate} onChange={setExitDate} placeholder="Choose a date" />
          </Field>
        )}
      </div>
      <div className="adm2-card-foot">
        {(error || okMsg) && <span className={`adm2-msg${error ? " err" : ""}`} role={error ? "alert" : "status"}>{error || okMsg}</span>}
        <button type="button" className="pg-btn primary" onClick={submit} disabled={pending}>
          {pending ? "Saving…" : "Save changes"}
        </button>
      </div>
    </>
  );
}

const EMPLOYMENT_OPTIONS = [
  { value: "FULL_TIME", label: "Full time" },
  { value: "INTERNSHIP", label: "Internship" },
  { value: "FREELANCE", label: "Freelance" },
];

function EmploymentTypeSelect({ value, onChange }: { value: string; onChange: (v: EmployeeInput["employmentType"] & string) => void }) {
  return (
    <Select aria-label="Employment type" value={value} placeholder="Select" options={EMPLOYMENT_OPTIONS}
      onChange={(v) => onChange(v as EmployeeInput["employmentType"] & string)} />
  );
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Day / Month / Year dropdowns rather than the calendar picker: paging a
 * month-at-a-time calendar back thirty years to someone's birthday is miserable.
 * Our styled dropdowns (type a number or month to jump). Years stop 14 years
 * back, so no future date can be picked.
 * Emits "YYYY-MM-DD" once all three are chosen and form a real date, else "".
 */
export function DobInput({ value, onChange, invalid = false }: {
  value: string; onChange: (v: string) => void;
  /** Red border on all three (a form's "please fill this" state). */
  invalid?: boolean;
  /** @deprecated Old inline style for native selects; ignored. */
  selectStyle?: React.CSSProperties;
}) {
  const [y0, m0, d0] = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.split("-") : ["", "", ""];
  const [y, setY] = useState(y0);
  const [m, setM] = useState(m0);
  const [d, setD] = useState(d0);

  const thisYear = new Date().getUTCFullYear();
  const days = useMemo(() => Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1).padStart(2, "0"), label: String(i + 1) })), []);
  const months = useMemo(() => MONTH_NAMES.map((label, i) => ({ value: String(i + 1).padStart(2, "0"), label })), []);
  const years = useMemo(() => Array.from({ length: 70 }, (_, i) => { const v = String(thisYear - 14 - i); return { value: v, label: v }; }), [thisYear]);

  function emit(ny: string, nm: string, nd: string) {
    if (!ny || !nm || !nd) { onChange(""); return; }
    const dt = new Date(Date.UTC(Number(ny), Number(nm) - 1, Number(nd)));
    const real = dt.getUTCMonth() === Number(nm) - 1; // rejects 31 Feb etc.
    onChange(real ? `${ny}-${nm}-${nd}` : "");
  }

  const cls = invalid ? "adm2-bad" : "";
  return (
    <div className="ops-dob adm2-dob">
      <Select aria-label="Day" placeholder="Day" className={cls} value={d} options={days} menuMinWidth={96} onChange={(v) => { setD(v); emit(y, m, v); }} />
      <Select aria-label="Month" placeholder="Month" className={cls} value={m} options={months} menuMinWidth={110} onChange={(v) => { setM(v); emit(y, v, d); }} />
      <Select aria-label="Year" placeholder="Year" className={cls} value={y} options={years} menuMinWidth={110} onChange={(v) => { setY(v); emit(v, m, d); }} />
    </div>
  );
}

const PLUS_ICON = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>;

/**
 * "Add a person" as a top-right action rather than a form permanently occupying
 * the page. It goes straight to the joining link: HR picks the employment type
 * and the new hire fills in their own details (with KYC). The old "I'll fill in
 * their details" path (EmployeeForm mode="create" / createEmployee) is kept in
 * the code but no longer offered.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function AddPersonButton({ roles }: { roles: RoleOption[] }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector(".ui-pop")) close(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open]);
  const foot = (primary: React.ReactNode) => (
    <div className="adm2-dlg-foot">
      <button type="button" className="pg-btn" onClick={close}>Cancel</button>
      {primary}
    </div>
  );

  return (
    <>
      <button type="button" className="pg-btn primary" onClick={() => setOpen(true)}>
        {PLUS_ICON}Add a person
      </button>

      {open && createPortal(
        <div onClick={close} className="ops-scrim">
          <div role="dialog" aria-modal="true" aria-labelledby="dlg-add-person" onClick={(e) => e.stopPropagation()} className="adm2-dlg">
            <div className="adm2-dlg-head">
              <h3 id="dlg-add-person">Add a person</h3>
              <button type="button" className="adm2-x" onClick={close} aria-label="Close">{X_ICON}</button>
            </div>
            <div className="adm2-dlg-body">
              <IntakeLinkPanel footer={(btn) => <FooterPortal>{foot(btn)}</FooterPortal>} />
            </div>
            <div id="adm2-add-foot" />
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

/**
 * Administration › Joining: "Prepare agreement and send" for an offer accepted
 * in Ashby. The Add a person form, filled in from Ashby: pick the agreement,
 * fill in its values for this person, choose who signs for Aydus, then Send
 * emails the joining link to them.
 */
export function SendJoiningLinkButton({ prefill, again = false }: { prefill: JoinerPrefill; again?: boolean }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector(".ui-pop")) close(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open]);
  const foot = (primary: React.ReactNode) => (
    <div className="adm2-dlg-foot">
      <button type="button" className="pg-btn" onClick={close}>Close</button>
      {primary}
    </div>
  );
  return (
    <>
      <button type="button" className={`pg-btn${again ? "" : " primary"}`} onClick={() => setOpen(true)}>
        {again ? "Send again" : "Prepare agreement and send"}
      </button>
      {open && createPortal(
        <div onClick={close} className="ops-scrim">
          <div role="dialog" aria-modal="true" aria-labelledby="dlg-send-join" onClick={(e) => e.stopPropagation()} className="adm2-dlg">
            <div className="adm2-dlg-head">
              <h3 id="dlg-send-join">Joining link for {prefill.name}</h3>
              <button type="button" className="adm2-x" onClick={close} aria-label="Close">{X_ICON}</button>
            </div>
            <div className="adm2-dlg-body">
              {again && <p style={{ fontSize: 13, color: "#92400E", margin: "0 0 12px" }}>Sending again replaces the earlier link: it stops working.</p>}
              <IntakeLinkPanel prefill={prefill} footer={(btn) => <FooterPortal>{foot(btn)}</FooterPortal>} />
            </div>
            <div id="adm2-add-foot" />
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

/** Moves the form's buttons from the scrolling body into the popup's footer slot. */
function FooterPortal({ children }: { children: React.ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => { setSlot(document.getElementById("adm2-add-foot")); }, []);
  return slot ? createPortal(children, slot) : null;
}

/**
 * "Invite a person": the admin fixes who the link is for (work email) and how
 * they're employed; the person fills in the rest themselves and picks their
 * own password. The link is shown to copy, and emailed when an address is given.
 */
export function InvitePersonButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [employmentType, setEmploymentType] = useState("");
  const [sendTo, setSendTo] = useState("");
  const [sendToTouched, setSendToTouched] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ url: string; message: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, startT] = useTransition();

  function reset() {
    setEmail(""); setEmploymentType(""); setSendTo(""); setSendToTouched(false);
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
            <p style={{ fontSize: 12.5, color: "#64748B", margin: "0 0 18px" }}>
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
  createdAt: string; expiresAt: string; expired: boolean;
};
export type PendingOnboardingInvite = {
  id: string; employmentType: string; createdAt: string; expiresAt: string; expired: boolean;
  /** From "Add a person" (older links have neither). */
  name?: string | null; designation?: string | null;
};
/** A joining form that came in: the person waits here until someone presses Onboard. */
export type SubmittedForm = {
  id: string; email: string; name: string; employmentType: string | null; personalEmail: string | null; submittedAt: string;
};

const MAIL_ICON = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>;

/**
 * Pending invites: joining forms that came in (Onboard opens the review
 * screen), invite links not used yet (Revoke), and open intake links. Links
 * can't be re-shown (only a hash is kept).
 */
export function PendingInvites({ forms, invites, intakeLinks }: {
  forms: SubmittedForm[]; invites: PendingInvite[]; intakeLinks: PendingOnboardingInvite[];
}) {
  const router = useRouter();
  const [pending, startT] = useTransition();
  const [busyId, setBusyId] = useState("");
  const [err, setErr] = useState("");
  const total = forms.length + invites.length + intakeLinks.length;
  if (total === 0) return null;

  function revoke(id: string, email: string, joiningLink = false) {
    if (!confirm(joiningLink ? `Revoke the joining link for ${email}? It will stop working.` : `Revoke the invite for ${email}? The link will stop working.`)) return;
    setErr(""); setBusyId(id);
    startT(async () => {
      const res = joiningLink ? await revokeOnboardingInviteAction(id) : await revokeInviteAction(id);
      setBusyId("");
      if (!res.ok) { setErr(res.message || "Couldn't revoke."); return; }
      router.refresh();
    });
  }
  const typeOf = (t: string | null) => (t ? TYPE_LABEL[t] ?? t : null);

  return (
    <section className="pg-card" aria-labelledby="inv-h" id="invites">
      <div className="pg-card-head">
        <span className="pg-ico">{MAIL_ICON}</span>
        <div className="pg-card-titles">
          <h2 id="inv-h" className="pg-card-title">Pending invites</h2>
          <div className="pg-card-sub">{total} {total === 1 ? "invite" : "invites"}</div>
        </div>
      </div>
      {err && <p className="adm2-err" role="alert">{err}</p>}
      {forms.map((f) => (
        <div key={f.id} className="adm2-wk">
          <span className="adm2-wk-main">
            <span className="adm2-wk-title" title={f.name}>{f.email}</span>
            <span className="adm2-wk-sub">{[typeOf(f.employmentType), `Form submitted ${f.submittedAt}`].filter(Boolean).join(" · ")}</span>
          </span>
          <Link href={`/admin/onboard/${f.id}`} className="pg-btn primary">Onboard</Link>
        </div>
      ))}
      {invites.map((i) => (
        <div key={i.id} className="adm2-wk">
          <span className="adm2-wk-main">
            <span className="adm2-wk-title">{i.email}</span>
            <span className="adm2-wk-sub">
              {[typeOf(i.employmentType), i.expired ? "Expired" : `Sent ${i.createdAt}${i.sentTo ? ` to ${i.sentTo}` : ""}`].filter(Boolean).join(" · ")}
            </span>
          </span>
          <button type="button" className="pg-btn" disabled={pending && busyId === i.id} onClick={() => revoke(i.id, i.email)}>
            {pending && busyId === i.id ? "Revoking…" : "Revoke"}
          </button>
        </div>
      ))}
      {intakeLinks.map((i) => {
        const when = i.expired ? "Expired" : `Created ${i.createdAt}`;
        const revokeBtn = (
          <button type="button" className="pg-btn" disabled={pending && busyId === i.id} onClick={() => revoke(i.id, i.name || "this person", true)}>
            {pending && busyId === i.id ? "Revoking…" : "Revoke"}
          </button>
        );
        // Older links (made before Name and Designation were asked) keep their old look.
        return i.name ? (
          <div key={i.id} className="adm2-wk">
            <span className="adm2-wk-main">
              <span className="adm2-wk-title" title={i.name}>{i.name}</span>
              <span className="adm2-wk-sub">{[i.designation, typeOf(i.employmentType), when].filter(Boolean).join(" · ")}</span>
            </span>
            {revokeBtn}
          </div>
        ) : (
          <div key={i.id} className="adm2-wk">
            <span className="adm2-wk-main">
              <span className="adm2-wk-title">{typeOf(i.employmentType)}</span>
              <span className="adm2-wk-sub">Intake link · {when}</span>
            </span>
            {revokeBtn}
          </div>
        );
      })}
    </section>
  );
}


/**
 * "New hire intake link": unlike Invite a person, HR doesn't know the work
 * email yet (there's no Google account to put it in) - just the employment
 * type. The candidate's own submission generates the work email and feeds
 * Access provisioning, which is where Google account creation happens.
 */
export type JoinerPrefill = { hireId: string; name: string; designation: string; email: string };

function IntakeLinkPanel({ footer, prefill, onSent }: {
  footer: (primary: React.ReactNode) => React.ReactNode;
  /** From Administration › Joining: an Ashby offer. The link is emailed to them on Send. */
  prefill?: JoinerPrefill;
  onSent?: () => void;
}) {
  const router = useRouter();
  const [employmentType, setEmploymentType] = useState("");
  const [name, setName] = useState(prefill?.name ?? "");
  const [designation, setDesignation] = useState(prefill?.designation ?? "");
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ url: string; message: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, startT] = useTransition();
  // The agreement format they sign ("none" = no agreement). It may ask for
  // values only the sender knows (a stipend, a notice period).
  const [formats, setFormats] = useState<{ id: string; name: string; customFields: CustomField[] }[] | null>(null);
  const [formatId, setFormatId] = useState("");
  const [agreementValues, setAgreementValues] = useState<Record<string, string>>({});
  // Whose saved signature goes on the Aydus side; yours first.
  const [signers, setSigners] = useState<{ userId: string; name: string; title: string; mine: boolean }[]>([]);
  const [signerId, setSignerId] = useState("");
  useEffect(() => {
    let live = true;
    agreementFormatsForInviteAction().then((f) => { if (live) setFormats(f); }).catch(() => { if (live) setFormats([]); });
    agreementSignersAction().then((s) => { if (live) { setSigners(s); setSignerId(s[0]?.userId ?? ""); } }).catch(() => {});
    return () => { live = false; };
  }, []);
  const agreementFields = formats?.find((f) => f.id === formatId)?.customFields ?? [];
  // Everything is required; Create link stays off until it's filled.
  const ready = !!employmentType && !!name.trim() && !!designation.trim() && !!formatId && agreementFields.every((f) => !!agreementValues[f.key]?.trim() && (f.kind !== "amount" || parseAmount(agreementValues[f.key]) !== null));

  function reset() {
    setEmploymentType(""); setName(""); setDesignation(""); setFormatId(""); setError(""); setResult(null); setCopied(false); setAgreementValues({});
  }

  function submit() {
    setError("");
    if (!name.trim()) { setError("Enter the person's name."); return; }
    if (!designation.trim()) { setError("Choose a role."); return; }
    if (!employmentType) { setError("Choose an employment type."); return; }
    if (!formatId) { setError("Choose the agreement they sign, or No agreement."); return; }
    startT(async () => {
      const res = await createOnboardingInviteAction({
        employmentType: employmentType as "FULL_TIME" | "INTERNSHIP" | "FREELANCE",
        name: name.trim(),
        designation: designation.trim(),
        agreementTemplateId: formatId === "none" ? "" : formatId,
        signerUserId: formatId !== "none" && signerId ? signerId : undefined,
        agreementValues: Object.fromEntries(agreementFields.map((f) => [f.key, (agreementValues[f.key] ?? "").trim()])),
        ashbyHireId: prefill?.hireId,
      });
      if (!res.ok || !res.url) { setError(res.message || "Couldn't create the link."); return; }
      setResult({ url: res.url, message: res.message || "Link created." });
      onSent?.();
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

  if (result) {
    return (
      <>
        <Banner kind="ok">{result.message}</Banner>
        <label className="adm2-field" htmlFor="intake-link">
          Joining link
          <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input id="intake-link" readOnly value={result.url} onFocus={(e) => e.target.select()} className="adm2-input" />
            <button type="button" className="pg-btn primary" onClick={copy}>{copied ? "Copied" : "Copy link"}</button>
          </span>
          <span style={{ fontSize: 12, fontWeight: 400, color: "#64748B" }}>This is the only time the link is shown. If it&apos;s lost, create a new one; the old one stops working.</span>
        </label>
        {!prefill && footer(<button type="button" className="pg-btn primary" onClick={reset}>Create another</button>)}
      </>
    );
  }
  return (
    <>
      <label className="adm2-field">
        Name
        <input className="adm2-input" value={name} maxLength={120} placeholder="Full name" autoComplete="off"
          onChange={(e) => setName(e.target.value)} aria-required="true" />
      </label>
      <label className="adm2-field">
        Role
        <RolePicker className="adm2-input" value={designation} onChange={setDesignation} maxLength={80} />
      </label>
      {prefill && (
        <Field label="Sent to">
          <span style={{ fontSize: 14 }}>{prefill.email}</span>
          <span style={{ fontSize: 12, fontWeight: 400, color: "#64748B" }}>Their personal email from Ashby. The link is emailed there when you press Send.</span>
        </Field>
      )}
      <Field label="Employment type">
        <EmploymentTypeSelect value={employmentType} onChange={setEmploymentType} />
        <span style={{ fontSize: 12, fontWeight: 400, color: "#64748B" }}>They fill in their own details, KYC and bank details. HR gets an email at talent@aydus.co when they submit.</span>
      </Field>
      <Field label="Agreement">
        <Select aria-label="Agreement" value={formatId} placeholder={formats === null ? "Loading…" : "Choose the agreement they sign"}
          options={[...(formats ?? []).map((f) => ({ value: f.id, label: f.name })), { value: "none", label: "No agreement" }]}
          onChange={(v) => { setFormatId(v); setAgreementValues({}); }} />
        <span style={{ fontSize: 12, fontWeight: 400, color: "#64748B" }}>Make or change formats under Administration › Agreements.</span>
      </Field>
      {formatId && formatId !== "none" && (
        <Field label="Signs for Aydus">
          {signers.length > 0 ? (
            <Select aria-label="Signs for Aydus" value={signerId}
              options={signers.map((s) => ({ value: s.userId, label: `${s.name}${s.title ? `, ${s.title}` : ""}${s.mine ? " (you)" : ""}` }))}
              onChange={setSignerId} />
          ) : (
            <span style={{ fontSize: 13, color: "#64748B" }}>Nobody has saved a signature yet, so the agreement shows the name printed in the format. Add yours under Agreements › Signatures.</span>
          )}
          {signers.length > 0 && <span style={{ fontSize: 12, fontWeight: 400, color: "#64748B" }}>Their signature goes on the agreement now, with today&rsquo;s date and time.</span>}
        </Field>
      )}
      {agreementFields.map((f) => {
        const v = agreementValues[f.key] ?? "";
        const set = (val: string) => setAgreementValues({ ...agreementValues, [f.key]: val });
        const amount = f.kind === "amount" ? parseAmount(v) : null;
        return (
          <label key={f.key} className="adm2-field">
            {f.label}
            {f.kind === "long" ? (
              <textarea className="adm2-input" value={v} maxLength={500} rows={3} aria-required="true" style={{ height: "auto", minHeight: 72, paddingTop: 8 }}
                onChange={(e) => set(e.target.value)} />
            ) : (
              <input className="adm2-input" value={v} maxLength={f.kind === "amount" ? 16 : 500} autoComplete="off" aria-required="true"
                inputMode={f.kind === "amount" ? "numeric" : undefined} placeholder={f.kind === "amount" ? "e.g. 600000" : undefined}
                onChange={(e) => set(f.kind === "amount" ? e.target.value.replace(/[^\d.,]/g, "") : e.target.value)} />
            )}
            <span style={{ fontSize: 12, fontWeight: 400, color: f.kind === "amount" && v && amount === null ? "#B42318" : "#64748B" }}>
              {f.kind === "amount"
                ? v ? (amount === null ? "Enter the amount in rupees, digits only." : `₹${amount.toLocaleString("en-IN")} (${rupeesInWords(amount)})`) : "Goes into their agreement, with the amount in words."
                : "Goes into their agreement."}
            </span>
          </label>
        );
      })}
      {error && <Banner kind="err">{error}</Banner>}
      {footer(
        <button type="button" className="pg-btn primary" onClick={submit} disabled={pending || !ready}>
          {pending ? (prefill ? "Sending…" : "Creating…") : prefill ? "Send joining link" : "Create link"}
        </button>
      )}
    </>
  );
}


export function ResetPasswordButton({ userId, userEmail }: { userId: string; userEmail: string }) {
  const [temp, setTemp] = useState("");
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  const [pending, startT] = useTransition();

  const [asking, setAsking] = useState(false);
  const handleReset = () => {
    setAsking(false);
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
      {asking && (
        <ConfirmDialog tone="primary" title="Reset password?" confirmLabel="Reset password"
          body={<>Generate a new temporary password for {userEmail}. Their current password keeps working. If they sign in with the temporary one instead, they&apos;ll be asked to set a new password.</>}
          onConfirm={handleReset} onCancel={() => setAsking(false)} />
      )}
      <button type="button" className="pg-btn" onClick={() => setAsking(true)} disabled={pending}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>
        {pending ? "Resetting…" : "Reset password"}
      </button>
    </div>
  );
}

export function DeleteEmployeeButton({ userId, userLabel, offboarded = false }: { userId: string; userLabel: string; offboarded?: boolean }) {
  const router = useRouter();
  const [pending, startT] = useTransition();
  const [asking, setAsking] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");

  function offboard() {
    startT(async () => {
      const res = await offboardEmployeeAction(userId);
      setAsking(false);
      if (!res.ok) { setErr(res.message || "Couldn’t offboard this employee."); return; }
      setDone(res.message || "Offboarded.");
      router.refresh();
    });
  }

  return (
    <section className="pg-card">
      <div className="pg-card-head" style={{ justifyContent: "space-between" }}>
        <div style={{ flex: "1 1 240px", minWidth: 0 }}>
          <h2 className="pg-card-title">Offboard employee</h2>
          <div className="pg-card-sub">
            {offboarded
              ? "Offboarded: they can't sign in. Their leave, attendance, documents and other records stay here."
              : "They can't sign in any more and their tools are removed. Their Google account is suspended, not deleted, so its mail and Drive are kept. All their records stay here, under Employees › Offboarded."}
          </div>
          {err && <div className="pg-card-sub" role="alert" style={{ color: "#B42318", marginTop: 4 }}>{err}</div>}
          {done && <div className="pg-card-sub" role="status" style={{ color: "#067647", marginTop: 4 }}>{done}</div>}
        </div>
        {!offboarded && (
          <button type="button" className="pg-btn danger" onClick={() => { setErr(""); setAsking(true); }} disabled={pending}>
            {pending ? "Offboarding…" : "Offboard employee"}
          </button>
        )}
      </div>
      {asking && (
        <ConfirmDialog title={`Offboard ${userLabel}?`} confirmLabel="Offboard" pending={pending}
          body="They can't sign in any more and every tool they have is removed (Google is suspended, not deleted). Their records are kept and stay under Employees › Offboarded."
          onConfirm={offboard} onCancel={() => setAsking(false)} />
      )}
    </section>
  );
}

function Field({ label, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  // A div, not a label: the date and birthday pickers hold several controls.
  return <div className="adm2-field"><span>{label}</span>{children}</div>;
}

function Banner({ kind, children }: { kind: "err" | "ok"; children: React.ReactNode }) {
  return (
    <div className={`adm2-alert${kind === "ok" ? " ok" : ""}`} role={kind === "err" ? "alert" : "status"}>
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
  blockedOn,
}: {
  employees: MatrixEmployee[];
  permissions: MatrixPerm[];
  grants: Record<string, string[]>; // userId -> array of permission keys
  /** One person's page: just their switches, no people list or name card. */
  single?: boolean;
  /** Switches that can't be turned on yet, with why (shown under the switch). The server refuses them too. */
  blockedOn?: Record<string, string>;
}) {
  const [state, setState] = useState<Record<string, Set<string>>>(() => {
    const s: Record<string, Set<string>> = {};
    for (const emp of employees) s[emp.id] = new Set(grants[emp.id] ?? []);
    return s;
  });
  const [pending, startT] = useTransition();
  const [error, setError] = useState("");
  // An inline note under one switch: why it can't be turned on, or why saving it failed.
  const [rowNote, setRowNote] = useState<{ key: string; text: string } | null>(null);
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
    setRowNote(null);
    if (enabled && blockedOn?.[key]) {
      setRowNote({ key, text: blockedOn[key] });
      return;
    }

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
        if (single) setRowNote({ key, text: res.message || "Couldn't save that change." });
        else setError(res.message || "Couldn't save that change.");
      }
    });
  }

  if (employees.length === 0) {
    return (
      <div className="fl-empty">
        <p style={{ fontWeight: 600, color: "#0F172A", margin: 0 }}>No employees added yet.</p>
        <p style={{ fontSize: 12.5, margin: "6px 0 0" }}>
          Add employees in the Employees tab to customize feature permissions per employee.
        </p>
      </div>
    );
  }

  if (single && selected) {
    // One person's page: a flat list of switches, one row each, as on the locked design.
    return (
      <>
        {error && <p className="adm2-err" role="alert">{error}</p>}
        {permissions.map((p) => {
          const on = has(selected.id, p.key);
          const note = rowNote?.key === p.key ? rowNote.text : null;
          const noteId = `perm-note-${p.key.replace(/\W/g, "-")}`;
          return (
            <div key={p.key} className="adm2-wk">
              <span className="adm2-wk-main">
                <span className="adm2-wk-title">{p.label}</span>
                {p.description && <span className="adm2-wk-sub">{p.description}</span>}
                {note && <span id={noteId} className="adm2-wk-note" role="alert">{note}</span>}
              </span>
              <button type="button" role="switch" aria-checked={on} aria-label={p.label} aria-describedby={note ? noteId : undefined}
                className={`adm2-sw${on ? " on" : ""}`} onClick={() => toggle(selected.id, p.key)} />
            </div>
          );
        })}
      </>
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
                  style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "8px 10px", border: 0, borderRadius: 8, cursor: "pointer", textAlign: "left", font: "inherit", background: on ? "#F1F5F9" : "transparent", color: "#0F172A" }}
                >
                  <span aria-hidden="true" className="ops-av" style={{ width: 28, height: 28, fontSize: 11, position: "relative", overflow: "hidden" }}>{initialsOf(emp)}<PersonPhoto userId={emp.id} /></span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: "block", fontSize: 14, fontWeight: on ? 600 : 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{nameOf(emp)}</span>
                    <span style={{ display: "block", fontSize: 12.5, color: "#64748B", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{emp.email}</span>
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
              <span aria-hidden="true" className="ops-av" style={{ width: 40, height: 40, fontSize: 14, position: "relative", overflow: "hidden" }}>{initialsOf(selected)}<PersonPhoto userId={selected.id} /></span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 17, fontWeight: 600, overflowWrap: "anywhere" }}>{nameOf(selected)}</div>
                <div style={{ fontSize: 12.5, color: "#64748B", overflowWrap: "anywhere" }}>{selected.email}</div>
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

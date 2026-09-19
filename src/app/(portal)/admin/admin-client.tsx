"use client";

import { useMemo, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { DatePicker } from "@/app/(portal)/timeoff/timeoff-client";
import { createEmployee, updateEmployee, setUserGrant, resetEmployeePasswordAction, deleteEmployeeAction, type EmployeeInput } from "@/app/actions";

// ==========================================
// 1. AdminNav Component
// ==========================================

export function AdminNav({ userPermissions }: { userPermissions: string[] }) {
  const pathname = usePathname();

  // The Employees tab covers both reading the lists and changing them.
  const canManageUsers = userPermissions.includes("users.manage") || userPermissions.includes("users.view");
  const canManagePermissions = userPermissions.includes("permissions.manage");
  const canManageEscalation = userPermissions.includes("escalation.manage");

  const items = [
    { key: "employees", href: "/admin/employees", label: "Employees", show: canManageUsers },
    { key: "permissions", href: "/admin/permissions", label: "Permissions", show: canManagePermissions },
    { key: "escalation", href: "/admin/escalation", label: "Slack escalation", show: canManageEscalation },
  ].filter((i) => i.show);

  let active = "employees";
  if (pathname.startsWith("/admin/permissions")) {
    active = "permissions";
  } else if (pathname.startsWith("/admin/escalation")) {
    active = "escalation";
  }

  return (
    <>
      <nav style={{ display: "flex", gap: 20, margin: "0 0 0", fontSize: 14, fontWeight: 500 }}>
        {items.map((i) => (
          <Link
            key={i.key}
            href={i.href}
            style={{
              textDecoration: "none",
              paddingBottom: 8,
              color: i.key === active ? "var(--ink)" : "var(--soft)",
              borderBottom: i.key === active ? "2px solid var(--ink)" : "2px solid transparent",
            }}
          >
            {i.label}
          </Link>
        ))}
      </nav>
      <hr className="rule" style={{ margin: "0 0 34px" }} />
    </>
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
}: {
  roles: RoleOption[];
  mode: "create" | "edit";
  userId?: string;
  initial?: Partial<EmployeeInput>;
  canAssignRole?: boolean;
}) {
  const router = useRouter();
  const [name, setName] = useState(initial?.name ?? "");
  const [email, setEmail] = useState(initial?.email ?? "");
  const [joinDate, setJoinDate] = useState(initial?.joinDate ?? "");
  const [status, setStatus] = useState<"ACTIVE" | "EXITED">((initial?.status as "ACTIVE" | "EXITED") ?? "ACTIVE");
  const [exitDate, setExitDate] = useState(initial?.exitDate ?? "");
  const [userType, setUserType] = useState<"EMPLOYEE" | "EXTERNAL">((initial?.userType as "EMPLOYEE" | "EXTERNAL") ?? "EMPLOYEE");
  // Optional HR record — every one of these may be left blank.
  const [employmentType, setEmploymentType] = useState(initial?.employmentType ?? "");
  const [personalEmail, setPersonalEmail] = useState(initial?.personalEmail ?? "");
  const [bankName, setBankName] = useState(initial?.bankName ?? "");
  const [accountNumber, setAccountNumber] = useState(initial?.accountNumber ?? "");
  const [ifsc, setIfsc] = useState(initial?.ifsc ?? "");
  const [pan, setPan] = useState(initial?.pan ?? "");
  const [error, setError] = useState("");
  const [okMsg, setOkMsg] = useState("");
  const [pending, startT] = useTransition();

  const isEmployee = userType === "EMPLOYEE";

  // Find Employee role ID default
  const defaultRoleId = initial?.roleId ?? roles.find((r) => r.label === "Employee")?.id ?? roles[0]?.id ?? "";

  function submit() {
    setError(""); setOkMsg("");
    const payload: EmployeeInput = {
      name,
      email,
      joinDate,
      annualEntitlement: 18, // Fixed default 18 annual leaves for everyone
      roleId: defaultRoleId, // Fixed default Employee role
      status,
      exitDate: status === "EXITED" ? exitDate : "",
      userType,
      employmentType: employmentType as EmployeeInput["employmentType"],
      personalEmail,
      bankName,
      accountNumber,
      ifsc,
      pan,
    };

    startT(async () => {
      const res = mode === "create"
        ? await createEmployee(payload)
        : await updateEmployee(userId!, payload);
      if (!res.ok) { setError(res.message || "Couldn't save."); return; }
      if (mode === "create") {
        setName(""); setEmail(""); setJoinDate(""); setStatus("ACTIVE"); setExitDate(""); setUserType("EMPLOYEE");
        setEmploymentType(""); setPersonalEmail(""); setBankName(""); setAccountNumber(""); setIfsc(""); setPan("");
        // Includes the one-time temporary password — share it with the employee.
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

      {/* An external login is a client or contractor account, not a member of
          staff — employment type, personal email and bank details don't apply,
          so it gets the short form. */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 22 }}>
        <Field label="Type">
          <select style={{ ...inputStyle, fontFamily: "var(--font-sans)", fontSize: 15 }} value={userType} onChange={(e) => setUserType(e.target.value as "EMPLOYEE" | "EXTERNAL")}>
            <option value="EMPLOYEE">Employee</option>
            <option value="EXTERNAL">External login</option>
          </select>
        </Field>
        {isEmployee && (
          <Field label="Employment type">
            <select
              style={{ ...inputStyle, fontFamily: "var(--font-sans)", fontSize: 15 }}
              value={employmentType}
              onChange={(e) => setEmploymentType(e.target.value as NonNullable<EmployeeInput["employmentType"]>)}
            >
              <option value="">— Select —</option>
              <option value="FULL_TIME">Full time</option>
              <option value="INTERNSHIP">Internship</option>
              <option value="FREELANCE">Freelance</option>
            </select>
          </Field>
        )}
        <Field label="Full name">
          <input style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Doe" />
        </Field>
        <Field label="Work email">
          <input style={inputStyle} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="jane@aydus.co" />
        </Field>
        {isEmployee && (
          <Field label="Personal email (optional)">
            <input style={inputStyle} value={personalEmail} onChange={(e) => setPersonalEmail(e.target.value)} placeholder="jane@gmail.com" />
          </Field>
        )}
        <Field label="Join date (optional)">
          <DatePicker value={joinDate} onChange={setJoinDate} />
        </Field>
        <Field label="Status">
          <select style={{ ...inputStyle, fontFamily: "var(--font-sans)", fontSize: 15 }} value={status} onChange={(e) => setStatus(e.target.value as "ACTIVE" | "EXITED")}>
            <option value="ACTIVE">Active</option>
            <option value="EXITED">Exited</option>
          </select>
        </Field>
        {status === "EXITED" && (
          <Field label="Exit date">
            <DatePicker value={exitDate} onChange={setExitDate} />
          </Field>
        )}
      </div>

      {isEmployee && (
        <>
          <div style={{ height: 1, background: "var(--line)", margin: "24px 0 20px" }} />
          <div style={{ fontSize: 11, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--soft)", fontWeight: 600, marginBottom: 16 }}>
            Bank details <span style={{ textTransform: "none", letterSpacing: 0, color: "var(--faint)", fontWeight: 400 }}>— optional</span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 22 }}>
            <Field label="Bank name">
              <input style={inputStyle} value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="HDFC Bank" />
            </Field>
            <Field label="Account number">
              <input style={inputStyle} value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} placeholder="00000000000000" />
            </Field>
            <Field label="IFSC">
              <input style={inputStyle} value={ifsc} onChange={(e) => setIfsc(e.target.value)} placeholder="HDFC0000000" />
            </Field>
            <Field label="PAN">
              <input style={inputStyle} value={pan} onChange={(e) => setPan(e.target.value)} placeholder="ABCDE1234F" />
            </Field>
          </div>
        </>
      )}

      <div style={{ marginTop: 24 }}>
        <button className="btn" onClick={submit} disabled={pending}>
          {pending ? "Saving…" : mode === "create" ? (userType === "EXTERNAL" ? "Add external login" : "Add employee") : "Save changes"}
        </button>
      </div>
    </div>
  );
}

/**
 * "Add a person" as a top-right action rather than a form permanently occupying
 * the page. The list is what you come here to read; adding someone is
 * occasional, and the form is long enough now to be worth tucking away.
 */
export function AddPersonButton({ roles }: { roles: RoleOption[] }) {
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
            {/* The form keeps its own success banner — it carries the one-time
                temporary password, so the modal stays open until dismissed. */}
            <EmployeeForm roles={roles} mode="create" />
          </div>
        </div>
      )}
    </>
  );
}

const overlay: React.CSSProperties = {
  position: "fixed", inset: 0, background: "rgba(23,21,15,.4)", zIndex: 60,
  display: "flex", alignItems: "center", justifyContent: "center", padding: 24,
};
const modal: React.CSSProperties = {
  background: "var(--sheet)", border: "1px solid var(--line)", borderRadius: 16,
  padding: "24px 24px", width: "100%", maxWidth: 720, maxHeight: "88vh", overflowY: "auto",
};

export type BankDetails = {
  bankName: string | null;
  accountNumber: string | null;
  ifsc: string | null;
  pan: string | null;
};

/**
 * Bank details behind a click rather than sat in the table. They're personal
 * financial data, and a row of account numbers on screen is easy to read over
 * someone's shoulder or catch in a screen share.
 */
export function BankDetailsButton({ personName, details }: { personName: string; details: BankDetails }) {
  const [open, setOpen] = useState(false);
  const has = details.bankName || details.accountNumber || details.ifsc || details.pan;

  if (!has) return <span className="faint" style={{ fontSize: 13 }}>—</span>;

  return (
    <>
      <button
        type="button"
        className="btn btn-ghost"
        style={{ padding: "4px 12px", fontSize: 12 }}
        onClick={() => setOpen(true)}
      >
        View
      </button>

      {open && (
        <div onClick={() => setOpen(false)} style={overlay}>
          <div onClick={(e) => e.stopPropagation()} style={{ ...modal, maxWidth: 420 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
              <h3 style={{ fontSize: 19, margin: 0 }}>Bank details</h3>
              <button
                onClick={() => setOpen(false)}
                style={{ background: "none", border: "none", cursor: "pointer", fontSize: 15, color: "var(--soft)" }}
                aria-label="Close"
              >
                ✕
              </button>
            </div>
            <p className="faint" style={{ fontSize: 13, margin: "0 0 18px" }}>{personName}</p>

            <div style={{ display: "flex", flexDirection: "column" }}>
              <DetailRow label="Bank name" value={details.bankName} />
              <DetailRow label="Account number" value={details.accountNumber} mono />
              <DetailRow label="IFSC" value={details.ifsc} mono />
              <DetailRow label="PAN" value={details.pan} mono />
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function DetailRow({ label, value, mono }: { label: string; value: string | null; mono?: boolean }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 16, padding: "11px 0", borderTop: "1px solid var(--line)" }}>
      <span style={{ fontSize: 11, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--soft)", fontWeight: 600, paddingTop: 2 }}>
        {label}
      </span>
      {/* Selectable: the reason to open this is usually to copy a number out. */}
      <span style={{ fontSize: 14.5, textAlign: "right", userSelect: "all", fontFamily: mono ? "ui-monospace, SFMono-Regular, Menlo, monospace" : undefined }}>
        {value || <span className="faint">—</span>}
      </span>
    </div>
  );
}

export function ResetPasswordButton({ userId, userEmail }: { userId: string; userEmail: string }) {
  const [msg, setMsg] = useState("");
  const [pending, startT] = useTransition();

  const handleReset = () => {
    if (!confirm(`Generate a new temporary password for ${userEmail}?\n\nThey'll be asked to set their own password at next sign-in.`)) return;
    startT(async () => {
      const res = await resetEmployeePasswordAction(userId);
      // Stays on screen (no auto-dismiss) so the admin can copy the temp
      // password and pass it to the employee.
      setMsg(res.message || "Password reset.");
    });
  };

  return (
    <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
      {msg && (
        <span
          className="badge badge-ok"
          style={{ fontSize: 11, userSelect: "all", cursor: "text", textTransform: "none", letterSpacing: 0 }}
          onClick={() => setMsg("")}
          title="Copy this, then click to dismiss"
        >
          {msg}
        </span>
      )}
      <button
        type="button"
        className="btn btn-ghost"
        style={{ padding: "4px 10px", fontSize: 12 }}
        onClick={handleReset}
        disabled={pending}
      >
        {pending ? "Resetting…" : "Reset Pass"}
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

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label style={{ display: "block", fontSize: 11, letterSpacing: ".14em", textTransform: "uppercase", fontWeight: 600, color: "var(--soft)", margin: "0 0 9px" }}>
        {label}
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


// ==========================================
// 3. PermissionMatrix Component (Per-Employee)
// ==========================================

export type MatrixEmployee = { id: string; name: string | null; email: string };
export type MatrixPerm = { key: string; label: string; description?: string | null; category: string };

export function PermissionMatrix({
  employees,
  permissions,
  grants,
}: {
  employees: MatrixEmployee[];
  permissions: MatrixPerm[];
  grants: Record<string, string[]>; // userId -> array of permission keys
}) {
  const [state, setState] = useState<Record<string, Set<string>>>(() => {
    const s: Record<string, Set<string>> = {};
    for (const emp of employees) s[emp.id] = new Set(grants[emp.id] ?? []);
    return s;
  });
  const [pending, startT] = useTransition();
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState(employees[0]?.id ?? "");
  const selected = employees.find((e) => e.id === selectedId) ?? employees[0];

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
      <div className="card" style={{ padding: "36px 24px", textAlign: "center" }}>
        <p className="serif muted" style={{ fontSize: 18, margin: 0 }}>
          No employees added yet.
        </p>
        <p className="faint" style={{ fontSize: 13, marginTop: 8 }}>
          Add employees in the Employees tab to customize feature permissions per employee.
        </p>
      </div>
    );
  }

  return (
    <div>
      {error && (
        <div className="badge-err" style={{ display: "block", padding: "10px 14px", borderRadius: 10, fontSize: 13, margin: "0 0 16px", textTransform: "none", letterSpacing: 0, fontWeight: 400 }}>
          {error}
        </div>
      )}

      {/* Pick an employee, then edit their permissions below. */}
      <div style={{ marginBottom: 22, maxWidth: 460 }}>
        <label style={{ display: "block", fontSize: 11, letterSpacing: ".14em", textTransform: "uppercase", fontWeight: 600, color: "var(--soft)", margin: "0 0 9px" }}>
          Employee
        </label>
        <select
          value={selected?.id ?? ""}
          onChange={(e) => setSelectedId(e.target.value)}
          style={{ ...inputStyle, fontFamily: "var(--font-sans)", fontSize: 15, cursor: "pointer" }}
        >
          {employees.map((emp) => (
            <option key={emp.id} value={emp.id}>
              {(emp.name || emp.email.split("@")[0])} — {emp.email}
            </option>
          ))}
        </select>
      </div>

      {selected && (
        <div className="card" style={{ padding: "6px 22px 18px" }}>
          {byCategory.map(([category, perms]) => (
            <div key={category}>
              <div style={{ padding: "20px 0 4px", fontSize: 11, letterSpacing: ".16em", textTransform: "uppercase", color: "var(--faint)", fontWeight: 600 }}>
                {category}
              </div>
              {perms.map((p) => (
                <div key={p.key} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, padding: "13px 0", borderTop: "1px solid var(--line)" }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14.5, fontWeight: 500 }}>{p.label}</div>
                    {p.description && <div className="faint" style={{ fontSize: 12.5, marginTop: 2 }}>{p.description}</div>}
                  </div>
                  <Toggle on={has(selected.id, p.key)} onClick={() => toggle(selected.id, p.key)} />
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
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
        width: 40, height: 24, borderRadius: 999, border: "1px solid var(--line)",
        background: on ? "var(--ink)" : "var(--paper)",
        position: "relative", cursor: "pointer",
        transition: "background .15s", verticalAlign: "middle",
      }}
    >
      <span
        style={{
          position: "absolute", top: 2, left: on ? 18 : 2, width: 18, height: 18, borderRadius: "50%",
          background: on ? "var(--paper)" : "var(--soft)", transition: "left .15s",
        }}
      />
    </button>
  );
}

"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { acceptInviteAction } from "@/app/actions";
import { DatePicker } from "@/app/(portal)/timeoff/timeoff-client";
import { DobInput } from "@/app/(portal)/admin/admin-client";
import { AuthBanner, PasswordInput } from "@/app/login/auth-ui";

export function InviteForm({ token, email }: { token: string; email: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [personalEmail, setPersonalEmail] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [gender, setGender] = useState<"" | "FEMALE" | "MALE">("");
  const [joinDate, setJoinDate] = useState("");
  const [pw, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  const [pending, startT] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(""); setOk("");
    if (!name.trim()) return setErr("Enter your full name.");
    if (!personalEmail.trim()) return setErr("Enter your personal email.");
    if (!dateOfBirth) return setErr("Enter your date of birth.");
    if (!gender) return setErr("Choose your gender.");
    if (!joinDate) return setErr("Choose your joining date.");
    if (pw.length < 8) return setErr("Password must be at least 8 characters.");
    if (pw !== confirm) return setErr("The two passwords don’t match.");
    startT(async () => {
      const res = await acceptInviteAction(token, { name, personalEmail, dateOfBirth, gender, joinDate, password: pw });
      if (!res.ok) { setErr(res.message || "Couldn’t set up your account."); return; }
      setOk((res.message || "Your account is ready.") + " Redirecting to sign in…");
      setTimeout(() => router.push("/login"), 2200);
    });
  }

  return (
    <form onSubmit={submit} className="rda-auth-form">
      {err && <AuthBanner kind="err">{err}</AuthBanner>}
      {ok && <AuthBanner kind="ok">{ok}</AuthBanner>}

      <label className="rda-field">
        Work email
        <input value={email} readOnly className="rda-input" style={{ color: "#64748B", background: "#F8FAFC" }} />
      </label>
      <label className="rda-field">
        Full name
        <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Doe" className="rda-input" autoComplete="name" />
      </label>
      <label className="rda-field">
        Personal email
        <input required type="email" value={personalEmail} onChange={(e) => setPersonalEmail(e.target.value)} placeholder="jane@gmail.com" className="rda-input" autoComplete="email" />
      </label>
      <div className="rda-field">
        <span>Date of birth</span>
        <DobInput value={dateOfBirth} onChange={setDateOfBirth} selectStyle={DOB_SELECT} />
      </div>
      <label className="rda-field">
        Gender
        <select required value={gender} onChange={(e) => setGender(e.target.value as typeof gender)} className="rda-input rda-select">
          <option value="">Select</option>
          <option value="FEMALE">Female</option>
          <option value="MALE">Male</option>
        </select>
      </label>
      <div className="rda-field">
        <span>Joining date</span>
        <DatePicker flow value={joinDate} onChange={setJoinDate} placeholder="Day / Month / Year" />
      </div>
      <div className="rda-field">
        <label htmlFor="rda-inv-pw">Choose a password</label>
        <PasswordInput id="rda-inv-pw" required autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="At least 8 characters" />
      </div>
      <div className="rda-field">
        <label htmlFor="rda-inv-confirm">Confirm password</label>
        <PasswordInput id="rda-inv-confirm" required autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Repeat it" />
      </div>

      <button type="submit" className="pg-btn primary rda-auth-btn" disabled={pending || !!ok}>
        {pending ? "Setting up…" : "Create my account"}
      </button>
    </form>
  );
}

const DOB_SELECT: React.CSSProperties = {
  height: 36, boxSizing: "border-box", padding: "0 8px", border: "1px solid #E2E8F0", borderRadius: 6, background: "#fff",
  font: "400 13.5px var(--font-text)", color: "#0F172A", outline: "none",
};

"use client";

import { useState, useTransition } from "react";
import { submitOnboardingIntakeAction } from "@/app/actions";
import { DatePicker } from "@/app/(portal)/timeoff/timeoff-client";
import { DobInput } from "@/app/(portal)/admin/admin-client";

export function JoinForm({ token }: { token: string }) {
  const [name, setName] = useState("");
  const [personalEmail, setPersonalEmail] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [gender, setGender] = useState<"" | "FEMALE" | "MALE">("");
  const [joinDate, setJoinDate] = useState("");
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
    startT(async () => {
      const res = await submitOnboardingIntakeAction(token, { name, personalEmail, dateOfBirth, gender, joinDate });
      if (!res.ok) { setErr(res.message || "Couldn’t submit your details."); return; }
      setOk(res.message || "Thanks - we’ve got your details.");
    });
  }

  if (ok) {
    return <div className="badge-ok" style={{ ...banner, padding: "14px 16px", fontSize: 14, lineHeight: 1.6 }}>{ok}</div>;
  }

  return (
    <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {err && <div className="badge-err" style={banner}>{err}</div>}

      <div>
        <label style={labelStyle}>Full name</label>
        <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Doe" style={inputStyle} autoComplete="name" />
      </div>
      <div>
        <label style={labelStyle}>Personal email</label>
        <input required type="email" value={personalEmail} onChange={(e) => setPersonalEmail(e.target.value)} placeholder="jane@gmail.com" style={inputStyle} autoComplete="email" />
        <p className="faint" style={{ fontSize: 12, margin: "6px 0 0" }}>Your login details go here once your account is ready.</p>
      </div>
      <div>
        <label style={labelStyle}>Date of birth</label>
        <DobInput value={dateOfBirth} onChange={setDateOfBirth} selectStyle={inputStyle} />
      </div>
      <div>
        <label style={labelStyle}>Gender</label>
        <select required value={gender} onChange={(e) => setGender(e.target.value as typeof gender)} style={inputStyle}>
          <option value="">- Select -</option>
          <option value="FEMALE">Female</option>
          <option value="MALE">Male</option>
        </select>
      </div>
      <div>
        <label style={labelStyle}>Joining date</label>
        <DatePicker value={joinDate} onChange={setJoinDate} />
      </div>

      <button type="submit" className="btn" style={{ width: "100%", padding: "14px", marginTop: 6 }} disabled={pending}>
        {pending ? "Submitting…" : "Submit my details"}
      </button>
    </form>
  );
}

const labelStyle: React.CSSProperties = {
  display: "block", fontSize: 11, letterSpacing: ".14em", textTransform: "uppercase",
  fontWeight: 600, color: "var(--soft)", marginBottom: 6,
};
const inputStyle: React.CSSProperties = {
  width: "100%", fontFamily: "var(--font-sans)", fontSize: 14.5, color: "var(--ink)",
  background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 8, padding: "10px 12px", outline: "none",
};
const banner: React.CSSProperties = {
  display: "block", padding: "9px 12px", borderRadius: 8, fontSize: 12.5,
  textTransform: "none", letterSpacing: 0, fontWeight: 400,
};

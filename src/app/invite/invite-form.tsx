"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { acceptInviteAction } from "@/app/actions";
import { DatePicker } from "@/app/(portal)/timeoff/timeoff-client";
import { DobInput } from "@/app/(portal)/admin/admin-client";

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
    <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {err && <div className="badge-err" style={banner}>{err}</div>}
      {ok && <div className="badge-ok" style={banner}>{ok}</div>}

      <div>
        <label style={labelStyle}>Work email</label>
        <input value={email} readOnly style={{ ...inputStyle, color: "var(--soft)" }} />
      </div>
      <div>
        <label style={labelStyle}>Full name</label>
        <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Doe" style={inputStyle} autoComplete="name" />
      </div>
      <div>
        <label style={labelStyle}>Personal email</label>
        <input required type="email" value={personalEmail} onChange={(e) => setPersonalEmail(e.target.value)} placeholder="jane@gmail.com" style={inputStyle} autoComplete="email" />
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
      <div>
        <label style={labelStyle}>Choose a password</label>
        <input required type="password" autoComplete="new-password" value={pw}
          onChange={(e) => setPw(e.target.value)} placeholder="At least 8 characters" style={inputStyle} />
      </div>
      <div>
        <label style={labelStyle}>Confirm password</label>
        <input required type="password" autoComplete="new-password" value={confirm}
          onChange={(e) => setConfirm(e.target.value)} placeholder="Repeat it" style={inputStyle} />
      </div>

      <button type="submit" className="btn" style={{ width: "100%", padding: "14px", marginTop: 6 }} disabled={pending || !!ok}>
        {pending ? "Setting up…" : "Create my account"}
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

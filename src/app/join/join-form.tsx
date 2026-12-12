"use client";

import { useState, useTransition } from "react";
import { submitOnboardingIntakeAction } from "@/app/actions";
import { DatePicker } from "@/app/(portal)/timeoff/timeoff-client";
import { DobInput } from "@/app/(portal)/admin/admin-client";
import { kycSchema } from "@/lib/kyc";

const MAX_MB = 5;
const DOC_TYPES = "image/jpeg,image/png,image/webp,application/pdf";
const PHOTO_TYPES = "image/jpeg,image/png,image/webp";

type Kyc = {
  aadhaarNumber: string; panNumber: string; uan: string;
  bankName: string; accountNumber: string; accountNumberConfirm: string; ifsc: string; branchName: string;
  emergency1Name: string; emergency1Relation: string; emergency1Phone: string;
  emergency2Name: string; emergency2Relation: string; emergency2Phone: string;
};
const EMPTY_KYC: Kyc = {
  aadhaarNumber: "", panNumber: "", uan: "",
  bankName: "", accountNumber: "", accountNumberConfirm: "", ifsc: "", branchName: "",
  emergency1Name: "", emergency1Relation: "", emergency1Phone: "",
  emergency2Name: "", emergency2Relation: "", emergency2Phone: "",
};
type Files = { aadhaar: File | null; pan: File | null; photo: File | null };

export function JoinForm({ token }: { token: string }) {
  const [name, setName] = useState("");
  const [personalEmail, setPersonalEmail] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [gender, setGender] = useState<"" | "FEMALE" | "MALE">("");
  const [joinDate, setJoinDate] = useState("");
  const [kyc, setKyc] = useState<Kyc>(EMPTY_KYC);
  const [files, setFiles] = useState<Files>({ aadhaar: null, pan: null, photo: null });
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  const [pending, startT] = useTransition();

  const field = (k: keyof Kyc) => ({
    value: kyc[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setKyc({ ...kyc, [k]: e.target.value }),
    style: inputStyle,
  });

  function pickFile(kind: keyof Files, list: FileList | null) {
    const f = list?.[0] ?? null;
    if (f && f.size > MAX_MB * 1024 * 1024) {
      setErr(`That file is larger than ${MAX_MB} MB. Please upload a smaller photo or scan.`);
      setFiles({ ...files, [kind]: null });
      return;
    }
    setErr("");
    setFiles({ ...files, [kind]: f });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(""); setOk("");
    if (!name.trim()) return setErr("Enter your full name.");
    if (!personalEmail.trim()) return setErr("Enter your personal email.");
    if (!dateOfBirth) return setErr("Enter your date of birth.");
    if (!gender) return setErr("Choose your gender.");
    if (!joinDate) return setErr("Choose your joining date.");
    const checked = kycSchema.safeParse(kyc);
    if (!checked.success) return setErr(checked.error.issues[0]?.message ?? "Check your details.");
    if (!files.aadhaar) return setErr("Upload your Aadhaar card.");
    if (!files.pan) return setErr("Upload your PAN card.");
    if (!files.photo) return setErr("Upload a photo of yourself.");

    const form = new FormData();
    form.set("name", name); form.set("personalEmail", personalEmail); form.set("dateOfBirth", dateOfBirth);
    form.set("gender", gender); form.set("joinDate", joinDate);
    for (const [k, v] of Object.entries(kyc)) form.set(k, v);
    form.set("aadhaar", files.aadhaar); form.set("pan", files.pan); form.set("photo", files.photo);

    startT(async () => {
      const res = await submitOnboardingIntakeAction(token, form);
      if (!res.ok) { setErr(res.message || "Couldn’t submit your details."); return; }
      setOk(res.message || "Thanks - we’ve got your details.");
    });
  }

  if (ok) {
    return <div className="badge-ok" style={{ ...banner, padding: "14px 16px", fontSize: 14, lineHeight: 1.6 }}>{ok}</div>;
  }

  return (
    <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Section title="About you" />
      <div>
        <label style={labelStyle}>Full name</label>
        <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Doe" style={inputStyle} autoComplete="name" />
      </div>
      <div>
        <label style={labelStyle}>Personal email</label>
        <input required type="email" value={personalEmail} onChange={(e) => setPersonalEmail(e.target.value)} placeholder="jane@gmail.com" style={inputStyle} autoComplete="email" />
        <p className="faint" style={hint}>Your login details go here once your account is ready.</p>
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

      <Section title="Identity (KYC)" note="Used only for payroll and statutory records. Only Aydus admins can see these." />
      <div>
        <label style={labelStyle}>Aadhaar number</label>
        <input required inputMode="numeric" maxLength={14} placeholder="1234 5678 9012" autoComplete="off" {...field("aadhaarNumber")} />
      </div>
      <FileField label="Aadhaar card" accept={DOC_TYPES} file={files.aadhaar} onPick={(l) => pickFile("aadhaar", l)} hint="Photo or PDF of the front and back, up to 5 MB." />
      <div>
        <label style={labelStyle}>PAN number</label>
        <input required maxLength={10} placeholder="ABCDE1234F" autoComplete="off" {...field("panNumber")} style={{ ...inputStyle, textTransform: "uppercase" }} />
      </div>
      <FileField label="PAN card" accept={DOC_TYPES} file={files.pan} onPick={(l) => pickFile("pan", l)} hint="Photo or PDF, up to 5 MB." />
      <FileField label="Your photo" accept={PHOTO_TYPES} file={files.photo} onPick={(l) => pickFile("photo", l)} hint="A clear, recent passport-style photo (JPG or PNG)." />
      <div>
        <label style={labelStyle}>UAN for PF <span style={{ textTransform: "none", letterSpacing: 0, fontWeight: 400 }}>(if you have one)</span></label>
        <input inputMode="numeric" maxLength={14} placeholder="12-digit UAN" autoComplete="off" {...field("uan")} />
        <p className="faint" style={hint}>From a previous employer&rsquo;s PF. Leave blank if this is your first job.</p>
      </div>

      <Section title="Bank details" note="For your salary." />
      <div>
        <label style={labelStyle}>Bank name</label>
        <input required placeholder="HDFC Bank" {...field("bankName")} />
      </div>
      <div>
        <label style={labelStyle}>Account number</label>
        <input required inputMode="numeric" autoComplete="off" {...field("accountNumber")} />
      </div>
      <div>
        <label style={labelStyle}>Re-enter account number</label>
        <input required inputMode="numeric" autoComplete="off" onPaste={(e) => e.preventDefault()} {...field("accountNumberConfirm")} />
      </div>
      <div style={twoCol}>
        <div>
          <label style={labelStyle}>IFSC</label>
          <input required maxLength={11} placeholder="HDFC0001234" {...field("ifsc")} style={{ ...inputStyle, textTransform: "uppercase" }} />
        </div>
        <div>
          <label style={labelStyle}>Branch name</label>
          <input required placeholder="Indiranagar" {...field("branchName")} />
        </div>
      </div>

      {([1, 2] as const).map((n) => (
        <div key={n} style={{ display: "contents" }}>
          <Section title={`Emergency contact ${n}`} />
          <div>
            <label style={labelStyle}>Name</label>
            <input required {...field(`emergency${n}Name`)} />
          </div>
          <div style={twoCol}>
            <div>
              <label style={labelStyle}>Relationship</label>
              <input required placeholder="Mother, spouse…" {...field(`emergency${n}Relation`)} />
            </div>
            <div>
              <label style={labelStyle}>Phone number</label>
              <input required type="tel" placeholder="+91 98765 43210" autoComplete="off" {...field(`emergency${n}Phone`)} />
            </div>
          </div>
        </div>
      ))}

      {err && <div className="badge-err" style={banner}>{err}</div>}
      <button type="submit" className="btn" style={{ width: "100%", padding: "14px", marginTop: 6 }} disabled={pending}>
        {pending ? "Uploading and submitting…" : "Submit my details"}
      </button>
    </form>
  );
}

function Section({ title, note }: { title: string; note?: string }) {
  return (
    <div style={{ borderTop: "1px solid var(--line)", paddingTop: 18, marginTop: 6 }}>
      <h2 style={{ fontSize: 17, margin: 0 }}>{title}</h2>
      {note && <p className="faint" style={{ ...hint, marginTop: 4 }}>{note}</p>}
    </div>
  );
}

function FileField({ label, accept, file, onPick, hint: text }: { label: string; accept: string; file: File | null; onPick: (l: FileList | null) => void; hint: string }) {
  return (
    <div>
      <label style={labelStyle}>{label}</label>
      <label style={{ ...inputStyle, display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}>
        <span className="btn btn-ghost" style={{ padding: "4px 10px", fontSize: 13 }}>{file ? "Change" : "Choose file"}</span>
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: file ? "var(--ink)" : "var(--soft)" }}>
          {file ? file.name : "No file chosen"}
        </span>
        <input type="file" accept={accept} onChange={(e) => onPick(e.target.files)} style={{ position: "absolute", width: 1, height: 1, opacity: 0 }} />
      </label>
      <p className="faint" style={hint}>{text}</p>
    </div>
  );
}

const labelStyle: React.CSSProperties = {
  display: "block", fontSize: 11, letterSpacing: ".14em", textTransform: "uppercase",
  fontWeight: 600, color: "var(--soft)", marginBottom: 6,
};
const inputStyle: React.CSSProperties = {
  width: "100%", fontFamily: "var(--font-sans)", fontSize: 14.5, color: "var(--ink)",
  background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 8, padding: "10px 12px", outline: "none",
  position: "relative",
};
const hint: React.CSSProperties = { fontSize: 12, margin: "6px 0 0" };
const twoCol: React.CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 16 };
const banner: React.CSSProperties = {
  display: "block", padding: "9px 12px", borderRadius: 8, fontSize: 12.5,
  textTransform: "none", letterSpacing: 0, fontWeight: 400,
};

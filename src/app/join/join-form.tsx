"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { submitOnboardingIntakeAction, checkIfscAction } from "@/app/actions";
import { DatePicker } from "@/app/(portal)/timeoff/timeoff-client";
import { DobInput } from "@/app/(portal)/admin/admin-client";
import { kycSchema, COUNTRY_CODES } from "@/lib/kyc";

const MAX_MB = 5;
const DOC_TYPES = "image/jpeg,image/png,image/webp,application/pdf";
const PHOTO_TYPES = "image/jpeg,image/png,image/webp";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
const NAME_RE = /^[A-Za-z][A-Za-z .'-]*$/;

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
type Key = keyof Kyc | keyof Files | "name" | "personalEmail" | "dateOfBirth" | "gender" | "joinDate";

// What each box lets you type. Anything else is dropped as you type, so letters
// can't get into a phone number and Aadhaar can't run past 12 digits.
const onlyDigits = (max: number) => (v: string) => v.replace(/\D/g, "").slice(0, max);
const onlyCode = (max: number) => (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, max);
const onlyName = (v: string) => v.replace(/[^A-Za-z .'-]/g, "").replace(/\s{2,}/g, " ").slice(0, 80);
const onlyPlace = (v: string) => v.replace(/[^A-Za-z0-9 .&'(),-]/g, "").replace(/\s{2,}/g, " ").slice(0, 100);
// UAN: 12 digits, or N/A for someone who has never had a PF account.
const onlyUan = (v: string) => /[a-z/]/i.test(v) ? v.toUpperCase().replace(/[^NA/]/g, "").slice(0, 3) : onlyDigits(12)(v);
const FILTER: Partial<Record<keyof Kyc, (v: string) => string>> = {
  aadhaarNumber: onlyDigits(12), panNumber: onlyCode(10), uan: onlyUan,
  accountNumber: onlyDigits(18), accountNumberConfirm: onlyDigits(18), ifsc: onlyCode(11),
  bankName: onlyPlace, branchName: onlyPlace,
  emergency1Name: onlyName, emergency1Relation: onlyName, emergency2Name: onlyName, emergency2Relation: onlyName,
};
const groupAadhaar = (v: string) => v.replace(/(\d{4})(?=\d)/g, "$1 ");

// Order the fields appear in, so "submit" can jump to the first one that's wrong.
const ORDER: Key[] = [
  "name", "personalEmail", "dateOfBirth", "gender", "joinDate",
  "aadhaarNumber", "aadhaar", "panNumber", "pan", "photo", "uan",
  "bankName", "accountNumber", "accountNumberConfirm", "ifsc", "branchName",
  "emergency1Name", "emergency1Relation", "emergency1Phone", "emergency2Name", "emergency2Relation", "emergency2Phone",
];

export function JoinForm({ token, typeLabel }: { token: string; typeLabel: string }) {
  const [name, setName] = useState("");
  const [personalEmail, setPersonalEmail] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [gender, setGender] = useState<"" | "FEMALE" | "MALE">("");
  const [joinDate, setJoinDate] = useState("");
  const [kyc, setKyc] = useState<Kyc>(EMPTY_KYC);
  const [cc, setCc] = useState<{ 1: string; 2: string }>({ 1: "+91", 2: "+91" });
  const [phoneNum, setPhoneNum] = useState<{ 1: string; 2: string }>({ 1: "", 2: "" });
  const [files, setFiles] = useState<Files>({ aadhaar: null, pan: null, photo: null });
  const [fileErr, setFileErr] = useState<Partial<Record<keyof Files, string>>>({});
  const [touched, setTouched] = useState<Partial<Record<Key, boolean>>>({});
  const [tried, setTried] = useState(false);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  const [pending, startT] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  // A complete IFSC is looked up in the bank-branch register: real ones fill
  // in the bank and branch, made-up ones are flagged.
  const [ifscCheck, setIfscCheck] = useState<{ code: string; status: "checking" | "ok" | "notfound" | "unknown"; bank?: string; branch?: string } | null>(null);
  useEffect(() => {
    const code = kyc.ifsc;
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(code)) { setIfscCheck(null); return; }
    let live = true;
    setIfscCheck({ code, status: "checking" });
    checkIfscAction(code).then((r) => {
      if (!live) return;
      setIfscCheck(r.status === "ok" ? { code, status: "ok", bank: r.bank, branch: r.branch } : { code, status: r.status });
      if (r.status === "ok") {
        setKyc((k) => ({
          ...k,
          bankName: k.bankName || r.bank.replace(/[^A-Za-z0-9 .&'(),-]/g, "").slice(0, 100),
          branchName: k.branchName || r.branch.replace(/[^A-Za-z0-9 .&'(),-]/g, "").slice(0, 100),
        }));
      }
    }).catch(() => { if (live) setIfscCheck({ code, status: "unknown" }); });
    return () => { live = false; };
  }, [kyc.ifsc]);

  const kycFull: Kyc = { ...kyc, emergency1Phone: phoneNum[1] ? `${cc[1]} ${phoneNum[1]}` : "", emergency2Phone: phoneNum[2] ? `${cc[2]} ${phoneNum[2]}` : "" };

  // Every problem, worked out fresh on each keystroke. Only shown for fields
  // you've left (or all of them once you've pressed Submit).
  const errors = useMemo(() => {
    const e: Partial<Record<Key, string>> = {};
    const n = name.trim();
    if (!n) e.name = "Enter your full name.";
    else if (n.length < 2 || !NAME_RE.test(n)) e.name = "Names can only have letters, spaces, dots and hyphens.";
    if (!personalEmail.trim()) e.personalEmail = "Enter your personal email.";
    else if (!EMAIL_RE.test(personalEmail.trim())) e.personalEmail = "That email doesn't look right.";
    else if (/@aydus\.co$/i.test(personalEmail.trim())) e.personalEmail = "Use a personal email, not an @aydus.co one.";
    if (!dateOfBirth) e.dateOfBirth = "Choose your date of birth.";
    if (!gender) e.gender = "Choose one.";
    if (!joinDate) e.joinDate = "Choose your joining date.";
    const r = kycSchema.safeParse(kycFull);
    if (!r.success) for (const i of r.error.issues) { const k = i.path[0] as Key; if (k && !e[k]) e[k] = i.message; }
    // The match and different-numbers checks only run once every field is valid; run them here too so they show straight away.
    if (!e.accountNumberConfirm && kyc.accountNumberConfirm && kyc.accountNumber !== kyc.accountNumberConfirm) e.accountNumberConfirm = "The two account numbers don't match.";
    if (!e.emergency2Phone && phoneNum[2] && `${cc[1]}${phoneNum[1]}` === `${cc[2]}${phoneNum[2]}`) e.emergency2Phone = "Give two different emergency contact numbers.";
    if (!e.ifsc && ifscCheck?.code === kyc.ifsc && ifscCheck.status === "notfound") e.ifsc = "This IFSC doesn't match any bank branch. Check it on your cheque book or bank app.";
    for (const k of ["aadhaar", "pan", "photo"] as const) {
      if (fileErr[k]) e[k] = fileErr[k];
      else if (!files[k]) e[k] = k === "photo" ? "Upload a photo of yourself." : `Upload your ${k === "pan" ? "PAN" : "Aadhaar"} card.`;
    }
    return e;
  }, [name, personalEmail, dateOfBirth, gender, joinDate, kycFull.emergency1Phone, kycFull.emergency2Phone, kyc, files, fileErr, ifscCheck]); // eslint-disable-line react-hooks/exhaustive-deps

  const show = (k: Key) => (tried || touched[k] ? errors[k] : undefined);
  const leave = (k: Key) => () => setTouched((t) => ({ ...t, [k]: true }));

  const field = (k: keyof Kyc) => ({
    id: k,
    value: k === "aadhaarNumber" ? groupAadhaar(kyc[k]) : kyc[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setKyc({ ...kyc, [k]: (FILTER[k] ?? ((v: string) => v))(e.target.value) }),
    onBlur: leave(k),
    "aria-invalid": !!show(k),
    style: show(k) ? inputErr : inputStyle,
  });

  function pickFile(kind: keyof Files, list: FileList | null) {
    const f = list?.[0] ?? null;
    setTouched((t) => ({ ...t, [kind]: true }));
    const okTypes = (kind === "photo" ? PHOTO_TYPES : DOC_TYPES).split(",");
    if (f && !okTypes.includes(f.type)) {
      setFileErr({ ...fileErr, [kind]: kind === "photo" ? "Upload a JPG, PNG or WebP photo." : "Upload a JPG, PNG, WebP or PDF." });
      setFiles({ ...files, [kind]: null });
      return;
    }
    if (f && f.size > MAX_MB * 1024 * 1024) {
      setFileErr({ ...fileErr, [kind]: `That file is larger than ${MAX_MB} MB. Upload a smaller photo or scan.` });
      setFiles({ ...files, [kind]: null });
      return;
    }
    setFileErr({ ...fileErr, [kind]: undefined });
    setFiles({ ...files, [kind]: f });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(""); setOk(""); setTried(true);
    const first = ORDER.find((k) => errors[k]);
    if (first) {
      const count = ORDER.filter((k) => errors[k]).length;
      setErr(count === 1 ? "One field needs fixing - it's marked in red." : `${count} fields need fixing - they're marked in red.`);
      const el = formRef.current?.querySelector<HTMLElement>(`[data-f="${first}"]`);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
      el?.querySelector<HTMLElement>("input,select")?.focus({ preventScroll: true });
      return;
    }

    const form = new FormData();
    form.set("name", name.trim()); form.set("personalEmail", personalEmail.trim()); form.set("dateOfBirth", dateOfBirth);
    form.set("gender", gender); form.set("joinDate", joinDate);
    for (const [k, v] of Object.entries(kycFull)) form.set(k, v);
    form.set("aadhaar", files.aadhaar!); form.set("pan", files.pan!); form.set("photo", files.photo!);

    startT(async () => {
      // A page opened before an app update can't reach the updated server (and a
      // dropped connection throws too). Say what happened instead of crashing;
      // nothing was sent, so the link still works.
      let res: Awaited<ReturnType<typeof submitOnboardingIntakeAction>>;
      try {
        res = await submitOnboardingIntakeAction(token, form);
      } catch (e) {
        const offline = /failed to fetch|networkerror|load failed|network request failed/i.test(String(e));
        setErr(!offline
          ? "This page was updated while you were filling it in, so nothing was sent. Please reload the page and submit again (you'll need to attach the files again)."
          : "Couldn't reach the server, so nothing was sent. Check your connection and press Submit again.");
        return;
      }
      if (!res.ok) { setErr(res.message || "Couldn't submit your details. Try again."); return; }
      setOk(personalEmail.trim().toLowerCase());
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  // Done: just the thank-you under the logo, nothing else on the page.
  if (ok) {
    return (
      <div style={{ textAlign: "center", padding: "8px 0 4px" }}>
        <h1 style={{ fontSize: 26, marginBottom: 12 }}>Thanks, we&rsquo;ve got your details.</h1>
        <p className="serif muted" style={{ fontSize: 16, lineHeight: 1.5, margin: 0 }}>
          You&rsquo;ll be notified soon at <b style={{ color: "var(--ink, inherit)" }}>{ok}</b>.
        </p>
      </div>
    );
  }

  return (
    <>
    <h1 style={{ fontSize: 30, marginBottom: 12 }}>Welcome to Aydus</h1>
    <p className="serif muted" style={{ fontSize: 16.5, lineHeight: 1.5, margin: "0 0 8px" }}>
      Fill in your details to get started. Keep your Aadhaar, PAN, a photo and bank details handy.
    </p>
    <p className="faint" style={{ fontSize: 13, margin: "0 0 26px" }}>{typeLabel}</p>
    <form ref={formRef} onSubmit={submit} noValidate style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Section title="About you" />
      <Row k="name" label="Full name" error={show("name")}>
        <input id="name" value={name} onChange={(e) => setName(onlyName(e.target.value))} onBlur={leave("name")} placeholder="As on your PAN card"
          style={show("name") ? inputErr : inputStyle} autoComplete="name" aria-invalid={!!show("name")} />
      </Row>
      <Row k="personalEmail" label="Personal email" error={show("personalEmail")} hint="Your login details will be sent here.">
        <input id="personalEmail" type="email" value={personalEmail} onChange={(e) => setPersonalEmail(e.target.value.replace(/\s/g, ""))} onBlur={leave("personalEmail")}
          placeholder="you@gmail.com" style={show("personalEmail") ? inputErr : inputStyle} autoComplete="email" aria-invalid={!!show("personalEmail")} />
      </Row>
      <Row k="dateOfBirth" label="Date of birth" error={show("dateOfBirth")}>
        <div onBlur={leave("dateOfBirth")}><DobInput value={dateOfBirth} onChange={setDateOfBirth} selectStyle={inputStyle} /></div>
      </Row>
      <div style={twoCol}>
        <Row k="gender" label="Gender" error={show("gender")}>
          <select id="gender" value={gender} onChange={(e) => { setGender(e.target.value as typeof gender); setTouched((t) => ({ ...t, gender: true })); }}
            style={show("gender") ? inputErr : inputStyle} aria-invalid={!!show("gender")}>
            <option value="">Select</option>
            <option value="FEMALE">Female</option>
            <option value="MALE">Male</option>
          </select>
        </Row>
        <Row k="joinDate" label="Joining date" error={show("joinDate")}>
          <div onBlur={leave("joinDate")}><DatePicker value={joinDate} onChange={setJoinDate} /></div>
        </Row>
      </div>

      <Section title="Identity" note="Only Aydus admins can see these." />
      <div style={twoCol}>
        <Row k="aadhaarNumber" label="Aadhaar number" error={show("aadhaarNumber")}>
          <input inputMode="numeric" placeholder="1234 5678 9012" autoComplete="off" {...field("aadhaarNumber")} />
        </Row>
        <Row k="panNumber" label="PAN" error={show("panNumber")}>
          <input placeholder="ABCPE1234F" autoComplete="off" autoCapitalize="characters" {...field("panNumber")} />
        </Row>
      </div>
      <div style={twoCol}>
        <FileField k="aadhaar" label="Aadhaar card" accept={DOC_TYPES} file={files.aadhaar} onPick={(l) => pickFile("aadhaar", l)} hint="Front and back. JPG, PNG or PDF, up to 5 MB." error={show("aadhaar")} />
        <FileField k="pan" label="PAN card" accept={DOC_TYPES} file={files.pan} onPick={(l) => pickFile("pan", l)} hint="JPG, PNG or PDF, up to 5 MB." error={show("pan")} />
      </div>
      <div style={twoCol}>
        <FileField k="photo" label="Your photo" accept={PHOTO_TYPES} file={files.photo} onPick={(l) => pickFile("photo", l)} hint="Recent, passport style. JPG or PNG." error={show("photo")} />
        <Row k="uan" label="UAN (PF number)" error={show("uan")} hint="12 digits, on your PF passbook or old salary slip. No UAN yet? Write N/A.">
          <input placeholder="100123456789 or N/A" autoComplete="off" {...field("uan")} />
        </Row>
      </div>

      <Section title="Bank details" note="Where your salary goes." />
      <div style={twoCol}>
        <Row k="bankName" label="Bank name" error={show("bankName")}>
          <input placeholder="HDFC Bank" {...field("bankName")} />
        </Row>
        <Row k="branchName" label="Branch" error={show("branchName")}>
          <input placeholder="Indiranagar" {...field("branchName")} />
        </Row>
      </div>
      <div style={twoCol}>
        <Row k="accountNumber" label="Account number" error={show("accountNumber")}>
          <input inputMode="numeric" autoComplete="off" {...field("accountNumber")} />
        </Row>
        <Row k="accountNumberConfirm" label="Re-enter account number" error={show("accountNumberConfirm")}>
          <input inputMode="numeric" autoComplete="off" onPaste={(e) => e.preventDefault()} {...field("accountNumberConfirm")} />
        </Row>
      </div>
      <Row k="ifsc" label="IFSC" error={show("ifsc") ?? (ifscCheck?.status === "notfound" && ifscCheck.code === kyc.ifsc ? errors.ifsc : undefined)}
        hint={ifscCheck?.code === kyc.ifsc && ifscCheck.status === "checking" ? "Checking…"
          : ifscCheck?.code === kyc.ifsc && ifscCheck.status === "ok" ? `✓ ${ifscCheck.bank}, ${ifscCheck.branch}`
          : "On your cheque book or bank app."}>
        <input placeholder="HDFC0001234" autoCapitalize="characters" {...field("ifsc")} />
      </Row>

      {([1, 2] as const).map((n) => {
        const pk = `emergency${n}Phone` as const;
        return (
          <div key={n} style={{ display: "contents" }}>
            <Section title={`Emergency contact ${n}`} />
            <div style={twoCol}>
              <Row k={`emergency${n}Name`} label="Name" error={show(`emergency${n}Name`)}>
                <input {...field(`emergency${n}Name`)} />
              </Row>
              <Row k={`emergency${n}Relation`} label="Relationship" error={show(`emergency${n}Relation`)}>
                <input placeholder="Mother, spouse…" {...field(`emergency${n}Relation`)} />
              </Row>
            </div>
            <Row k={pk} label="Phone number" error={show(pk)}>
              <div style={{ display: "grid", gridTemplateColumns: "150px 1fr", gap: 8 }}>
                <select aria-label="Country code" value={cc[n]} onChange={(e) => { setCc({ ...cc, [n]: e.target.value }); setPhoneNum({ ...phoneNum, [n]: phoneNum[n].slice(0, e.target.value === "+91" ? 10 : 12) }); }}
                  style={inputStyle}>
                  {COUNTRY_CODES.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
                </select>
                <input id={pk} type="tel" inputMode="numeric" autoComplete="off" placeholder={cc[n] === "+91" ? "98765 43210" : "Phone number"}
                  value={phoneNum[n]} onChange={(e) => setPhoneNum({ ...phoneNum, [n]: onlyDigits(cc[n] === "+91" ? 10 : 12)(e.target.value) })}
                  onBlur={leave(pk)} style={show(pk) ? inputErr : inputStyle} aria-invalid={!!show(pk)} />
              </div>
            </Row>
          </div>
        );
      })}

      {err && <div className="badge-err" role="alert" style={banner}>{err}</div>}
      <button type="submit" className="btn" style={{ width: "100%", padding: "14px", marginTop: 6 }} disabled={pending}>
        {pending ? "Uploading and submitting…" : "Submit my details"}
      </button>
      <p className="faint" style={{ ...hint, textAlign: "center", marginTop: -4 }}>All fields are required.</p>
    </form>
    </>
  );
}

function Row({ k, label, error, hint: text, children }: { k: string; label: string; error?: string; hint?: string; children: React.ReactNode }) {
  return (
    <div data-f={k} style={{ minWidth: 0 }}>
      <label htmlFor={k} style={labelStyle}>{label}</label>
      {children}
      {error ? <p role="alert" style={errText}>{error}</p> : text ? <p className="faint" style={hint}>{text}</p> : null}
    </div>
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

function FileField({ k, label, accept, file, onPick, hint: text, error }: { k: string; label: string; accept: string; file: File | null; onPick: (l: FileList | null) => void; hint: string; error?: string }) {
  return (
    <div data-f={k} style={{ minWidth: 0 }}>
      <label style={labelStyle}>{label}</label>
      <label style={{ ...(error ? inputErr : inputStyle), display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}>
        <span className="btn btn-ghost" style={{ padding: "4px 10px", fontSize: 13, flexShrink: 0 }}>{file ? "Change" : "Choose file"}</span>
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: file ? "var(--ink)" : "var(--soft)" }}>
          {file ? file.name : "No file chosen"}
        </span>
        <input type="file" accept={accept} onChange={(e) => onPick(e.target.files)} style={{ position: "absolute", width: 1, height: 1, opacity: 0 }} />
      </label>
      {error ? <p role="alert" style={errText}>{error}</p> : <p className="faint" style={hint}>{text}</p>}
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
  position: "relative", minHeight: 42, boxSizing: "border-box",
};
const inputErr: React.CSSProperties = { ...inputStyle, borderColor: "#C2410C", boxShadow: "0 0 0 3px rgba(194,65,12,.12)" };
const hint: React.CSSProperties = { fontSize: 12, margin: "6px 0 0" };
const errText: React.CSSProperties = { fontSize: 12, margin: "6px 0 0", color: "#C2410C", fontWeight: 500 };
const twoCol: React.CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16, alignItems: "start" };
const banner: React.CSSProperties = {
  display: "block", padding: "9px 12px", borderRadius: 8, fontSize: 12.5,
  textTransform: "none", letterSpacing: 0, fontWeight: 400,
};

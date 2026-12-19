"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { submitOnboardingIntakeAction, checkIfscAction } from "@/app/actions";
import { DatePicker } from "@/app/(portal)/timeoff/timeoff-client";
import { DobInput } from "@/app/(portal)/admin/admin-client";
import { kycSchema, COUNTRY_CODES } from "@/lib/kyc";
import { AuthTitle, AuthBanner } from "@/app/login/auth-ui";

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

export function JoinForm({ token }: { token: string; typeLabel?: string }) {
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
    className: show(k) ? "rda-input is-bad" : "rda-input",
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
      <div className="rda-join-done">
        <AuthTitle title="Thanks, we’ve got your details." sub={<>You&rsquo;ll be notified soon at <b>{ok}</b>.</>} />
      </div>
    );
  }

  return (
    <>
    <AuthTitle title="Welcome to Aydus" sub="Fill in your details to get started. Keep your Aadhaar, PAN, a photo and bank details handy." />
    <form ref={formRef} onSubmit={submit} noValidate className="rda-join">
      <Section title="About you">
        <Row k="name" label="Full name" error={show("name")}>
          <input id="name" value={name} onChange={(e) => setName(onlyName(e.target.value))} onBlur={leave("name")} placeholder="As on your PAN card"
            className={show("name") ? "rda-input is-bad" : "rda-input"} autoComplete="name" aria-invalid={!!show("name")} />
        </Row>
        <Row k="personalEmail" label="Personal email" error={show("personalEmail")} hint="Your login details will be sent here.">
          <input id="personalEmail" type="email" value={personalEmail} onChange={(e) => setPersonalEmail(e.target.value.replace(/\s/g, ""))} onBlur={leave("personalEmail")}
            placeholder="you@gmail.com" className={show("personalEmail") ? "rda-input is-bad" : "rda-input"} autoComplete="email" aria-invalid={!!show("personalEmail")} />
        </Row>
        <Row k="dateOfBirth" label="Date of birth" error={show("dateOfBirth")}>
          <div onBlur={leave("dateOfBirth")}><DobInput value={dateOfBirth} onChange={setDateOfBirth} selectStyle={show("dateOfBirth") ? DOB_BAD : DOB_SELECT} /></div>
        </Row>
        <Row k="gender" label="Gender" error={show("gender")}>
          <select id="gender" value={gender} onChange={(e) => { setGender(e.target.value as typeof gender); setTouched((t) => ({ ...t, gender: true })); }}
            className={show("gender") ? "rda-input rda-select is-bad" : "rda-input rda-select"} aria-invalid={!!show("gender")}>
            <option value="">Select</option>
            <option value="FEMALE">Female</option>
            <option value="MALE">Male</option>
          </select>
        </Row>
        <Row k="joinDate" label="Joining date" error={show("joinDate")}>
          <div onBlur={leave("joinDate")} className={show("joinDate") ? "rda-date-bad" : undefined}><DatePicker flow value={joinDate} onChange={setJoinDate} placeholder="Day / Month / Year" /></div>
        </Row>
      </Section>

      <Section title="Identity" note="Only Aydus admins can see these.">
        <Row k="aadhaarNumber" label="Aadhaar number" error={show("aadhaarNumber")}>
          <input inputMode="numeric" placeholder="1234 5678 9012" autoComplete="off" {...field("aadhaarNumber")} />
        </Row>
        <Row k="panNumber" label="PAN" error={show("panNumber")}>
          <input placeholder="ABCPE1234F" autoComplete="off" autoCapitalize="characters" {...field("panNumber")} />
        </Row>
        <FileField k="aadhaar" label="Aadhaar card" accept={DOC_TYPES} file={files.aadhaar} onPick={(l) => pickFile("aadhaar", l)} hint="Front and back. JPG, PNG or PDF, up to 5 MB." error={show("aadhaar")} />
        <FileField k="pan" label="PAN card" accept={DOC_TYPES} file={files.pan} onPick={(l) => pickFile("pan", l)} hint="JPG, PNG or PDF, up to 5 MB." error={show("pan")} />
        <FileField k="photo" label="Your photo" accept={PHOTO_TYPES} file={files.photo} onPick={(l) => pickFile("photo", l)} hint="Recent, passport style. JPG or PNG." error={show("photo")} />
        <Row k="uan" label="UAN (PF number)" error={show("uan")} hint="12 digits, on your PF passbook or old salary slip. No UAN yet? Write N/A.">
          <input placeholder="100123456789 or N/A" autoComplete="off" {...field("uan")} />
        </Row>
      </Section>

      <Section title="Bank details" note="Where your salary goes.">
        <Row k="bankName" label="Bank name" error={show("bankName")}>
          <input placeholder="HDFC Bank" {...field("bankName")} />
        </Row>
        <Row k="branchName" label="Branch" error={show("branchName")}>
          <input placeholder="Indiranagar" {...field("branchName")} />
        </Row>
        <Row k="accountNumber" label="Account number" error={show("accountNumber")}>
          <input inputMode="numeric" autoComplete="off" {...field("accountNumber")} />
        </Row>
        <Row k="accountNumberConfirm" label="Re-enter account number" error={show("accountNumberConfirm")}>
          <input inputMode="numeric" autoComplete="off" onPaste={(e) => e.preventDefault()} {...field("accountNumberConfirm")} />
        </Row>
        <Row k="ifsc" label="IFSC" error={show("ifsc") ?? (ifscCheck?.status === "notfound" && ifscCheck.code === kyc.ifsc ? errors.ifsc : undefined)}
          hint={ifscCheck?.code === kyc.ifsc && ifscCheck.status === "checking" ? "Checking…"
            : ifscCheck?.code === kyc.ifsc && ifscCheck.status === "ok" ? `✓ ${ifscCheck.bank}, ${ifscCheck.branch}`
            : "On your cheque book or bank app."}>
          <input placeholder="HDFC0001234" autoCapitalize="characters" {...field("ifsc")} />
        </Row>
      </Section>

      {([1, 2] as const).map((n) => {
        const pk = `emergency${n}Phone` as const;
        return (
          <Section key={n} title={`Emergency contact ${n}`}>
            <Row k={`emergency${n}Name`} label="Name" error={show(`emergency${n}Name`)}>
              <input {...field(`emergency${n}Name`)} />
            </Row>
            <Row k={`emergency${n}Relation`} label="Relationship" error={show(`emergency${n}Relation`)}>
              <input placeholder="Mother, spouse…" {...field(`emergency${n}Relation`)} />
            </Row>
            <Row k={pk} label="Phone number" error={show(pk)}>
              <div className="rda-phone">
                <select aria-label="Country code" value={cc[n]} className="rda-input rda-select" onChange={(e) => { setCc({ ...cc, [n]: e.target.value }); setPhoneNum({ ...phoneNum, [n]: phoneNum[n].slice(0, e.target.value === "+91" ? 10 : 12) }); }}>
                  {COUNTRY_CODES.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
                </select>
                <input id={pk} type="tel" inputMode="numeric" autoComplete="off" placeholder={cc[n] === "+91" ? "98765 43210" : "Phone number"}
                  value={phoneNum[n]} onChange={(e) => setPhoneNum({ ...phoneNum, [n]: onlyDigits(cc[n] === "+91" ? 10 : 12)(e.target.value) })}
                  onBlur={leave(pk)} className={show(pk) ? "rda-input is-bad" : "rda-input"} aria-invalid={!!show(pk)} />
              </div>
            </Row>
          </Section>
        );
      })}

      {err && <AuthBanner kind="err">{err}</AuthBanner>}
      <div className="rda-join-foot">
        <span className="rda-hint">All fields are required.</span>
        <button type="submit" className="pg-btn primary" disabled={pending}>
          {pending ? "Uploading and submitting…" : "Submit my details"}
        </button>
      </div>
    </form>
    </>
  );
}

function Row({ k, label, error, hint: text, children }: { k: string; label: string; error?: string; hint?: string; children: React.ReactNode }) {
  return (
    <div data-f={k} className="rda-field">
      <label htmlFor={k}>{label}</label>
      {children}
      {error ? <p role="alert" className="rda-join-err">{error}</p> : text ? <p className="rda-hint rda-join-hint">{text}</p> : null}
    </div>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <div className="rda-join-sec">
      <div>
        <h2 className="rda-join-h">{title}</h2>
        {note && <p className="rda-hint rda-join-hint">{note}</p>}
      </div>
      <div className="rda-join-grid">{children}</div>
    </div>
  );
}

const UPLOAD = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M4 20h16" /></svg>;

function FileField({ k, label, accept, file, onPick, hint: text, error }: { k: string; label: string; accept: string; file: File | null; onPick: (l: FileList | null) => void; hint: string; error?: string }) {
  return (
    <div data-f={k} className="rda-field">
      <span>{label}</span>
      <label className={`rda-drop${error ? " is-bad" : ""}${file ? " has-file" : ""}`}>
        {file ? (
          <>
            <span className="rda-drop-name">{file.name}</span>
            <span className="rda-drop-change">Change</span>
          </>
        ) : <>{UPLOAD}Upload</>}
        <input type="file" accept={accept} onChange={(e) => onPick(e.target.files)} aria-label={label} />
      </label>
      {error ? <p role="alert" className="rda-join-err">{error}</p> : <p className="rda-hint rda-join-hint">{text}</p>}
    </div>
  );
}

// The date-of-birth dropdowns take inline styles.
const DOB_SELECT: React.CSSProperties = {
  height: 36, boxSizing: "border-box", padding: "0 8px", border: "1px solid #E2E8F0", borderRadius: 6, background: "#fff",
  font: "400 13.5px var(--font-text)", color: "#0F172A", outline: "none",
};
const DOB_BAD: React.CSSProperties = { ...DOB_SELECT, borderColor: "#F04438" };

"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { submitOnboardingIntakeAction, checkIfscAction } from "@/app/actions";
import { DatePicker } from "@/app/(portal)/timeoff/timeoff-client";
import { DobInput } from "@/app/(portal)/admin/admin-client";
import { Select } from "@/app/(portal)/ui";
import { kycSchema, COUNTRY_CODES } from "@/lib/kyc";
import { AuthTitle, AuthBanner } from "@/app/login/auth-ui";
import { AgreementDocument } from "@/app/agreement-view";
import { agreementBlocks, missingFields, joinValues, COMPANY_LEGAL_NAME, type CustomField } from "@/lib/agreements";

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
type Key = keyof Kyc | keyof Files | "name" | "personalEmail" | "dateOfBirth" | "gender" | "joinDate" | "permanentAddress";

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
  "name", "personalEmail", "dateOfBirth", "gender", "joinDate", "permanentAddress",
  "aadhaarNumber", "aadhaar", "panNumber", "pan", "photo", "uan",
  "bankName", "accountNumber", "accountNumberConfirm", "ifsc", "branchName",
  "emergency1Name", "emergency1Relation", "emergency1Phone", "emergency2Name", "emergency2Relation", "emergency2Phone",
];

/** The agreement this link's employment type signs, when one is switched on. */
export type JoinAgreement = {
  version: number; title: string; body: string; signatoryName: string; signatoryTitle: string;
  employmentType: string; designation: string | null; custom: Record<string, string>; customFields: CustomField[];
} | null;

export function JoinForm({ token, agreement = null }: { token: string; typeLabel?: string; agreement?: JoinAgreement }) {
  // Details first; then, when there's an agreement, read it and sign.
  const [step, setStep] = useState<"details" | "agreement">("details");
  const [name, setName] = useState("");
  const [personalEmail, setPersonalEmail] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [gender, setGender] = useState<"" | "FEMALE" | "MALE">("");
  const [joinDate, setJoinDate] = useState("");
  const [permanentAddress, setPermanentAddress] = useState("");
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
    if (permanentAddress.trim().length < 10) e.permanentAddress = "Enter your full permanent address, with city and PIN code.";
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
  }, [name, personalEmail, dateOfBirth, gender, joinDate, permanentAddress, kycFull.emergency1Phone, kycFull.emergency2Phone, kyc, files, fileErr, ifscCheck]); // eslint-disable-line react-hooks/exhaustive-deps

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
    if (agreement) {
      setStep("agreement");
      window.scrollTo({ top: 0 });
      return;
    }
    send();
  }

  /** Sends the details (and, from the agreement step, the signature). */
  function send(addSignature?: (form: FormData) => void) {
    setErr("");
    const form = new FormData();
    form.set("name", name.trim()); form.set("personalEmail", personalEmail.trim()); form.set("dateOfBirth", dateOfBirth);
    form.set("gender", gender); form.set("joinDate", joinDate); form.set("permanentAddress", permanentAddress.trim());
    for (const [k, v] of Object.entries(kycFull)) form.set(k, v);
    form.set("aadhaar", files.aadhaar!); form.set("pan", files.pan!); form.set("photo", files.photo!);
    addSignature?.(form);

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

  if (agreement && step === "agreement") {
    return (
      <AgreementStep
        agreement={agreement}
        values={joinValues({
          name, personalEmail, dateOfBirth, joinDate, pan: kyc.panNumber, designation: agreement.designation,
          employmentType: agreement.employmentType, signatoryName: agreement.signatoryName, signatoryTitle: agreement.signatoryTitle, custom: agreement.custom,
          customFields: agreement.customFields, aadhaar: kyc.aadhaarNumber, permanentAddress,
          workEmail: "your new @aydus.co email (set when you submit)",
        })}
        name={name.trim()}
        pending={pending}
        err={err}
        onBack={() => { setErr(""); setStep("details"); window.scrollTo({ top: 0 }); }}
        onSubmit={(add) => send((f) => { f.set("agreementVersion", String(agreement.version)); add(f); })}
      />
    );
  }

  return (
    <>
    <AuthTitle title="Welcome to Aydus" sub="Fill in your details to get started. Keep your Aadhaar, PAN, a photo and bank details handy." />
    {agreement && <Steps on={1} />}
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
          <div onBlur={leave("dateOfBirth")}><DobInput value={dateOfBirth} onChange={setDateOfBirth} invalid={!!show("dateOfBirth")} /></div>
        </Row>
        <Row k="gender" label="Gender" error={show("gender")}>
          <Select id="gender" aria-label="Gender" value={gender} placeholder="Select" className={show("gender") ? "adm2-bad" : ""}
            options={[{ value: "FEMALE", label: "Female" }, { value: "MALE", label: "Male" }]}
            onChange={(v) => { setGender(v as typeof gender); setTouched((t) => ({ ...t, gender: true })); }} />
        </Row>
        <Row k="joinDate" label="Joining date" error={show("joinDate")}>
          <div onBlur={leave("joinDate")} className={show("joinDate") ? "rda-date-bad" : undefined}><DatePicker flow value={joinDate} onChange={setJoinDate} placeholder="Day / Month / Year" /></div>
        </Row>
        <Row k="permanentAddress" label="Permanent address" error={show("permanentAddress")} hint="House, street, city, state and PIN code.">
          <textarea id="permanentAddress" rows={3} value={permanentAddress} maxLength={400} onChange={(e) => setPermanentAddress(e.target.value)} onBlur={leave("permanentAddress")}
            className={show("permanentAddress") ? "rda-input is-bad" : "rda-input"} style={{ height: "auto", minHeight: 76, paddingTop: 10, resize: "vertical" }}
            autoComplete="street-address" aria-invalid={!!show("permanentAddress")} />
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
                <Select aria-label="Country code" value={cc[n]} menuMinWidth={200}
                  options={COUNTRY_CODES.map((c) => ({ value: c.code, label: c.label }))}
                  onChange={(v) => { setCc({ ...cc, [n]: v }); setPhoneNum({ ...phoneNum, [n]: phoneNum[n].slice(0, v === "+91" ? 10 : 12) }); }} />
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
          {pending ? "Uploading and submitting…" : agreement ? "Next: your agreement" : "Submit my details"}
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


function Steps({ on }: { on: 1 | 2 }) {
  return (
    <div className="agr-steps" aria-label={`Step ${on} of 2`}>
      <span className={on === 1 ? "on" : ""}><b>1</b>Your details</span>
      <span aria-hidden="true">›</span>
      <span className={on === 2 ? "on" : ""}><b>2</b>Agreement</span>
    </div>
  );
}

/**
 * Step 2: the agreement for their employment type, already filled in with
 * what they typed. They sign on screen (draw or type their name), or print
 * it, sign on paper and upload the scan.
 */
function AgreementStep({ agreement, values, name, pending, err, onBack, onSubmit }: {
  agreement: NonNullable<JoinAgreement>;
  values: Record<string, string>;
  name: string;
  pending: boolean;
  err: string;
  onBack: () => void;
  onSubmit: (add: (f: FormData) => void) => void;
}) {
  const blocks = useMemo(() => agreementBlocks(agreement.title, agreement.body, values), [agreement, values]);
  const missing = missingFields(blocks);
  const [mode, setMode] = useState<"draw" | "type" | "upload">("draw");
  const [drawn, setDrawn] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [scan, setScan] = useState<File | null>(null);
  const [agree, setAgree] = useState(false);
  const [localErr, setLocalErr] = useState("");

  function submit() {
    setLocalErr("");
    if (missing.length) { setLocalErr("Your agreement is missing some details. Ask whoever sent you this link for a new one."); return; }
    if (mode === "draw" && !drawn) { setLocalErr("Draw your signature in the box."); return; }
    if (mode === "type" && typed.trim().replace(/\s+/g, " ").toLowerCase() !== name.replace(/\s+/g, " ").toLowerCase()) {
      setLocalErr(`Type your full name exactly as above: ${name}.`); return;
    }
    if (mode === "upload" && !scan) { setLocalErr("Upload the signed agreement."); return; }
    if (mode !== "upload" && !agree) { setLocalErr("Tick the box to confirm you agree."); return; }
    onSubmit((f) => {
      if (mode === "upload") { f.set("agreementMethod", "UPLOADED"); f.set("agreementFile", scan!); return; }
      f.set("agreementAccepted", "yes");
      if (mode === "draw") { f.set("agreementMethod", "DRAWN"); f.set("signatureImage", drawn!); }
      else { f.set("agreementMethod", "TYPED"); f.set("signatureTyped", typed.trim()); }
    });
  }

  function pickScan(list: FileList | null) {
    const f = list?.[0] ?? null;
    if (f && !DOC_TYPES.split(",").includes(f.type)) { setLocalErr("Upload a PDF, JPG, PNG or WebP."); setScan(null); return; }
    if (f && f.size > MAX_MB * 1024 * 1024) { setLocalErr(`That file is larger than ${MAX_MB} MB.`); setScan(null); return; }
    setLocalErr(""); setScan(f);
  }

  const today = values.agreement_date;
  return (
    <>
      <AuthTitle title={agreement.title} sub="Read your agreement, then sign it to finish. It's filled in with the details you just gave." />
      <Steps on={2} />
      <AgreementDocument blocks={blocks}
        company={{ name: COMPANY_LEGAL_NAME, signatory: agreement.signatoryName, title: agreement.signatoryTitle }}
        signer={{ name, image: mode === "draw" ? drawn : null, typed: mode === "type" && typed.trim() ? typed.trim() : null, date: `Signed ${today}` }} />

      <section className="agr-sign" aria-labelledby="sign-h">
        <h2 id="sign-h">Sign</h2>
        <p>Sign on screen, or print it, sign on paper and upload a photo or scan.</p>
        <div className="agr-modes" role="tablist" aria-label="How to sign">
          {([["draw", "Draw"], ["type", "Type"], ["upload", "Upload signed copy"]] as const).map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={mode === k} className={mode === k ? "on" : ""} onClick={() => { setMode(k); setLocalErr(""); }}>{l}</button>
          ))}
        </div>
        {mode === "draw" && <SignaturePad onChange={setDrawn} />}
        {mode === "type" && (
          <div className="rda-field">
            <label htmlFor="sig-typed">Type your full name</label>
            <input id="sig-typed" className="rda-input" value={typed} placeholder={name} autoComplete="off" onChange={(e) => setTyped(e.target.value.slice(0, 80))} />
            {typed.trim() && <div className="agr-typed-preview"><span className="agr-sig-typed">{typed.trim()}</span></div>}
          </div>
        )}
        {mode === "upload" && (
          <div>
            <button type="button" className="pg-btn" onClick={() => window.print()} style={{ marginBottom: 12 }}>Print or save as PDF</button>
            <FileField k="agreementFile" label="Signed agreement" accept={DOC_TYPES} file={scan} onPick={pickScan}
              hint="Every page, signed. PDF, JPG or PNG, up to 5 MB." />
          </div>
        )}
        {mode !== "upload" && (
          <label className="agr-agree">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            <span>I have read this agreement and agree to it. I understand my {mode === "draw" ? "drawn" : "typed"} signature counts as my signature.</span>
          </label>
        )}
      </section>

      {(localErr || err) && <div style={{ marginTop: 16 }}><AuthBanner kind="err">{localErr || err}</AuthBanner></div>}
      <div className="agr-foot">
        <button type="button" className="pg-btn" onClick={onBack} disabled={pending}>Back to my details</button>
        <button type="button" className="pg-btn primary" onClick={submit} disabled={pending}>
          {pending ? "Uploading and submitting…" : "Sign and submit"}
        </button>
      </div>
    </>
  );
}

/** A box to sign in with a finger, pen or mouse. Hands back a PNG, or null when cleared. */
function SignaturePad({ onChange }: { onChange: (png: string | null) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [empty, setEmpty] = useState(true);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ratio = Math.max(1, window.devicePixelRatio || 1);
    c.width = c.offsetWidth * ratio;
    c.height = c.offsetHeight * ratio;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.2; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#0F172A";
  }, []);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    last.current = point(e);
  }
  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current || !last.current) return;
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    const p = point(e);
    ctx.beginPath(); ctx.moveTo(last.current.x, last.current.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    last.current = p;
    if (empty) setEmpty(false);
  }
  function up() {
    if (!drawing.current) return;
    drawing.current = false;
    last.current = null;
    if (!empty && canvas.current) onChange(canvas.current.toDataURL("image/png"));
  }
  function clear() {
    const c = canvas.current;
    const ctx = c?.getContext("2d");
    if (c && ctx) ctx.clearRect(0, 0, c.width, c.height);
    setEmpty(true);
    onChange(null);
  }

  return (
    <div className="agr-pad">
      <canvas ref={canvas} aria-label="Signature box: draw your signature" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} onPointerCancel={up} />
      <span className="agr-pad-line" aria-hidden="true" />
      {empty && <span className="agr-pad-hint">Sign here</span>}
      {!empty && <button type="button" className="agr-pad-clear" onClick={clear}>Clear</button>}
    </div>
  );
}

"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { adminSaveKycAction, checkIfscAction } from "@/app/actions";
import { kycFields, splitPhone, COUNTRY_CODES } from "@/lib/kyc";
import { Select } from "@/app/(portal)/ui";

// Admins fill in or correct someone's KYC here, with the same fields, filters
// and checks as the joining form (/join, /profile/kyc). Unlike the joining
// form nothing is required: a field left blank keeps what's on file, and a
// document is only replaced when a new file is attached. The server checks
// everything again (adminSaveKycAction).

const MAX_MB = 5;
const DOC_TYPES = "image/jpeg,image/png,image/webp,application/pdf";
const PHOTO_TYPES = "image/jpeg,image/png,image/webp";

export type AdminKycValues = {
  aadhaarNumber: string; panNumber: string; uan: string;
  bankName: string; accountNumber: string; ifsc: string; branchName: string;
  emergency1Name: string; emergency1Relation: string; emergency1Phone: string;
  emergency2Name: string; emergency2Relation: string; emergency2Phone: string;
};
export type AdminKycDocs = { aadhaar: string; pan: string; photo: string };
type TextKey = Exclude<keyof AdminKycValues, "emergency1Phone" | "emergency2Phone"> | "accountNumberConfirm";
type FileKey = keyof AdminKycDocs;
type Key = TextKey | FileKey | "emergency1Phone" | "emergency2Phone";

const onlyDigits = (max: number) => (v: string) => v.replace(/\D/g, "").slice(0, max);
const onlyCode = (max: number) => (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, max);
const onlyName = (v: string) => v.replace(/[^A-Za-z .'-]/g, "").replace(/\s{2,}/g, " ").slice(0, 80);
const onlyPlace = (v: string) => v.replace(/[^A-Za-z0-9 .&'(),-]/g, "").replace(/\s{2,}/g, " ").slice(0, 100);
const onlyUan = (v: string) => /[a-z/]/i.test(v) ? v.toUpperCase().replace(/[^NA/]/g, "").slice(0, 3) : onlyDigits(12)(v);
const FILTER: Partial<Record<TextKey, (v: string) => string>> = {
  aadhaarNumber: onlyDigits(12), panNumber: onlyCode(10), uan: onlyUan,
  accountNumber: onlyDigits(18), accountNumberConfirm: onlyDigits(18), ifsc: onlyCode(11),
  bankName: onlyPlace, branchName: onlyPlace,
  emergency1Name: onlyName, emergency1Relation: onlyName, emergency2Name: onlyName, emergency2Relation: onlyName,
};
const groupAadhaar = (v: string) => v.replace(/(\d{4})(?=\d)/g, "$1 ");
const CODE_OPTIONS = COUNTRY_CODES.map((c) => ({ value: c.code, label: c.code, hint: c.label.replace(/\s*\(.*\)$/, "") }));
const ORDER: Key[] = [
  "aadhaarNumber", "aadhaar", "panNumber", "pan", "photo", "uan",
  "bankName", "branchName", "accountNumber", "accountNumberConfirm", "ifsc",
  "emergency1Name", "emergency1Relation", "emergency1Phone", "emergency2Name", "emergency2Relation", "emergency2Phone",
];

function phoneParts(stored: string): { code: string; num: string } {
  if (!stored) return { code: "+91", num: "" };
  const { code, rest } = splitPhone(stored);
  return { code: code ?? "+91", num: rest };
}

/** The KYC card's own head: the title, a sub-line, the status chip and (when filled) Edit. */
const ID_ICON = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="9" cy="12" r="2.5" /><path d="M14 10h4M14 14h4" /></svg>;
export function KycHead({ sub, chip, action }: { sub: React.ReactNode; chip: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="pg-card-head kyca-head">
      <span className="pg-ico">{ID_ICON}</span>
      <div className="pg-card-titles">
        <h2 id="kyc-h" className="pg-card-title">KYC</h2>
        <div className="pg-card-sub">{sub}</div>
      </div>
      <span className="kyca-head-right">{chip}{action}</span>
    </div>
  );
}

/**
 * A filled KYC: the read-only view (rendered on the server), with Edit
 * swapping in the form, prefilled.
 */
export function KycEditable({ userId, sub, view, initial, docs }: {
  userId: string; sub: React.ReactNode; view: React.ReactNode; initial: AdminKycValues; docs: AdminKycDocs;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <>
      <KycHead sub={sub} chip={<span className="kyc3-chip is-ok">Filled</span>}
        action={!editing && <button type="button" className="pg-btn" onClick={() => setEditing(true)}>Edit</button>} />
      {editing
        ? <AdminKycForm userId={userId} initial={initial} docs={docs} onDone={() => setEditing(false)} />
        : view}
    </>
  );
}

export function AdminKycForm({ userId, initial, docs, onDone }: {
  userId: string; initial: AdminKycValues; docs: AdminKycDocs; onDone?: () => void;
}) {
  const router = useRouter();
  const [kyc, setKyc] = useState<Record<TextKey, string>>(() => ({
    aadhaarNumber: initial.aadhaarNumber, panNumber: initial.panNumber, uan: initial.uan,
    bankName: initial.bankName, accountNumber: initial.accountNumber, accountNumberConfirm: initial.accountNumber,
    ifsc: initial.ifsc, branchName: initial.branchName,
    emergency1Name: initial.emergency1Name, emergency1Relation: initial.emergency1Relation,
    emergency2Name: initial.emergency2Name, emergency2Relation: initial.emergency2Relation,
  }));
  const [cc, setCc] = useState(() => ({ 1: phoneParts(initial.emergency1Phone).code, 2: phoneParts(initial.emergency2Phone).code }));
  const [phoneNum, setPhoneNum] = useState(() => ({ 1: phoneParts(initial.emergency1Phone).num, 2: phoneParts(initial.emergency2Phone).num }));
  const [files, setFiles] = useState<Record<FileKey, File | null>>({ aadhaar: null, pan: null, photo: null });
  const [fileErr, setFileErr] = useState<Partial<Record<FileKey, string>>>({});
  const [touched, setTouched] = useState<Partial<Record<Key, boolean>>>({});
  const [tried, setTried] = useState(false);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  const [pending, startT] = useTransition();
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

  const phoneFull = { 1: phoneNum[1] ? `${cc[1]} ${phoneNum[1]}` : "", 2: phoneNum[2] ? `${cc[2]} ${phoneNum[2]}` : "" };

  // Each filled-in field is checked on its own with the joining form's rules; blank ones are fine.
  const errors = useMemo(() => {
    const e: Partial<Record<Key, string>> = {};
    const check = (k: keyof typeof kycFields.shape, v: string) => {
      if (!v.trim()) return;
      const r = kycFields.shape[k].safeParse(v);
      if (!r.success) e[k] = r.error.issues[0]?.message;
    };
    for (const k of Object.keys(kyc) as TextKey[]) if (k !== "accountNumberConfirm") check(k, kyc[k]);
    check("emergency1Phone", phoneFull[1]);
    check("emergency2Phone", phoneFull[2]);
    if (kyc.accountNumber && !e.accountNumber && kyc.accountNumber !== kyc.accountNumberConfirm) {
      e.accountNumberConfirm = kyc.accountNumberConfirm ? "The two account numbers don't match." : "Re-enter the account number.";
    }
    if (!e.emergency2Phone && phoneNum[2] && phoneNum[1] && `${cc[1]}${phoneNum[1]}` === `${cc[2]}${phoneNum[2]}`) e.emergency2Phone = "Give two different emergency contact numbers.";
    if (!e.ifsc && ifscCheck?.code === kyc.ifsc && ifscCheck.status === "notfound") e.ifsc = "This IFSC doesn't match any bank branch.";
    for (const k of ["aadhaar", "pan", "photo"] as const) if (fileErr[k]) e[k] = fileErr[k];
    return e;
  }, [kyc, cc, phoneNum, fileErr, ifscCheck]); // eslint-disable-line react-hooks/exhaustive-deps

  const show = (k: Key) => (tried || touched[k] ? errors[k] : undefined);
  const leave = (k: Key) => () => setTouched((t) => ({ ...t, [k]: true }));
  const field = (k: TextKey) => ({
    id: `kyca-${k}`,
    value: k === "aadhaarNumber" ? groupAadhaar(kyc[k]) : kyc[k],
    onChange: (ev: React.ChangeEvent<HTMLInputElement>) => { setOk(""); setKyc({ ...kyc, [k]: (FILTER[k] ?? ((v: string) => v))(ev.target.value) }); },
    onBlur: leave(k),
    "aria-invalid": !!show(k),
    className: show(k) ? "rda-input is-bad" : "rda-input",
  });

  function pickFile(kind: FileKey, list: FileList | null) {
    const f = list?.[0] ?? null;
    setOk("");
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

  function submit(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    setErr(""); setOk(""); setTried(true);
    const formEl = ev.currentTarget;
    const first = ORDER.find((k) => errors[k]);
    if (first) {
      const count = ORDER.filter((k) => errors[k]).length;
      setErr(count === 1 ? "One field needs fixing - it's marked in red." : `${count} fields need fixing - they're marked in red.`);
      const el = formEl.querySelector<HTMLElement>(`[data-f="${first}"]`);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
      el?.querySelector<HTMLElement>("input,button")?.focus({ preventScroll: true });
      return;
    }
    const form = new FormData();
    for (const [k, v] of Object.entries(kyc)) form.set(k, v);
    form.set("emergency1Phone", phoneFull[1]);
    form.set("emergency2Phone", phoneFull[2]);
    for (const k of ["aadhaar", "pan", "photo"] as const) if (files[k]) form.set(k, files[k]!);
    startT(async () => {
      let res: Awaited<ReturnType<typeof adminSaveKycAction>>;
      try {
        res = await adminSaveKycAction(userId, form);
      } catch {
        setErr("Couldn't reach the server, so nothing was saved. Check your connection and press Save again.");
        return;
      }
      if (!res.ok) { setErr(res.message || "Couldn't save the KYC. Try again."); return; }
      setFiles({ aadhaar: null, pan: null, photo: null });
      setTried(false); setTouched({});
      setOk(res.message || "KYC saved.");
      router.refresh();
      onDone?.();
    });
  }

  return (
    <div className="kyc3-body">
      <form onSubmit={submit} noValidate className="rda-join kyc3-form">
        <Section title="Identity">
          <Row k="aadhaarNumber" label="Aadhaar number" error={show("aadhaarNumber")}>
            <input inputMode="numeric" placeholder="1234 5678 9012" autoComplete="off" {...field("aadhaarNumber")} />
          </Row>
          <Row k="panNumber" label="PAN" error={show("panNumber")}>
            <input placeholder="ABCPE1234F" autoComplete="off" autoCapitalize="characters" {...field("panNumber")} />
          </Row>
          <FileField k="aadhaar" label="Aadhaar card" accept={DOC_TYPES} file={files.aadhaar} onFile={docs.aadhaar} onPick={(l) => pickFile("aadhaar", l)} hint="Front and back. JPG, PNG or PDF, up to 5 MB." error={show("aadhaar")} />
          <FileField k="pan" label="PAN card" accept={DOC_TYPES} file={files.pan} onFile={docs.pan} onPick={(l) => pickFile("pan", l)} hint="JPG, PNG or PDF, up to 5 MB." error={show("pan")} />
          <FileField k="photo" label="Photo" accept={PHOTO_TYPES} file={files.photo} onFile={docs.photo} onPick={(l) => pickFile("photo", l)} hint="Recent, passport style. JPG or PNG." error={show("photo")} />
          <Row k="uan" label="UAN (PF number)" error={show("uan")} hint="12 digits, on the PF passbook or salary slip. No UAN yet? Write N/A.">
            <input placeholder="100123456789 or N/A" autoComplete="off" {...field("uan")} />
          </Row>
        </Section>

        <Section title="Bank details">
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
            hint={ifscCheck?.code === kyc.ifsc && ifscCheck.status === "checking" ? "Checking..."
              : ifscCheck?.code === kyc.ifsc && ifscCheck.status === "ok" ? `✓ ${ifscCheck.bank}, ${ifscCheck.branch}`
              : "On the cheque book or bank app."}>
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
                <input placeholder="Mother, spouse..." {...field(`emergency${n}Relation`)} />
              </Row>
              <Row k={pk} label="Phone number" error={show(pk)}>
                <div className="rda-phone">
                  <Select aria-label={`Country code, emergency contact ${n}`} options={CODE_OPTIONS} value={cc[n]} menuMinWidth={200}
                    onChange={(v) => { setOk(""); setCc({ ...cc, [n]: v }); setPhoneNum({ ...phoneNum, [n]: phoneNum[n].slice(0, v === "+91" ? 10 : 12) }); }} />
                  <input id={`kyca-${pk}`} type="tel" inputMode="numeric" autoComplete="off" placeholder={cc[n] === "+91" ? "98765 43210" : "Phone number"}
                    value={phoneNum[n]} onChange={(e) => { setOk(""); setPhoneNum({ ...phoneNum, [n]: onlyDigits(cc[n] === "+91" ? 10 : 12)(e.target.value) }); }}
                    onBlur={leave(pk)} className={show(pk) ? "rda-input is-bad" : "rda-input"} aria-invalid={!!show(pk)} />
                </div>
              </Row>
            </Section>
          );
        })}

        {err && <p role="alert" className="kyc3-err">{err}</p>}
        <div className="rda-join-foot">
          <span className="rda-hint">{ok ? <span role="status" className="kyca-ok">{ok}</span> : "Fields left blank keep what's on file. Each view and change is logged."}</span>
          <span className="kyc3-btns">
            {onDone && <button type="button" className="pg-btn" onClick={onDone} disabled={pending}>Cancel</button>}
            <button type="submit" className="pg-btn primary" disabled={pending}>
              {pending ? "Saving..." : "Save"}
            </button>
          </span>
        </div>
      </form>
    </div>
  );
}

function Row({ k, label, error, hint: text, children }: { k: string; label: string; error?: string; hint?: string; children: React.ReactNode }) {
  return (
    <div data-f={k} className="rda-field">
      <label htmlFor={`kyca-${k}`}>{label}</label>
      {children}
      {error ? <p role="alert" className="rda-join-err">{error}</p> : text ? <p className="rda-hint rda-join-hint">{text}</p> : null}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rda-join-sec">
      <h3 className="rda-join-h">{title}</h3>
      <div className="rda-join-grid">{children}</div>
    </div>
  );
}

const UPLOAD = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M4 20h16" /></svg>;

function FileField({ k, label, accept, file, onFile, onPick, hint: text, error }: {
  k: string; label: string; accept: string; file: File | null; onFile: string; onPick: (l: FileList | null) => void; hint: string; error?: string;
}) {
  const name = file?.name || onFile;
  return (
    <div data-f={k} className="rda-field">
      <span>{label}</span>
      <label className={`rda-drop${error ? " is-bad" : ""}${name ? " has-file" : ""}`}>
        {name ? (
          <>
            <span className="rda-drop-name">{name}</span>
            <span className="rda-drop-change">{file ? "Change" : "Replace"}</span>
          </>
        ) : <>{UPLOAD}Upload</>}
        <input type="file" accept={accept} onChange={(e) => onPick(e.target.files)} aria-label={label} />
      </label>
      {error ? <p role="alert" className="rda-join-err">{error}</p> : <p className="rda-hint rda-join-hint">{onFile && !file ? "On file. Attach a new one to replace it." : text}</p>}
    </div>
  );
}

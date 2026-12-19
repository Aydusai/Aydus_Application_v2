"use client";

import { useState } from "react";

/**
 * The signed-out pages (sign in, set a password, joining forms): the Aydus
 * wordmark over one white card in the middle of a light grey page.
 */
export function AuthShell({ wide = false, children }: { wide?: boolean; children: React.ReactNode }) {
  return (
    <main className="rda-auth">
      <img src="/aydus-wordmark.png" alt="Aydus" width={858} height={277} className="rda-auth-logo" />
      <section className={`rda-auth-card${wide ? " is-wide" : ""}`}>{children}</section>
    </main>
  );
}

export function AuthTitle({ title, sub }: { title: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <>
      <h1 className="rda-auth-title">{title}</h1>
      {sub && <p className="rda-auth-sub">{sub}</p>}
    </>
  );
}

/** A red (or green) message box above a form. */
export function AuthBanner({ kind, children }: { kind: "err" | "ok"; children: React.ReactNode }) {
  return <div className={`rda-note is-${kind}`} role={kind === "err" ? "alert" : "status"}>{children}</div>;
}

const EYE = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>;
const EYE_OFF = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 3l18 18M10.6 5.1A10.8 10.8 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6A17.4 17.4 0 0 0 2 12s3.5 7 10 7a9.9 9.9 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2" /></svg>;

/** A password box with a show/hide eye on the right. */
export function PasswordInput(props: Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "className">) {
  const [show, setShow] = useState(false);
  return (
    <span className="rda-pw">
      <input {...props} type={show ? "text" : "password"} className="rda-input rda-auth-input" />
      <button type="button" className="rda-pw-eye" aria-label={show ? "Hide password" : "Show password"} title={show ? "Hide password" : "Show password"} onClick={() => setShow((v) => !v)}>
        {show ? EYE_OFF : EYE}
      </button>
    </span>
  );
}

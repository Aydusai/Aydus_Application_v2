"use client";

import { useState } from "react";
import { Select, MonthPicker, TimePicker, PersonPicker, ConfirmDialog, type PickerPerson } from "../../ui";

const SHIELD = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6z" /></svg>;
const PERSON = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" /></svg>;

function thisMonth() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; }

export function UiDemo({ people }: { people: PickerPerson[] }) {
  const [emp, setEmp] = useState("FULL_TIME");
  const [unit, setUnit] = useState("min");
  const [access, setAccess] = useState("EMPLOYEE");
  const [month, setMonth] = useState(thisMonth());
  const [month2, setMonth2] = useState("2026-03");
  const [time, setTime] = useState("09:00");
  const [time2, setTime2] = useState("");
  const [one, setOne] = useState("");
  const [many, setMany] = useState<string[]>(people.slice(0, 2).map((p) => p.id));
  const [confirm, setConfirm] = useState<null | "danger" | "primary">(null);
  const [posted, setPosted] = useState("");

  return (
    <div className="ui-demo">
      <section className="pg-card" style={{ padding: 20 }}>
        <h2 className="pg-card-title" style={{ marginBottom: 14 }}>Select</h2>
        <div className="ui-demo-field">
          <span className="ui-demo-label" id="emp-l">Employment type</span>
          <Select aria-labelledby="emp-l" value={emp} onChange={setEmp} options={[
            { value: "FULL_TIME", label: "Full time" }, { value: "PART_TIME", label: "Part time" }, { value: "INTERN", label: "Intern" },
            { value: "CONTRACT", label: "Contract (a long label to check it never runs under the chevron)" }, { value: "OLD", label: "Old type", disabled: true },
          ]} />
          <span className="ui-demo-out">{emp}</span>
        </div>
        <div className="ui-demo-field">
          <span className="ui-demo-label">Small, with icons and hints</span>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <div style={{ width: 110 }}><Select size="sm" aria-label="Unit" value={unit} onChange={setUnit} options={[{ value: "min", label: "min" }, { value: "hrs", label: "hrs" }]} /></div>
            <div style={{ width: 180 }}><Select size="sm" aria-label="Access" value={access} onChange={setAccess} options={[
              { value: "ADMIN", label: "Admin", icon: SHIELD, hint: "Full admin access" },
              { value: "EMPLOYEE", label: "Employee", icon: PERSON, hint: "Standard access" },
            ]} /></div>
          </div>
        </div>
        <form className="ui-demo-field" onSubmit={(e) => { e.preventDefault(); setPosted(new URLSearchParams(new FormData(e.currentTarget) as unknown as Record<string, string>).toString()); }}>
          <span className="ui-demo-label">Uncontrolled, in a form</span>
          <Select name="gender" placeholder="Select gender" aria-label="Gender" options={[{ value: "F", label: "Female" }, { value: "M", label: "Male" }, { value: "O", label: "Other" }]} />
          <TimePicker name="at" value={time2} onChange={setTime2} aria-label="Time in form" />
          <button className="ui-btn is-primary" type="submit" style={{ alignSelf: "flex-start" }}>Submit</button>
          <span className="ui-demo-out">{posted || "nothing posted"}</span>
        </form>
      </section>

      <section className="pg-card" style={{ padding: 20 }}>
        <h2 className="pg-card-title" style={{ marginBottom: 14 }}>MonthPicker / TimePicker</h2>
        <div className="ui-demo-field">
          <span className="ui-demo-label">With arrows, max = this month</span>
          <MonthPicker value={month} onChange={setMonth} max={thisMonth()} showArrows aria-label="Month" />
          <span className="ui-demo-out">{month}</span>
        </div>
        <div className="ui-demo-field">
          <span className="ui-demo-label">md, min 2025-06</span>
          <MonthPicker size="md" value={month2} onChange={setMonth2} min="2025-06" aria-label="Month" />
        </div>
        <div className="ui-demo-field">
          <span className="ui-demo-label" id="tp-l">Time (IST)</span>
          <TimePicker aria-labelledby="tp-l" value={time} onChange={setTime} />
          <span className="ui-demo-out">{time || "(empty)"}</span>
        </div>
        <div className="ui-demo-field">
          <span className="ui-demo-label">After 08:24, step 5</span>
          <TimePicker aria-label="Clock out" value={time2} onChange={setTime2} min="08:25" max="20:00" minuteStep={5} placeholder="Add clock out" />
        </div>
      </section>

      <section className="pg-card" style={{ padding: 20 }}>
        <h2 className="pg-card-title" style={{ marginBottom: 14 }}>PersonPicker / ConfirmDialog</h2>
        <div className="ui-demo-field">
          <span className="ui-demo-label">Single, with top option</span>
          <PersonPicker people={people} value={one} onChange={setOne} topOption={{ value: "", label: "All employees" }} aria-label="Person" />
          <span className="ui-demo-out">{one || "(all)"}</span>
        </div>
        <div className="ui-demo-field">
          <span className="ui-demo-label">Assign to (multi)</span>
          <PersonPicker multiple people={people} value={many} onChange={setMany} name="assignees" aria-label="Assign to" />
          <span className="ui-demo-out">{many.length} picked</span>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="ui-btn" type="button" onClick={() => setConfirm("danger")}>Delete something</button>
          <button className="ui-btn" type="button" onClick={() => setConfirm("primary")}>Log out</button>
        </div>
        {confirm === "danger" && <ConfirmDialog title="Delete this entry?" body="It is hidden from views and totals, and kept on record." onConfirm={() => setConfirm(null)} onCancel={() => setConfirm(null)} />}
        {confirm === "primary" && <ConfirmDialog tone="primary" title="Log out?" body="You will need to sign in again." confirmLabel="Log out" onConfirm={() => setConfirm(null)} onCancel={() => setConfirm(null)} />}
      </section>
    </div>
  );
}

"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  createInterviewAction, updateInterviewFieldAction, updateInterviewCallOnAction, deleteInterviewAction,
  createApplicationRowAction, updateApplicationDateAction, updateApplicationCountAction, deleteApplicationRowAction,
} from "@/app/actions";
import { ConfirmDialog } from "../confirm";
import { TONE, PillSelect } from "../pill";
import { Chevron } from "../chevron";
import { DatePicker } from "../timeoff/timeoff-client";
import { Th, td, cellInputStyle, TextCell, HandleLinksCell } from "./table-cells";

export type InterviewItem = {
  id: string;
  name: string;
  profileLinks: string;
  status: string;
  rating: string;
  notes: string;
  contact: string;
  /** "YYYY-MM-DD", or null — the picker's own format. */
  callOnISO: string | null;
  /** Pre-formatted server-side — "23 Sep 2026" — from Interview.updatedAt. */
  updatedAtLabel: string;
};

export type ApplicationItem = {
  id: string;
  dateISO: string | null;
  newApplicants: number;
  reviewed: number;
  rejected: number;
  messaged: number;
};

const STATUS_OPTIONS: { value: string; label: string; tone: keyof typeof TONE }[] = [
  { value: "CALL_SCHEDULED", label: "Call Scheduled", tone: "blue" },
  { value: "NO_SHOW", label: "No Show", tone: "red" },
  { value: "INTERVIEWER_SHORTLISTED", label: "Interviewer Shortlisted", tone: "teal" },
  { value: "STRATEGIST_MANAGER_FINALISED", label: "Strategist/Manager Finalised", tone: "purple" },
  { value: "AWAITING_CONFIRMATION", label: "Awaiting Confirmation", tone: "amber" },
  { value: "FOLLOWUP_CALL", label: "Followup Call", tone: "orange" },
  { value: "CREATOR_NOT_INTERESTED", label: "Creator Not Interested", tone: "red" },
  { value: "REJECTED", label: "Rejected", tone: "red" },
  { value: "MIA", label: "MIA", tone: "orange" },
  { value: "ONBOARDED", label: "Onboarded", tone: "green" },
];

// One width per column, in table order — Last updated, Name, Call on,
// Profile links, Status, Rating, Notes, Contact, menu.
const INTERVIEW_COLUMN_WIDTHS = [120, 160, 130, 170, 240, 90, 220, 170, 50];

// Date, New Applicants, Reviewed, Rejected, Messaged, Call Scheduled, menu.
const APPLICATION_COLUMN_WIDTHS = [140, 150, 130, 130, 140, 150, 50];

/**
 * A Campaign-kind space's "Applicants" tab — two views on the same funnel:
 * Applications (a daily log of counts) and Interviews (one row per
 * candidate, formerly this tab's whole content on its own as "Calls").
 */
export function CallsPanel({
  campaignId,
  interviews,
  applications,
}: {
  campaignId: string;
  interviews: InterviewItem[];
  applications: ApplicationItem[];
}) {
  const router = useRouter();
  const [view, setView] = useState<"applications" | "interviews">("applications");
  const [adding, startAdd] = useTransition();

  function addRow() {
    startAdd(async () => {
      const res = view === "applications" ? await createApplicationRowAction(campaignId) : await createInterviewAction(campaignId);
      if (!res.ok) alert(res.message || "Couldn’t add that.");
      else router.refresh();
    });
  }

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 18 }}>
        <div style={{ display: "flex", gap: 10 }}>
          <SubTab label="Applications" count={applications.length} tone="blue" active={view === "applications"} onClick={() => setView("applications")} />
          <SubTab label="Interviews" count={interviews.length} tone="purple" active={view === "interviews"} onClick={() => setView("interviews")} />
        </div>
        <button type="button" className="btn" style={{ padding: "10px 20px", fontSize: 13 }} onClick={addRow} disabled={adding}>
          {adding ? "Adding…" : "+ Add"}
        </button>
      </div>

      {view === "applications"
        ? <ApplicationsTable applications={applications} interviews={interviews} />
        : <InterviewsTable interviews={interviews} />}
    </div>
  );
}

/** Same look as Creators' Active/Inactive switch — a caret beside a colored
 *  badge — reused here for the tab's own two views. */
function SubTab({
  label, count, tone, active, onClick,
}: {
  label: string; count: number; tone: keyof typeof TONE; active: boolean; onClick: () => void;
}) {
  const t = TONE[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      style={{
        display: "inline-flex", alignItems: "center", gap: 6,
        fontFamily: "var(--font-sans)", fontSize: 11, fontWeight: 700,
        textTransform: "uppercase", letterSpacing: ".04em",
        padding: "6px 12px", borderRadius: 999, cursor: "pointer", whiteSpace: "nowrap",
        border: `1px solid ${active ? "transparent" : "var(--line)"}`,
        background: active ? t.bg : "var(--sheet)",
        color: active ? t.fg : "var(--soft)",
      }}
    >
      <Chevron color={active ? t.fg : "var(--soft)"} rotate={active ? 0 : -90} />
      {label}
      <span style={{ opacity: 0.75, fontWeight: 600 }}>{count}</span>
    </button>
  );
}

function InterviewsTable({ interviews }: { interviews: InterviewItem[] }) {
  if (interviews.length === 0) {
    return (
      <div className="card" style={{ padding: "34px 24px", textAlign: "center" }}>
        <p className="serif muted" style={{ fontSize: 18, margin: "0 0 4px" }}>No interviews yet.</p>
        <p className="faint" style={{ fontSize: 14, margin: 0 }}>Add the first one with <strong>+ Add</strong>.</p>
      </div>
    );
  }
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ borderCollapse: "collapse", width: "100%", minWidth: INTERVIEW_COLUMN_WIDTHS.reduce((a, b) => a + b, 0), tableLayout: "fixed" }}>
        <colgroup>
          {INTERVIEW_COLUMN_WIDTHS.map((w, i) => <col key={i} style={{ width: w }} />)}
        </colgroup>
        <thead>
          <tr style={{ fontSize: 11, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--soft)" }}>
            <Th>Last updated</Th>
            <Th>Name</Th>
            <Th>Call on</Th>
            <Th>Profile links</Th>
            <Th>Status</Th>
            <Th>Rating</Th>
            <Th>Notes</Th>
            <Th>Contact</Th>
            <Th />
          </tr>
        </thead>
        <tbody>
          {interviews.map((it) => (
            <InterviewRow key={it.id} interview={it} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function InterviewRow({ interview }: { interview: InterviewItem }) {
  const router = useRouter();
  const [, startSave] = useTransition();
  const [deleting, setDeleting] = useState(false);
  const [pending, startDelete] = useTransition();

  function save(field: string, value: string) {
    startSave(async () => {
      const res = await updateInterviewFieldAction(interview.id, field, value);
      if (!res.ok) { alert(res.message || "Couldn’t save that."); return; }
      router.refresh();
    });
  }

  function remove() {
    startDelete(async () => {
      const res = await deleteInterviewAction(interview.id);
      if (!res.ok) { alert(res.message || "Couldn’t delete that."); return; }
      setDeleting(false);
      router.refresh();
    });
  }

  function saveCallOn(date: string) {
    startSave(async () => {
      const res = await updateInterviewCallOnAction(interview.id, date);
      if (!res.ok) { alert(res.message || "Couldn’t save that."); return; }
      router.refresh();
    });
  }

  return (
    <tr style={{ borderTop: "1px solid var(--line)" }}>
      <td style={{ ...td, color: "var(--faint)", whiteSpace: "nowrap" }}>{interview.updatedAtLabel}</td>
      <td style={{ ...td, overflow: "hidden" }}>
        <TextCell value={interview.name} placeholder="Name" bold onSave={(v) => save("name", v)} />
      </td>
      <td style={td}>
        <DatePicker compact value={interview.callOnISO ?? ""} onChange={saveCallOn} />
      </td>
      <td style={td}>
        <HandleLinksCell value={interview.profileLinks} onSave={(v) => save("profileLinks", v)} />
      </td>
      <td style={{ ...td, overflow: "hidden" }}>
        <PillSelect value={interview.status} options={STATUS_OPTIONS} onChange={(v) => save("status", v)} />
      </td>
      <td style={td}>
        <RatingCell value={interview.rating} onSave={(v) => save("rating", v)} />
      </td>
      <td style={{ ...td, overflow: "hidden" }}>
        <TextCell value={interview.notes} placeholder="—" multiline onSave={(v) => save("notes", v)} />
      </td>
      <td style={{ ...td, overflow: "hidden" }}>
        <TextCell value={interview.contact} placeholder="—" multiline onSave={(v) => save("contact", v)} />
      </td>
      <td style={td}>
        <button
          type="button"
          onClick={() => setDeleting(true)}
          title="Delete this row"
          style={{ background: "none", border: 0, cursor: "pointer", color: "var(--err)", fontSize: 18, lineHeight: 1, padding: "0 4px" }}
        >
          ×
        </button>
        {deleting && (
          <ConfirmDialog
            title="Delete this row?"
            body={<>&ldquo;{interview.name || "This row"}&rdquo; and everything on it will be removed. This can&rsquo;t be undone.</>}
            confirmLabel="Delete"
            pending={pending}
            onCancel={() => setDeleting(false)}
            onConfirm={remove}
          />
        )}
      </td>
    </tr>
  );
}

/** A 1–10 stepper in .5 steps — native number input, so the browser's own
 *  up/down arrows (and scroll/keyboard stepping) do the incrementing. Blank
 *  means not rated yet, rather than defaulting to some arbitrary number. */
function RatingCell({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => { setDraft(value); }, [value]);

  function commit() {
    if (draft.trim() === "") { if (value !== "") onSave(""); return; }
    const n = Math.min(10, Math.max(1, Math.round(parseFloat(draft) * 2) / 2));
    if (Number.isNaN(n)) { setDraft(value); return; }
    const next = String(n);
    setDraft(next);
    if (next !== value) onSave(next);
  }

  return (
    <input
      type="number"
      min={1}
      max={10}
      step={0.5}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      placeholder="—"
      style={{ ...cellInputStyle, width: 68, padding: "6px 6px" }}
    />
  );
}

function ApplicationsTable({ applications, interviews }: { applications: ApplicationItem[]; interviews: InterviewItem[] }) {
  if (applications.length === 0) {
    return (
      <div className="card" style={{ padding: "34px 24px", textAlign: "center" }}>
        <p className="serif muted" style={{ fontSize: 18, margin: "0 0 4px" }}>No days logged yet.</p>
        <p className="faint" style={{ fontSize: 14, margin: 0 }}>Add the first one with <strong>+ Add</strong>.</p>
      </div>
    );
  }
  // How many interviews are booked for each date — counted live from the
  // Interviews tab's own Call on column, not stored here, so it can never
  // drift out of sync with what that tab actually shows.
  const callsByDate = new Map<string, number>();
  for (const it of interviews) {
    if (!it.callOnISO) continue;
    callsByDate.set(it.callOnISO, (callsByDate.get(it.callOnISO) ?? 0) + 1);
  }

  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ borderCollapse: "collapse", width: "100%", minWidth: APPLICATION_COLUMN_WIDTHS.reduce((a, b) => a + b, 0), tableLayout: "fixed" }}>
        <colgroup>
          {APPLICATION_COLUMN_WIDTHS.map((w, i) => <col key={i} style={{ width: w }} />)}
        </colgroup>
        <thead>
          <tr style={{ fontSize: 11, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--soft)" }}>
            <Th>Date</Th>
            <Th>New Applicants</Th>
            <Th>Reviewed</Th>
            <Th>Rejected</Th>
            <Th>Messaged</Th>
            <Th>Call Scheduled</Th>
            <Th />
          </tr>
        </thead>
        <tbody>
          {applications.map((a) => (
            <ApplicationRow key={a.id} row={a} callScheduledCount={a.dateISO ? callsByDate.get(a.dateISO) ?? 0 : 0} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ApplicationRow({ row, callScheduledCount }: { row: ApplicationItem; callScheduledCount: number }) {
  const router = useRouter();
  const [, startSave] = useTransition();
  const [deleting, setDeleting] = useState(false);
  const [pending, startDelete] = useTransition();

  function saveDate(date: string) {
    startSave(async () => {
      const res = await updateApplicationDateAction(row.id, date);
      if (!res.ok) { alert(res.message || "Couldn’t save that."); return; }
      router.refresh();
    });
  }

  function saveCount(field: "newApplicants" | "reviewed" | "rejected" | "messaged", next: number) {
    startSave(async () => {
      const res = await updateApplicationCountAction(row.id, field, next);
      if (!res.ok) { alert(res.message || "Couldn’t save that."); return; }
      router.refresh();
    });
  }

  function remove() {
    startDelete(async () => {
      const res = await deleteApplicationRowAction(row.id);
      if (!res.ok) { alert(res.message || "Couldn’t delete that."); return; }
      setDeleting(false);
      router.refresh();
    });
  }

  return (
    <tr style={{ borderTop: "1px solid var(--line)" }}>
      <td style={td}>
        <DatePicker compact value={row.dateISO ?? ""} onChange={saveDate} />
      </td>
      <td style={td}>
        <CounterCell value={row.newApplicants} onChange={(n) => saveCount("newApplicants", n)} />
      </td>
      <td style={td}>
        <CounterCell value={row.reviewed} onChange={(n) => saveCount("reviewed", n)} />
      </td>
      <td style={td}>
        <CounterCell value={row.rejected} onChange={(n) => saveCount("rejected", n)} />
      </td>
      <td style={td}>
        <CounterCell value={row.messaged} onChange={(n) => saveCount("messaged", n)} />
      </td>
      <td style={td}>
        <span style={{ fontSize: 14, fontWeight: 600, color: "var(--ink)" }} title="Counted automatically from the Interviews tab's Call on column">
          {callScheduledCount}
        </span>
      </td>
      <td style={td}>
        <button
          type="button"
          onClick={() => setDeleting(true)}
          title="Delete this row"
          style={{ background: "none", border: 0, cursor: "pointer", color: "var(--err)", fontSize: 18, lineHeight: 1, padding: "0 4px" }}
        >
          ×
        </button>
        {deleting && (
          <ConfirmDialog
            title="Delete this row?"
            body="This day's counts will be removed. This can’t be undone."
            confirmLabel="Delete"
            pending={pending}
            onCancel={() => setDeleting(false)}
            onConfirm={remove}
          />
        )}
      </td>
    </tr>
  );
}

/** Incremental / decrementable, exactly as asked — explicit +/− buttons
 *  rather than relying on a native number input's own tiny spinner. */
function CounterCell({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
      <button type="button" onClick={() => onChange(Math.max(0, value - 1))} disabled={value <= 0} title="Decrease" style={counterBtnStyle}>−</button>
      <span style={{ fontSize: 14, fontWeight: 600, minWidth: 16, textAlign: "center" }}>{value}</span>
      <button type="button" onClick={() => onChange(value + 1)} title="Increase" style={counterBtnStyle}>+</button>
    </span>
  );
}

const counterBtnStyle: React.CSSProperties = {
  width: 22, height: 22, borderRadius: "50%", border: "1px solid var(--line)", background: "var(--paper)",
  color: "var(--ink)", fontSize: 14, lineHeight: 1, cursor: "pointer", padding: 0,
  display: "flex", alignItems: "center", justifyContent: "center",
};

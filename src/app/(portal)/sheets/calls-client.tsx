"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createInterviewAction, updateInterviewFieldAction, updateInterviewCallOnAction, deleteInterviewAction } from "@/app/actions";
import { ConfirmDialog } from "../confirm";
import { TONE, PillSelect } from "../pill";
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
const COLUMN_WIDTHS = [120, 160, 130, 170, 240, 90, 220, 170, 50];

/**
 * A Campaign-kind space's "Calls" tab — every candidate being interviewed for
 * a creator role, one row per person. Same fixed-width table pattern as
 * Creators: click a cell to edit, a colored pill for Status.
 */
export function CallsPanel({ campaignId, interviews }: { campaignId: string; interviews: InterviewItem[] }) {
  const router = useRouter();
  const [adding, startAdd] = useTransition();

  function addRow() {
    startAdd(async () => {
      const res = await createInterviewAction(campaignId);
      if (!res.ok) alert(res.message || "Couldn’t add that.");
      else router.refresh();
    });
  }

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 18 }}>
        <button type="button" className="btn" style={{ padding: "10px 20px", fontSize: 13 }} onClick={addRow} disabled={adding}>
          {adding ? "Adding…" : "+ Add"}
        </button>
      </div>

      {interviews.length === 0 ? (
        <div className="card" style={{ padding: "34px 24px", textAlign: "center" }}>
          <p className="serif muted" style={{ fontSize: 18, margin: "0 0 4px" }}>No calls yet.</p>
          <p className="faint" style={{ fontSize: 14, margin: 0 }}>Add the first one with <strong>+ Add</strong>.</p>
        </div>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ borderCollapse: "collapse", width: "100%", minWidth: COLUMN_WIDTHS.reduce((a, b) => a + b, 0), tableLayout: "fixed" }}>
            <colgroup>
              {COLUMN_WIDTHS.map((w, i) => <col key={i} style={{ width: w }} />)}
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
      )}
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

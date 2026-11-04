"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  listExportablePeopleAction,
  browseAttendanceAction,
  exportAttendanceAction,
  uploadOfficeAttendanceAction,
  addAttendanceEventAction,
  updateAttendanceEventAction,
  deleteAttendanceEventAction,
  type AttendanceBrowseRow,
} from "@/app/leave-attendance-actions";
import { DatePicker } from "../timeoff/timeoff-client";
import { Modal, Field, PersonSelect, type PersonOption } from "../people-ui";
import { monthStartISO, todayISOLocal, fmtTime, fmtDay, fmtWeekday, spanLabel, hhmmIST } from "./attendance-format";

const MAX_DAYS_SHOWN = 600;

/** Decodes a base64 .xlsx and triggers a browser download. */
function downloadBase64(base64: string, fileName: string) {
  const bytes = atob(base64);
  const arr = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) arr[i] = bytes.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([arr], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url; a.download = fileName;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => { const r = reader.result as string; resolve(r.slice(r.indexOf(",") + 1)); };
    reader.onerror = () => reject(new Error("Couldn't read that file."));
    reader.readAsDataURL(file);
  });
}

type DayGroup = { key: string; userId: string; name: string; date: string; events: AttendanceBrowseRow[] };

/** Admin: the whole team's attendance - office swipes and online taps together - with upload, download and corrections. */
export function TeamAttendance() {
  const [people, setPeople] = useState<PersonOption[]>([]);
  const [personId, setPersonId] = useState<string | null>(null);
  const [from, setFrom] = useState(monthStartISO());
  const [to, setTo] = useState(todayISOLocal());
  const [rows, setRows] = useState<AttendanceBrowseRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; unmatched: string[] } | null>(null);
  const [editing, setEditing] = useState<AttendanceBrowseRow | null>(null);
  const [adding, setAdding] = useState(false);
  const [pending, startTransition] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    startTransition(async () => {
      const res = await listExportablePeopleAction();
      if (res.ok) setPeople(res.rows.map((p) => ({ id: p.id, label: p.name })));
      else setError(res.message);
    });
  }, []);

  const ids = () => (personId ? [personId] : ("ALL" as const));

  function load() {
    startTransition(async () => {
      const res = await browseAttendanceAction({ userIds: ids(), startDate: from, endDate: to });
      if (res.ok) { setRows(res.rows); setError(null); } else setError(res.message);
    });
  }
  useEffect(load, [personId, from, to]); // eslint-disable-line react-hooks/exhaustive-deps

  const groups: DayGroup[] = useMemo(() => {
    const map = new Map<string, DayGroup>();
    for (const r of rows ?? []) {
      const key = `${r.userId}|${r.date}`;
      const g = map.get(key);
      if (g) g.events.push(r);
      else map.set(key, { key, userId: r.userId, name: r.name, date: r.date, events: [r] });
    }
    return Array.from(map.values());
  }, [rows]);

  function download() {
    setError(null);
    startTransition(async () => {
      const res = await exportAttendanceAction({ userIds: ids(), startDate: from, endDate: to });
      if (!res.ok) setError(res.message); else downloadBase64(res.base64, res.fileName);
    });
  }

  function upload(file: File) {
    setError(null); setNotice(null);
    startTransition(async () => {
      try {
        const res = await uploadOfficeAttendanceAction(await fileToBase64(file));
        if (!res.ok) { setError(res.message); return; }
        const bits = [`${res.inserted} entr${res.inserted === 1 ? "y" : "ies"} added`];
        if (res.duplicates > 0) bits.push(`${res.duplicates} already there`);
        if (res.unmatched.length > 0) bits.push(`${res.unmatched.length} name${res.unmatched.length === 1 ? "" : "s"} didn't match anyone`);
        setNotice({ text: bits.join(" · "), unmatched: res.unmatched.map((u) => `${u.name || u.email} (${u.count})`) });
        if (fileRef.current) fileRef.current.value = "";
        load();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Upload failed.");
      }
    });
  }

  return (
    <>
      {error && <div className="fp-error" role="alert">{error}</div>}
      {notice && (
        <div className="fp-ok" role="status">
          {notice.text}
          {notice.unmatched.length > 0 && (
            <div className="fp-hint" style={{ marginTop: 4 }}>
              Not matched by email or name: {notice.unmatched.slice(0, 8).join(", ")}{notice.unmatched.length > 8 ? ` and ${notice.unmatched.length - 8} more` : ""}. Fix the name or email on their account and upload again; repeats are skipped.
            </div>
          )}
        </div>
      )}

      <section aria-labelledby="fp-team-h">
        <div className="fp-sec-head">
          <h2 id="fp-team-h" className="fl-h">Team attendance</h2>
          <span className="fl-count">{groups.length}</span>
          <span className="fp-sec-note">One row per person per day. Click a time to correct it.</span>
        </div>

        <div className="fp-stack" style={{ marginBottom: 14 }}>
          <div className="fp-fields">
            <div><PersonSelect people={people} value={personId} onChange={setPersonId} allLabel="All employees" ariaLabel="Filter by employee" /></div>
            <div><DatePicker flow value={from} onChange={(v) => { setFrom(v); if (to < v) setTo(v); }} /></div>
            <div><DatePicker flow value={to} min={from} align="right" onChange={(v) => setTo(v < from ? from : v)} /></div>
          </div>
          <div className="fp-actions">
            <input ref={fileRef} type="file" accept=".xlsx" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); }} />
            <button type="button" className="fl-btn ghost" disabled={pending} onClick={() => fileRef.current?.click()}>Upload office sheet</button>
            <button type="button" className="fl-btn ghost" disabled={pending} onClick={download}>Download .xlsx</button>
            <button type="button" className="fl-btn" disabled={pending} onClick={() => setAdding(true)}>Add entry</button>
          </div>
          <p className="fp-hint">Upload the .xlsx exported from the office badge system. It joins everyone&rsquo;s online clock-ins in one log, and uploading an overlapping range again is safe. Download gives the same combined log for what&rsquo;s shown here.</p>
        </div>

        {!rows ? (
          <p className="fl-empty" style={{ margin: 0 }}>Loading…</p>
        ) : groups.length === 0 ? (
          <p className="fl-empty" style={{ margin: 0 }}>Nothing recorded in that range.</p>
        ) : (
          <>
            <div className="fp-card fp-table-box">
              <table className="fp-table" style={{ minWidth: 700 }}>
                <thead>
                  <tr><th>Person</th><th>Date</th><th>Times (IST)</th><th>First to last</th><th>From</th></tr>
                </thead>
                <tbody>
                  {groups.slice(0, MAX_DAYS_SHOWN).map((g) => {
                    const span = spanLabel(g.events.map((e) => e.time));
                    const sources = new Set(g.events.map((e) => e.source));
                    return (
                      <tr key={g.key}>
                        <td><b style={{ fontWeight: 600 }}>{g.name}</b></td>
                        <td style={{ whiteSpace: "nowrap" }}>{fmtDay(g.date)}<div className="fp-row-meta">{fmtWeekday(g.date)}</div></td>
                        <td>
                          <span className="fp-times">
                            {[...g.events].reverse().map((e) => (
                              <button key={e.id} type="button" className="fp-time" style={{ cursor: "pointer", border: 0 }} title="Edit or delete this entry" onClick={() => setEditing(e)}>
                                {fmtTime(e.time)}
                              </button>
                            ))}
                          </span>
                        </td>
                        <td className="num">{span ?? "-"}</td>
                        <td className="fl-muted">{sources.size > 1 ? "Office + online" : sources.has("ONLINE") ? "Online" : "Office"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {groups.length > MAX_DAYS_SHOWN && <p className="fp-hint" style={{ marginTop: 8 }}>Showing the newest {MAX_DAYS_SHOWN} days. Narrow the dates or pick a person to see the rest.</p>}
          </>
        )}
      </section>

      {editing && (
        <EntryModal
          title={`Edit entry: ${editing.name}`}
          initial={{ userId: editing.userId, date: editing.date, time: hhmmIST(editing.time) }}
          people={people}
          pending={pending}
          onClose={() => setEditing(null)}
          onDelete={() => {
            if (!window.confirm("Delete this attendance entry?")) return;
            startTransition(async () => {
              const res = await deleteAttendanceEventAction(editing.id);
              if (!res.ok) setError(res.message); else { setEditing(null); load(); }
            });
          }}
          onSave={(v) => {
            startTransition(async () => {
              const res = await updateAttendanceEventAction({ id: editing.id, date: v.date, time: v.time });
              if (!res.ok) setError(res.message); else { setEditing(null); load(); }
            });
          }}
        />
      )}
      {adding && (
        <EntryModal
          title="Add an attendance entry"
          initial={{ userId: personId ?? "", date: todayISOLocal(), time: "09:00" }}
          people={people}
          pending={pending}
          onClose={() => setAdding(false)}
          onSave={(v) => {
            startTransition(async () => {
              const res = await addAttendanceEventAction({ userId: v.userId, date: v.date, time: v.time });
              if (!res.ok) setError(res.message); else { setAdding(false); load(); }
            });
          }}
        />
      )}
    </>
  );
}

/** Add or edit one entry. With `onDelete` it's an edit: the person is fixed and Delete shows. */
function EntryModal({
  title,
  initial,
  people,
  pending,
  onClose,
  onSave,
  onDelete,
}: {
  title: string;
  initial: { userId: string; date: string; time: string };
  people: PersonOption[];
  pending: boolean;
  onClose: () => void;
  onSave: (v: { userId: string; date: string; time: string }) => void;
  onDelete?: () => void;
}) {
  const [userId, setUserId] = useState(initial.userId);
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time);
  const [localError, setLocalError] = useState<string | null>(null);
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          {onDelete && <button type="button" className="fp-link-btn danger" style={{ marginRight: "auto" }} disabled={pending} onClick={onDelete}>Delete entry</button>}
          <button type="button" className="fl-btn ghost" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="fl-btn"
            disabled={pending}
            onClick={() => {
              if (!userId) { setLocalError("Choose a person."); return; }
              if (!date || !time) { setLocalError("Enter a date and a time."); return; }
              onSave({ userId, date, time });
            }}
          >
            Save
          </button>
        </>
      }
    >
      {localError && <div className="fp-error" role="alert">{localError}</div>}
      {!onDelete && (
        <Field label="Person">
          <PersonSelect people={people} value={userId || null} onChange={(id) => setUserId(id ?? "")} placeholder="Choose a person" />
        </Field>
      )}
      <div className="fp-fields">
        <Field label="Date"><DatePicker flow value={date} onChange={setDate} /></Field>
        <Field label="Time (IST)"><input type="time" className="fl-input" value={time} onChange={(e) => setTime(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

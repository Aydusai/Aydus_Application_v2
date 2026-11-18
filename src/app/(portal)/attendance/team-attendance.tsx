"use client";

import { Fragment, useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  listExportablePeopleAction,
  browseAttendanceAction,
  exportAttendanceAction,
  uploadOfficeAttendanceAction,
  listUnverifiedAttendanceAction,
  verifyAttendanceNameAction,
  ignoreAttendanceNameAction,
  addAttendanceEventAction,
  updateAttendanceEventAction,
  deleteAttendanceEventAction,
  deleteAttendanceDayAction,
  type AttendanceBrowseRow,
  type UnverifiedGroup,
} from "@/app/leave-attendance-actions";
import { DatePicker } from "../timeoff/timeoff-client";
import { Modal, Field, PersonSelect, PeopleMultiSelect, type PersonOption } from "../people-ui";
import { monthStartISO, todayISOLocal, pad2, fmtTime, fmtDay, fmtWeekday, spanLabel, hhmmIST } from "./attendance-format";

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

const MONTH_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The last two years as months, newest first: the month's first day to its last (or today, for this month). */
function monthRanges(): { key: string; label: string; from: string; to: string }[] {
  const now = new Date();
  const iso = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const out = [];
  for (let i = 0; i < 24; i++) {
    const first = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const last = i === 0 ? now : new Date(now.getFullYear(), now.getMonth() - i + 1, 0);
    out.push({ key: iso(first).slice(0, 7), label: `${MONTH_FULL[first.getMonth()]} ${first.getFullYear()}`, from: iso(first), to: iso(last) });
  }
  return out;
}

type DayGroup = { key: string; userId: string; name: string; date: string; events: AttendanceBrowseRow[] };

/** Admin: the whole team's attendance - office swipes and online taps together - with upload, download and corrections. */
export function TeamAttendance() {
  const [people, setPeople] = useState<PersonOption[]>([]);
  // Empty means everyone.
  const [personIds, setPersonIds] = useState<string[]>([]);
  const [from, setFrom] = useState(monthStartISO());
  const [to, setTo] = useState(todayISOLocal());
  const [rows, setRows] = useState<AttendanceBrowseRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [unverified, setUnverified] = useState<UnverifiedGroup[]>([]);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<AttendanceBrowseRow | null>(null);
  const [adding, setAdding] = useState<{ userId: string; date: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    startTransition(async () => {
      const res = await listExportablePeopleAction();
      if (res.ok) setPeople(res.rows.map((p) => ({ id: p.id, label: p.name })));
      else setError(res.message);
    });
  }, []);

  function loadUnverified() {
    startTransition(async () => {
      const res = await listUnverifiedAttendanceAction();
      if (res.ok) setUnverified(res.groups);
    });
  }
  useEffect(loadUnverified, []); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleOpen = (key: string) =>
    setOpen((prev) => { const n = new Set(prev); if (n.has(key)) n.delete(key); else n.add(key); return n; });

  const ids = () => (personIds.length ? personIds : ("ALL" as const));

  function load() {
    startTransition(async () => {
      const res = await browseAttendanceAction({ userIds: ids(), startDate: from, endDate: to });
      if (res.ok) { setRows(res.rows); setError(null); } else setError(res.message);
    });
  }
  useEffect(load, [personIds.join(","), from, to]); // eslint-disable-line react-hooks/exhaustive-deps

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

  function download(who: "selected" | "all") {
    setError(null);
    startTransition(async () => {
      const res = await exportAttendanceAction({ userIds: who === "selected" && personIds.length ? personIds : "ALL", startDate: from, endDate: to });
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
        if (res.ignored > 0) bits.push(`${res.ignored} skipped (names you marked as not staff)`);
        if (res.unmatched.length > 0) bits.push(`${res.unmatched.length} name${res.unmatched.length === 1 ? "" : "s"} need verifying below`);
        if (res.range) bits.push(`showing ${fmtDay(res.range.from)} to ${fmtDay(res.range.to)}`);
        setNotice(bits.join(" · "));
        loadUnverified();
        if (fileRef.current) fileRef.current.value = "";
        // Show what was just uploaded: move the view to its dates, which also reloads it.
        // (If the dates are already in view the effect won't fire, so reload directly.)
        if (res.range && (res.range.from !== from || res.range.to !== to)) { setFrom(res.range.from); setTo(res.range.to); }
        else load();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Upload failed.");
      }
    });
  }

  return (
    <>
      {error && <div className="fp-error" role="alert">{error}</div>}
      {notice && <div className="fp-ok" role="status">{notice}</div>}

      {unverified.length > 0 && (
        <section aria-labelledby="fp-unv-h">
          <div className="fp-sec-head">
            <h2 id="fp-unv-h" className="fl-h">Needs verification</h2>
            <span className="fl-count">{unverified.length}</span>
            <span className="fp-sec-note">Names on the sheet that don&rsquo;t match an account. Nothing is added until you confirm.</span>
          </div>
          <div className="fp-card" style={{ gap: 6 }}>
            {unverified.map((g) => (
              <UnverifiedRow
                key={`${g.name}|${g.email}`}
                group={g}
                people={people}
                pending={pending}
                onVerify={(userId, label) => {
                  if (!window.confirm(`Add the ${g.count} swipes from "${g.name || g.email}" to ${label}? Future uploads will match this name to them.`)) return;
                  startTransition(async () => {
                    const res = await verifyAttendanceNameAction({ name: g.name, email: g.email, userId });
                    if (!res.ok) { setError(res.message); return; }
                    setNotice(res.message ?? "Verified."); loadUnverified(); load();
                  });
                }}
                onIgnore={() => {
                  if (!window.confirm(`Ignore "${g.name || g.email}"? Its ${g.count} swipes are dropped, and later uploads skip this name.`)) return;
                  startTransition(async () => {
                    const res = await ignoreAttendanceNameAction({ name: g.name, email: g.email });
                    if (!res.ok) { setError(res.message); return; }
                    setNotice(res.message ?? "Ignored."); loadUnverified();
                  });
                }}
              />
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="fp-team-h">
        <div className="fp-sec-head">
          <h2 id="fp-team-h" className="fl-h">Team attendance</h2>
          <span className="fl-count">{groups.length}</span>
          <span className="fp-sec-note">{rows ? `${new Set(groups.map((g) => g.userId)).size} people · ${rows.length} entries · ` : ""}Click a day to see every entry</span>
        </div>

        <div className="fp-stack" style={{ marginBottom: 14 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            <div style={{ flex: "0 1 260px", minWidth: 220 }}><PeopleMultiSelect people={people} selected={personIds} onChange={setPersonIds} ariaLabel="Choose people to view" /></div>
            {(() => {
              const months = monthRanges();
              const hit = months.find((mo) => mo.from === from && mo.to === to);
              return (
                <select className="fl-input" style={{ flex: "0 1 220px", minWidth: 180 }} aria-label="Month" value={hit ? hit.key : "custom"}
                  onChange={(e) => { const mo = months.find((x) => x.key === e.target.value); if (mo) { setFrom(mo.from); setTo(mo.to); } }}>
                  {!hit && <option value="custom">{fmtDay(from)} - {fmtDay(to)}</option>}
                  {months.map((mo) => <option key={mo.key} value={mo.key}>{mo.label}</option>)}
                </select>
              );
            })()}
          </div>
          <div className="fp-actions">
            <input ref={fileRef} type="file" accept=".xlsx" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); }} />
            <button type="button" className="fl-btn ghost" disabled={pending} onClick={() => fileRef.current?.click()}>Upload office sheet</button>
            <button type="button" className="fl-btn ghost" disabled={pending} onClick={() => setAdding({ userId: personIds.length === 1 ? personIds[0] : "", date: todayISOLocal() })}>Add entry</button>
            <span style={{ flex: 1 }} />
            {personIds.length > 0 && (
              <button type="button" className="fl-btn" disabled={pending} onClick={() => download("selected")}>
                Download selected ({personIds.length})
              </button>
            )}
            <button type="button" className={personIds.length > 0 ? "fl-btn ghost" : "fl-btn"} disabled={pending} onClick={() => download("all")}>
              Download all
            </button>
          </div>
          <p className="fp-hint">
            The log below updates as you change people or month, and straight after an upload, which also moves it to the dates you uploaded.
            Uploading an overlapping range again is safe. Downloads cover the dates shown.
          </p>
        </div>

        {!rows ? (
          <p className="fl-empty" style={{ margin: 0 }}>Loading…</p>
        ) : groups.length === 0 ? (
          <p className="fl-empty" style={{ margin: 0 }}>Nothing recorded for these people in these dates. Upload the office sheet, or widen the dates.</p>
        ) : (
          <>
            <div className="fp-card fp-table-box">
              <table className="fp-table" style={{ minWidth: 780 }}>
                <thead>
                  <tr><th style={{ width: 24 }} /><th>Person</th><th>Date</th><th>First</th><th>Last</th><th>Total</th><th>Entries</th><th>From</th><th /></tr>
                </thead>
                <tbody>
                  {groups.slice(0, MAX_DAYS_SHOWN).map((g) => {
                    const times = g.events.map((e) => e.time);
                    const ms = times.map((t) => new Date(t).getTime());
                    const span = spanLabel(times);
                    const sources = new Set(g.events.map((e) => e.source));
                    const isOpen = open.has(g.key);
                    return (
                      <Fragment key={g.key}>
                        <tr className="is-click" onClick={() => toggleOpen(g.key)}>
                          <td style={{ paddingRight: 0 }}>
                            <button type="button" className="fl-icon-btn" aria-expanded={isOpen} aria-label={isOpen ? "Hide entries" : "Show every entry"} onClick={(e) => { e.stopPropagation(); toggleOpen(g.key); }}>
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d={isOpen ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} /></svg>
                            </button>
                          </td>
                          <td><b style={{ fontWeight: 600 }}>{g.name}</b></td>
                          <td style={{ whiteSpace: "nowrap" }}>{fmtDay(g.date)}<div className="fp-row-meta">{fmtWeekday(g.date)}</div></td>
                          <td className="num" style={{ whiteSpace: "nowrap" }}>{fmtTime(new Date(Math.min(...ms)).toISOString())}</td>
                          <td className="num" style={{ whiteSpace: "nowrap" }}>{ms.length > 1 ? fmtTime(new Date(Math.max(...ms)).toISOString()) : "-"}</td>
                          <td className="num" style={{ fontWeight: 600 }}>{span ?? "-"}</td>
                          <td className="num fl-muted">{g.events.length}</td>
                          <td className="fl-muted">{sources.size > 1 ? "Office + online" : sources.has("ONLINE") ? "Online" : "Office"}</td>
                          <td style={{ textAlign: "right" }}>
                            <button type="button" className="fl-btn ghost" style={{ height: 32, fontSize: 13 }} onClick={(e) => { e.stopPropagation(); toggleOpen(g.key); }}>{isOpen ? "Done" : "Edit"}</button>
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="fp-expand">
                            <td />
                            <td colSpan={8}>
                              <div className="fp-hint" style={{ marginBottom: 8 }}>Change a time and press Save, or delete an entry. Everything is saved straight to the attendance record.</div>
                              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                                {[...g.events].reverse().map((e) => (
                                  <InlineEntry
                                    key={e.id}
                                    time={hhmmIST(e.time)}
                                    label={e.source === "ONLINE" ? "Online" : "Office"}
                                    pending={pending}
                                    onSave={(t) => startTransition(async () => {
                                      const res = await updateAttendanceEventAction({ id: e.id, date: e.date, time: t });
                                      if (!res.ok) setError(res.message); else { setError(null); load(); }
                                    })}
                                    onDelete={() => {
                                      if (!window.confirm("Delete this attendance entry?")) return;
                                      startTransition(async () => {
                                        const res = await deleteAttendanceEventAction(e.id);
                                        if (!res.ok) setError(res.message); else { setError(null); load(); }
                                      });
                                    }}
                                  />
                                ))}
                                <div>
                                  <button type="button" className="fp-link-btn danger" style={{ padding: 0 }} disabled={pending} onClick={() => {
                                    if (!window.confirm(`Delete all ${g.events.length} entr${g.events.length === 1 ? "y" : "ies"} for ${g.name} on ${fmtDay(g.date)}?`)) return;
                                    startTransition(async () => {
                                      const res = await deleteAttendanceDayAction({ userId: g.events[0].userId, date: g.date });
                                      if (!res.ok) setError(res.message); else { setError(null); load(); }
                                    });
                                  }}>Delete the whole day</button>
                                </div>
                                <InlineEntry
                                  time=""
                                  label="New entry"
                                  isNew
                                  pending={pending}
                                  onSave={(t) => startTransition(async () => {
                                    const res = await addAttendanceEventAction({ userId: g.events[0].userId, date: g.date, time: t });
                                    if (!res.ok) setError(res.message); else { setError(null); load(); }
                                  })}
                                />
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {groups.length > MAX_DAYS_SHOWN && <p className="fp-hint" style={{ marginTop: 8 }}>Showing the newest {MAX_DAYS_SHOWN} days. Narrow the dates or pick a person to see the rest.</p>}
          </>
        )}
      </section>

      {adding && (
        <EntryModal
          title="Add an attendance entry"
          initial={{ userId: adding.userId, date: adding.date, time: "09:00" }}
          people={people}
          pending={pending}
          onClose={() => setAdding(null)}
          onSave={(v) => {
            startTransition(async () => {
              const res = await addAttendanceEventAction({ userId: v.userId, date: v.date, time: v.time });
              if (!res.ok) setError(res.message); else { setAdding(null); load(); }
            });
          }}
        />
      )}
    </>
  );
}

/** One entry edited in place: a time box, Save once it differs, and Delete. */
function InlineEntry({ time, label, isNew, pending, onSave, onDelete }: {
  time: string; label: string; isNew?: boolean; pending: boolean; onSave: (time: string) => void; onDelete?: () => void;
}) {
  const [v, setV] = useState(time);
  useEffect(() => setV(time), [time]);
  const changed = v !== time && v !== "";
  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
      <span className="fl-muted" style={{ width: 64, fontSize: 13 }}>{label}</span>
      <input type="time" className="fl-input" style={{ width: 150, height: 34 }} value={v} aria-label={isNew ? "Time for a new entry" : "Entry time (IST)"} onChange={(e) => setV(e.target.value)} />
      <button type="button" className="fl-btn" style={{ height: 32, fontSize: 13 }} disabled={pending || !changed} onClick={() => onSave(v)}>{isNew ? "Add" : "Save"}</button>
      {onDelete && <button type="button" className="fp-link-btn danger" disabled={pending} onClick={onDelete}>Delete</button>}
    </div>
  );
}

/** Add one entry. With `onDelete` it's an edit: the person is fixed and Delete shows. */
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

/** One unrecognised name from the sheet, with likely accounts to confirm, or a way to pick someone else, or to ignore it. */
function UnverifiedRow({
  group,
  people,
  pending,
  onVerify,
  onIgnore,
}: {
  group: UnverifiedGroup;
  people: PersonOption[];
  pending: boolean;
  onVerify: (userId: string, label: string) => void;
  onIgnore: () => void;
}) {
  const [other, setOther] = useState<string | null>(null);
  const label = (id: string | null) => people.find((p) => p.id === id)?.label ?? "";
  return (
    <div className="fp-row top wrap" style={{ margin: 0, flexDirection: "column", alignItems: "stretch" }}>
      <div className="fp-row-main" style={{ flex: "none" }}>
        <span className="fp-row-title">
          &ldquo;{group.name || "(no name)"}&rdquo;
          {group.email && <span className="fl-muted" style={{ fontWeight: 400 }}> · {group.email}</span>}
        </span>
        <span className="fp-row-meta">{group.count} swipe{group.count === 1 ? "" : "s"} · {fmtDay(group.from)}{group.from === group.to ? "" : ` to ${fmtDay(group.to)}`}</span>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        {group.suggestions.map((s) => (
          <button key={s.id} type="button" className="fl-btn" style={{ height: 34, fontSize: 13.5 }} disabled={pending} onClick={() => onVerify(s.id, s.label)}>
            Yes, this is {s.label}
          </button>
        ))}
        <div style={{ width: 230, maxWidth: "100%" }}>
          <PersonSelect people={people} value={other} onChange={setOther} placeholder={group.suggestions.length ? "Someone else…" : "Who is this?"} ariaLabel={`Who is ${group.name}?`} />
        </div>
        {other && (
          <button type="button" className="fl-btn ghost" style={{ height: 34, fontSize: 13.5 }} disabled={pending} onClick={() => onVerify(other, label(other))}>
            Confirm
          </button>
        )}
        <button type="button" className="fp-link-btn danger" disabled={pending} onClick={onIgnore}>Not staff, ignore</button>
      </div>
    </div>
  );
}

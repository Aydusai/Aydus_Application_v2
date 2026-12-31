"use client";

import { Fragment, useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  listExportablePeopleAction,
  browseAttendanceAction,
  exportAttendanceAction,
  uploadOfficeAttendanceAction,
  listUnverifiedAttendanceAction,
  verifyAttendanceNameAction,
  verifyAttendanceNamesAction,
  ignoreAttendanceNameAction,
  addAttendanceEventAction,
  updateAttendanceEventAction,
  deleteAttendanceEventAction,
  deleteAttendanceDayAction,
  type AttendanceBrowseRow,
  type UnverifiedGroup,
} from "@/app/leave-attendance-actions";
import { DatePicker } from "../timeoff/timeoff-client";
import { Modal } from "../people-ui";
import { PersonAvatar } from "../avatar";
import { PersonPicker, MonthPicker, TimePicker, ConfirmDialog, type PickerPerson } from "../ui";
import { TZ, todayISOLocal, pad2, fmtDay, fmtWeekday, spanLabel, hhmmIST } from "./attendance-format";
import { TeamBoard } from "./team-board";

const MAX_DAYS_SHOWN = 600;
/**
 * The per-day entries list (person, date, first and last entry, total, Edit).
 * Hidden for now (30 Dec): the card shows the weekly Who's in table instead.
 * The code and the data stay; set this to true to bring the list back.
 */
const SHOW_ENTRY_LIST = false;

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

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "21 Dec" from YYYY-MM-DD. */
function dayMonth(iso: string): string {
  const [, m, d] = iso.split("-").map(Number);
  return `${d} ${MON[m - 1]}`;
}
/** "9:00 AM" in IST, no seconds. */
function hm(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit", hour12: true });
}
/** The month "YYYY-MM" as a from / to range: its first day to its last (or today, for this month). */
/** "December 2026" */
function monthLabel(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
}

function monthRange(ym: string): { from: string; to: string } {
  const [y, m] = ym.split("-").map(Number);
  const last = `${ym}-${pad2(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
  const today = todayISOLocal();
  return { from: `${ym}-01`, to: last > today && ym === today.slice(0, 7) ? today : last };
}
const where = (e: AttendanceBrowseRow) => (e.source === "ONLINE" ? "Online" : "Office");

const CHEV = (open: boolean) => (
  <svg className="att-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={open ? "m6 9 6 6 6-6" : "m9 6 6 6-6 6"} /></svg>
);

/** A yes / no question in front of something that can't be taken back. */
type Ask = { title: string; body: string; confirmLabel: string; tone?: "danger" | "primary"; run: () => void };

/**
 * The whole team's attendance - office swipes and online taps together - with
 * download. `canEdit` (Administration too) adds upload, name matching and
 * corrections; the server checks both.
 */
export function TeamAttendance({ canEdit = false }: { canEdit?: boolean }) {
  const [people, setPeople] = useState<PickerPerson[]>([]);
  // Empty means everyone.
  const [personId, setPersonId] = useState("");
  const [month, setMonth] = useState(todayISOLocal().slice(0, 7));
  // Set after an upload: exactly the uploaded dates, until a month is picked again.
  const [custom, setCustom] = useState<{ from: string; to: string } | null>(null);
  const { from, to } = custom ?? monthRange(month);
  const [rows, setRows] = useState<AttendanceBrowseRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [unverified, setUnverified] = useState<UnverifiedGroup[]>([]);
  // Who each unmatched sheet name is: the closest account, preselected; "" = leave it for now.
  const [picks, setPicks] = useState<Record<string, string>>({});
  const unvRef = useRef<HTMLElement | null>(null);
  const keyOf = (g: { name: string; email: string }) => `${g.name}|${g.email}`;
  const [open, setOpen] = useState<Set<string>>(new Set());
  // The one day being edited (its key); every other open day shows its read-only timeline.
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ userId: string; date: string } | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [pending, startTransition] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  // Bumped after an upload or a new entry, so the weekly table loads again.
  const [boardKey, setBoardKey] = useState(0);

  useEffect(() => {
    startTransition(async () => {
      const res = await listExportablePeopleAction();
      if (res.ok) setPeople(res.rows.map((p) => ({ id: p.id, name: p.name })));
      else setError(res.message);
    });
  }, []);

  function loadUnverified() {
    if (!canEdit) return;
    startTransition(async () => {
      const res = await listUnverifiedAttendanceAction();
      if (res.ok) {
        setUnverified(res.groups);
        setPicks((cur) => Object.fromEntries(res.groups.map((g) => [keyOf(g), cur[keyOf(g)] ?? g.suggestions[0]?.id ?? ""])));
      }
    });
  }
  useEffect(loadUnverified, []); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleOpen = (key: string) =>
    setOpen((prev) => { const n = new Set(prev); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  function toggleEdit(key: string) {
    if (editing === key) { setEditing(null); return; }
    setEditing(key);
    setOpen((prev) => new Set(prev).add(key));
  }

  const ids = () => (personId ? [personId] : ("ALL" as const));

  function load() {
    if (!SHOW_ENTRY_LIST) { setBoardKey((k) => k + 1); return; }
    startTransition(async () => {
      const res = await browseAttendanceAction({ userIds: ids(), startDate: from, endDate: to });
      if (res.ok) { setRows(res.rows); setError(null); } else setError(res.message);
    });
  }
  useEffect(() => { if (SHOW_ENTRY_LIST) load(); }, [personId, from, to]); // eslint-disable-line react-hooks/exhaustive-deps

  const groups: DayGroup[] = useMemo(() => {
    const map = new Map<string, DayGroup>();
    for (const r of rows ?? []) {
      const key = `${r.userId}|${r.date}`;
      const g = map.get(key);
      if (g) g.events.push(r);
      else map.set(key, { key, userId: r.userId, name: r.name, date: r.date, events: [r] });
    }
    // Each day's entries oldest first, so they read as clock in, clock out, in, out...
    for (const g of map.values()) g.events.sort((a, b) => a.time.localeCompare(b.time));
    return Array.from(map.values());
  }, [rows]);

  function download(who: "selected" | "all") {
    setError(null);
    startTransition(async () => {
      const res = await exportAttendanceAction({ userIds: who === "selected" && personId ? [personId] : "ALL", startDate: from, endDate: to });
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
        if (res.unmatched.length > 0) bits.push(`${res.unmatched.length} name${res.unmatched.length === 1 ? " doesn't" : "s don't"} match an account: check the closest matches below and confirm`);
        if (res.range) bits.push(SHOW_ENTRY_LIST ? `showing ${fmtDay(res.range.from)} to ${fmtDay(res.range.to)}` : `dates ${fmtDay(res.range.from)} to ${fmtDay(res.range.to)}`);
        setNotice(bits.join(" · "));
        loadUnverified();
        if (res.unmatched.length > 0) setTimeout(() => unvRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 600);
        if (fileRef.current) fileRef.current.value = "";
        // Show what was just uploaded: move the view to its dates, which also reloads it.
        // (If the dates are already in view the effect won't fire, so reload directly.)
        if (SHOW_ENTRY_LIST && res.range && (res.range.from !== from || res.range.to !== to)) setCustom(res.range);
        else load();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Upload failed.");
      }
    });
  }

  /** Run a change, then reload; errors show at the top. */
  function change(run: () => Promise<{ ok: boolean; message?: string }>) {
    startTransition(async () => {
      const res = await run();
      if (!res.ok) setError(res.message ?? "Something went wrong."); else { setError(null); load(); }
    });
  }

  const shown = groups.slice(0, MAX_DAYS_SHOWN);
  return (
    <>
      {error && <div className="rda-note is-err" role="alert">{error}</div>}
      {notice && <div className="rda-note is-ok" role="status">{notice}</div>}

      {canEdit && unverified.length > 0 && (
        <section className="pg-card rda-card" aria-labelledby="rda-unv-h" ref={unvRef}>
          <div className="pg-card-head">
            <span className="pg-ico" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16h.01" /></svg>
            </span>
            <div className="pg-card-titles">
              <h2 id="rda-unv-h" className="pg-card-title">Needs verification</h2>
              <div className="pg-card-sub">{unverified.length} name{unverified.length === 1 ? "" : "s"} on the sheet don&rsquo;t match an account. The closest person is picked for each; change any that are wrong, then confirm. Nothing is added until you do.</div>
            </div>
            {(() => {
              const chosen = unverified.filter((g) => picks[keyOf(g)]);
              if (chosen.length === 0) return null;
              const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? "?";
              return (
                <button type="button" className="pg-btn primary" style={{ marginLeft: "auto" }} disabled={pending} onClick={() => setAsk({
                  title: `Confirm ${chosen.length} match${chosen.length === 1 ? "" : "es"}?`,
                  body: chosen.map((g) => `"${g.name || g.email}" → ${nameOf(picks[keyOf(g)])} (${g.count} swipe${g.count === 1 ? "" : "s"})`).join("\n")
                    + "\n\nTheir swipes go on these people's attendance, and future uploads match these names automatically.",
                  confirmLabel: "Confirm matches", tone: "primary",
                  run: () => startTransition(async () => {
                    const res = await verifyAttendanceNamesAction(chosen.map((g) => ({ name: g.name, email: g.email, userId: picks[keyOf(g)] })));
                    if (!res.ok) { setError(res.message ?? "Couldn't confirm."); return; }
                    setNotice(res.message ?? "Matched."); loadUnverified(); load();
                  }),
                })}>Confirm all matches ({chosen.length})</button>
              );
            })()}
          </div>
          {unverified.map((g) => (
            <UnverifiedRow
              key={`${g.name}|${g.email}`}
              group={g}
              pick={picks[keyOf(g)] ?? ""}
              onPick={(id) => setPicks((cur) => ({ ...cur, [keyOf(g)]: id }))}
              people={people}
              pending={pending}
              onVerify={(userId, label) => setAsk({
                title: `Add these swipes to ${label}?`,
                body: `The ${g.count} swipes from "${g.name || g.email}" go on ${label}'s attendance. Future uploads will match this name to them.`,
                confirmLabel: "Add swipes", tone: "primary",
                run: () => startTransition(async () => {
                  const res = await verifyAttendanceNameAction({ name: g.name, email: g.email, userId });
                  if (!res.ok) { setError(res.message); return; }
                  setNotice(res.message ?? "Verified."); loadUnverified(); load();
                }),
              })}
              onIgnore={() => setAsk({
                title: `Ignore "${g.name || g.email}"?`,
                body: `Its ${g.count} swipes are dropped, and later uploads skip this name.`,
                confirmLabel: "Ignore",
                run: () => startTransition(async () => {
                  const res = await ignoreAttendanceNameAction({ name: g.name, email: g.email });
                  if (!res.ok) { setError(res.message); return; }
                  setNotice(res.message ?? "Ignored."); loadUnverified();
                }),
              })}
            />
          ))}
        </section>
      )}

      {!SHOW_ENTRY_LIST && (
        // Everyone's week, the same table as Who's in on Home. Download all
        // gets the month of the week shown.
        <TeamBoard
          title="Attendance"
          reloadKey={boardKey}
          onWeekChange={(monday) => { setCustom(null); setMonth(monday.slice(0, 7)); }}
          actions={<>
            {canEdit && <>
              <input ref={fileRef} type="file" accept=".xlsx" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); }} />
              <button type="button" className="pg-btn" disabled={pending} onClick={() => fileRef.current?.click()}>Upload office sheet</button>
            </>}
            {/* Add entry removed (30 Dec 2026); the entry dialog stays for later. */}
            <button type="button" className="pg-btn primary" disabled={pending} title={`Download everyone for ${monthLabel(month)}`} onClick={() => download("all")}>Download all</button>
          </>}
        />
      )}

      {SHOW_ENTRY_LIST && <section className="pg-card rda-card" aria-labelledby="rda-team-h">
        <div className="pg-card-head">
          <span className="pg-ico" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
          </span>
          <div className="pg-card-titles">
            <h2 id="rda-team-h" className="pg-card-title">Team attendance</h2>
            {rows && <div className="pg-card-sub">{groups.length} day{groups.length === 1 ? "" : "s"} with entries</div>}
          </div>
          <div className="rda-bal-acts">
            {canEdit && <>
              <input ref={fileRef} type="file" accept=".xlsx" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); }} />
              <button type="button" className="pg-btn" disabled={pending} onClick={() => fileRef.current?.click()}>Upload office sheet</button>
            </>}
            <button type="button" className="pg-btn" disabled={pending} onClick={() => setAdding({ userId: personId, date: todayISOLocal() })}>Add entry</button>
            {personId && (
              <button type="button" className="pg-btn primary" disabled={pending} onClick={() => download("selected")}>Download selected</button>
            )}
            <button type="button" className={personId ? "pg-btn" : "pg-btn primary"} disabled={pending} onClick={() => download("all")}>
              Download all
            </button>
          </div>
        </div>

        <div className="rda-tools">
          <PersonPicker
            className="rdr-who" size="sm" people={people} value={personId} onChange={setPersonId}
            topOption={{ value: "", label: "All employees" }} placeholder="All employees" searchPlaceholder="Search people" aria-label="Employee"
          />
          <MonthPicker value={custom ? custom.to.slice(0, 7) : month} max={todayISOLocal().slice(0, 7)} showArrows aria-label="Month"
            onChange={(m) => { setCustom(null); setMonth(m); }} />
          {custom && (
            <span className="rdr-range">
              {fmtDay(custom.from)} - {fmtDay(custom.to)}
              <button type="button" className="rda-lnk" onClick={() => { setMonth(custom.to.slice(0, 7)); setCustom(null); }}>Show the whole month</button>
            </span>
          )}
        </div>

        {!rows ? (
          <p className="pg-empty">Loading…</p>
        ) : groups.length === 0 ? (
          <p className="pg-empty">Nothing recorded for {personId ? "this person" : "anyone"} in these dates. Upload the office sheet, or pick another month.</p>
        ) : (
          <>
            <div className="sb-scroll">
              <table className="sb-t att-t rdr-ta-t">
                <thead>
                  <tr>
                    <th scope="col" style={{ width: "30%" }}>Person</th>
                    <th scope="col" style={{ width: "18%" }}>Date</th>
                    <th scope="col" style={{ width: "32%" }}>First and last entry</th>
                    <th scope="col" style={{ width: "12%" }}>Total</th>
                    <th scope="col" aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((g) => {
                    const times = g.events.map((e) => e.time);
                    const span = spanLabel(times);
                    const first = hm(times[0]);
                    const last = times.length > 1 ? hm(times[times.length - 1]) : null;
                    const isEditing = editing === g.key;
                    const isOpen = open.has(g.key) || isEditing;
                    return (
                      <Fragment key={g.key}>
                        <tr className="att-tr has-times" onClick={() => { if (!isEditing) toggleOpen(g.key); }} aria-expanded={isOpen}>
                          <td>
                            <span className="rda-person">
                              <button type="button" className="att-toggle rdr-toggle" aria-label={`${isOpen ? "Hide" : "Show"} every entry for ${g.name} on ${dayMonth(g.date)}`}
                                disabled={isEditing} onClick={(e) => { e.stopPropagation(); toggleOpen(g.key); }}>{CHEV(isOpen)}</button>
                              <PersonAvatar name={g.name} userId={g.userId} size={28} decorative />
                              <span className="rda-person-name">{g.name}</span>
                            </span>
                          </td>
                          <td className="rda-nowrap">
                            <span className="att-dnum">{dayMonth(g.date)}</span> <span className="att-dwk">{fmtWeekday(g.date).slice(0, 3)}</span>
                          </td>
                          <td className="rda-nowrap">
                            {first}{last ? ` - ${last}` : ""} <span className="att-dwk">· {times.length} entr{times.length === 1 ? "y" : "ies"}</span>
                          </td>
                          <td className="rda-nowrap">{span ?? <span className="att-dwk">-</span>}</td>
                          <td style={{ textAlign: "right" }}>
                            {canEdit && <button type="button" className="rda-lnk" aria-pressed={isEditing} onClick={(e) => { e.stopPropagation(); toggleEdit(g.key); }}>{isEditing ? "Done" : "Edit"}</button>}
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="att-times-tr rdr-times-tr">
                            <td colSpan={5}>
                              {isEditing ? (
                                <DayEditor
                                  group={g}
                                  pending={pending}
                                  onSave={(e, t) => change(() => updateAttendanceEventAction({ id: e.id, date: e.date, time: t }))}
                                  onDelete={(e, label) => setAsk({
                                    title: "Delete this entry?",
                                    body: `${label} at ${hm(e.time)} for ${g.name} on ${dayMonth(g.date)}. It's taken off their attendance and totals, and kept in the record.`,
                                    confirmLabel: "Delete entry",
                                    run: () => change(() => deleteAttendanceEventAction(e.id)),
                                  })}
                                  onDeleteDay={() => setAsk({
                                    title: "Delete the whole day?",
                                    body: `All ${g.events.length} entr${g.events.length === 1 ? "y" : "ies"} for ${g.name} on ${dayMonth(g.date)} ${fmtWeekday(g.date).slice(0, 3)} are taken off their attendance and totals, and kept in the record.`,
                                    confirmLabel: "Delete day",
                                    run: () => { setEditing(null); change(() => deleteAttendanceDayAction({ userId: g.userId, date: g.date })); },
                                  })}
                                  onAdd={(t) => change(() => addAttendanceEventAction({ userId: g.userId, date: g.date, time: t }))}
                                />
                              ) : (
                                <div className="rdr-line" aria-label={`Every entry for ${g.name} on ${dayMonth(g.date)}`}>
                                  {g.events.map((e, i) => (
                                    <div key={e.id} className="rdr-ev">
                                      <span className={`rdr-ev-dot${i % 2 ? " is-out" : ""}`} aria-hidden="true" />
                                      <span className="rdr-ev-time">{hm(e.time)}</span>
                                      <span className="rdr-ev-what">{i % 2 ? "Clock out" : "Clock in"}</span>
                                      <span className="rdr-ev-src">{where(e)}</span>
                                      {e.addedLater && <span className="rdr-ev-src is-later" title="Added afterwards by them">added later</span>}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {groups.length > MAX_DAYS_SHOWN && <p className="pg-empty">Showing the newest {MAX_DAYS_SHOWN} days. Pick a person or another month to see the rest.</p>}
          </>
        )}
      </section>}

      {adding && (
        <EntryModal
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
      {ask && (
        <ConfirmDialog
          title={ask.title}
          body={ask.body}
          confirmLabel={ask.confirmLabel}
          tone={ask.tone ?? "danger"}
          pending={pending}
          onConfirm={() => { const run = ask.run; setAsk(null); run(); }}
          onCancel={() => setAsk(null)}
        />
      )}
    </>
  );
}

/**
 * One day opened with Edit: each entry's time with Save once it differs and
 * Delete, Delete the whole day, and a new entry. Every change is saved
 * straight to the record (deletes are soft: hidden, kept).
 */
function DayEditor({ group, pending, onSave, onDelete, onDeleteDay, onAdd }: {
  group: DayGroup;
  pending: boolean;
  onSave: (e: AttendanceBrowseRow, time: string) => void;
  onDelete: (e: AttendanceBrowseRow, label: string) => void;
  onDeleteDay: () => void;
  onAdd: (time: string) => void;
}) {
  return (
    <div className="rdr-edit">
      <div className="rdr-edit-hint">Change a time and press Save, or delete an entry. Times are IST.</div>
      {group.events.map((e, i) => {
        const label = i % 2 ? "Clock out" : "Clock in";
        return (
          <InlineEntry key={e.id} time={hhmmIST(e.time)} label={label} sub={where(e)} pending={pending}
            onSave={(t) => onSave(e, t)} onDelete={() => onDelete(e, label)} later={e.addedLater} />
        );
      })}
      <InlineEntry time="" label="New entry" isNew pending={pending} onSave={onAdd} />
      <div className="rdr-edit-foot">
        <button type="button" className="rda-lnk is-danger" disabled={pending} onClick={onDeleteDay}>Delete the whole day</button>
      </div>
    </div>
  );
}

/** One entry edited in place: our time picker, Save (or Add) once it differs, and Delete. */
function InlineEntry({ time, label, sub, later, isNew, pending, onSave, onDelete }: {
  time: string; label: string; sub?: string; later?: boolean; isNew?: boolean; pending: boolean; onSave: (time: string) => void; onDelete?: () => void;
}) {
  const [v, setV] = useState(time);
  useEffect(() => setV(time), [time]);
  const changed = v !== time && v !== "";
  return (
    <div className={`rdr-entry${isNew ? " is-new" : ""}`}>
      <span className="rdr-entry-label">{label}{sub && <span className="rdr-entry-sub">{sub}{later ? " · added later" : ""}</span>}</span>
      <TimePicker className="rdr-entry-time" size="sm" value={v} onChange={setV} placeholder={isNew ? "Add a time" : "Select time"}
        aria-label={isNew ? "Time for a new entry (IST)" : `${label} time (IST)`} />
      <button type="button" className="pg-btn primary" disabled={pending || !changed} onClick={() => { onSave(v); if (isNew) setV(""); }}>{isNew ? "Add" : "Save"}</button>
      {onDelete && <button type="button" className="rda-lnk is-danger" disabled={pending} onClick={onDelete}>Delete</button>}
    </div>
  );
}

/** Add one entry for anyone, on any day. */
function EntryModal({
  initial,
  people,
  pending,
  onClose,
  onSave,
}: {
  initial: { userId: string; date: string; time: string };
  people: PickerPerson[];
  pending: boolean;
  onClose: () => void;
  onSave: (v: { userId: string; date: string; time: string }) => void;
}) {
  const [userId, setUserId] = useState(initial.userId);
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time);
  const [localError, setLocalError] = useState<string | null>(null);
  return (
    <Modal
      title="Add an attendance entry"
      onClose={onClose}
      footer={
        <>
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
      <span className="rda-mod rdr-mod" hidden />
      {localError && <div className="rda-note is-err" role="alert">{localError}</div>}
      <div>
        <span className="fp-label" id="rdr-add-person">Person</span>
        <PersonPicker people={people} value={userId} onChange={setUserId} placeholder="Choose a person" aria-labelledby="rdr-add-person" />
      </div>
      <div className="fp-fields">
        <div>
          <label className="fp-label" htmlFor="rdr-add-date">Date</label>
          <DatePicker flow id="rdr-add-date" value={date} max={todayISOLocal()} onChange={setDate} />
        </div>
        <div>
          <label className="fp-label" htmlFor="rdr-add-time">Time (IST)</label>
          <TimePicker id="rdr-add-time" value={time} onChange={setTime} />
        </div>
      </div>
    </Modal>
  );
}

/** One unrecognised name from the sheet, with likely accounts to confirm, or a way to pick someone else, or to ignore it. */
function UnverifiedRow({
  group,
  pick,
  onPick,
  people,
  pending,
  onVerify,
  onIgnore,
}: {
  group: UnverifiedGroup;
  /** Who this name is, as picked (the closest match to start with); "" = not yet. */
  pick: string;
  onPick: (userId: string) => void;
  people: PickerPerson[];
  pending: boolean;
  onVerify: (userId: string, label: string) => void;
  onIgnore: () => void;
}) {
  const label = (id: string) => people.find((p) => p.id === id)?.name ?? "";
  return (
    <div className="rda-unv">
      <div className="rda-row-main">
        <span className="rda-row-title">
          &ldquo;{group.name || "(no name)"}&rdquo;
          {group.email && <span className="rda-soft" style={{ fontWeight: 400 }}> · {group.email}</span>}
        </span>
        <span className="rda-row-sub">{group.count} swipe{group.count === 1 ? "" : "s"} · {fmtDay(group.from)}{group.from === group.to ? "" : ` to ${fmtDay(group.to)}`}</span>
      </div>
      <div className="rda-unv-btns">
        {group.suggestions.length > 0 && <span className="rda-soft" style={{ fontSize: 12.5 }}>{pick && pick === group.suggestions[0]?.id ? "Closest match:" : "Is:"}</span>}
        <div style={{ width: 230, maxWidth: "100%" }}>
          <PersonPicker size="sm" people={people} value={pick} onChange={onPick} placeholder="Who is this?" aria-label={`Who is ${group.name}?`} />
        </div>
        {pick && (
          <button type="button" className="pg-btn" disabled={pending} onClick={() => onVerify(pick, label(pick))}>
            Confirm
          </button>
        )}
        {pick && <button type="button" className="rda-lnk" disabled={pending} onClick={() => onPick("")}>Skip for now</button>}
        <button type="button" className="rda-lnk is-danger" disabled={pending} onClick={onIgnore}>Not staff, ignore</button>
      </div>
    </div>
  );
}

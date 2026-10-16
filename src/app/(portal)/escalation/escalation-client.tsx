"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { getEscalationChannelsAction, saveEscalationChannelsAction } from "@/app/actions";
import type { EscalationChannel, EscalationSnapshot } from "@/lib/slack-relay";

type LoadResult = { ok: true; data: EscalationSnapshot } | { ok: false; message: string };
type FieldKey = "stage1_email" | "stage2_email" | "stage3_email" | "stage4_email";
const FIELDS: FieldKey[] = ["stage1_email", "stage2_email", "stage3_email", "stage4_email"];

/** One soft tint per ladder step, so the steps read as a sequence. */
const STEP_TINTS = ["var(--studio-blue-tint)", "var(--studio-peach)", "var(--studio-mint)", "#F3E3F7"];

/** "Last changed 3 hours ago" - client-only, like the notification bell's
 *  timestamps, so the server's clock at render time doesn't get baked in and
 *  mismatch a second after hydration. */
function ago(ms: number): string {
  const secs = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (secs < 60) return "just now";
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins} min${mins === 1 ? "" : "s"} ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? "" : "s"} ago`;
  return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

/** 15 -> "15 min", 60 -> "1 hr", 90 -> "1.5 hrs", 180 -> "3 hrs". */
function formatMinutes(mins: number): string {
  if (mins < 60) return `${mins} min`;
  const hrs = mins / 60;
  const rounded = Math.round(hrs * 10) / 10;
  return `${rounded} hr${rounded === 1 ? "" : "s"}`;
}

/** [1] -> "1", [1,2] -> "1 and 2", [1,2,3] -> "1, 2 and 3" - the earlier
 *  escalations a later one re-emails, read as a sentence rather than a list. */
function joinEscalationNumbers(nums: number[]): string {
  if (nums.length === 1) return `${nums[0]}`;
  return `${nums.slice(0, -1).join(", ")} and ${nums[nums.length - 1]}`;
}

/** Split "a@x.com, b@x.com" into ["a@x.com","b@x.com"], trimmed, empties dropped. */
function splitEmails(value: string): string[] {
  return value.split(",").map((s) => s.trim()).filter(Boolean);
}

function invalidEmails(value: string, domains: string[]): string[] {
  return splitEmails(value).filter((e) => !domains.some((d) => e.toLowerCase().endsWith(`@${d.toLowerCase()}`)));
}

type Row = {
  stage1_email: string; stage2_email: string; stage3_email: string; stage4_email: string;
  /** Effective minutes per stage; NaN while a box holds something that isn't a number. */
  minutes: number[];
};
const MAX_MINUTES = 7 * 24 * 60;
const rowOf = (c: EscalationChannel, stages: EscalationSnapshot["stages"]): Row => ({
  stage1_email: c.stage1_email, stage2_email: c.stage2_email, stage3_email: c.stage3_email, stage4_email: c.stage4_email,
  minutes: [c.stage1_minutes, c.stage2_minutes, c.stage3_minutes, c.stage4_minutes].map(
    (m, i) => m ?? stages[i]?.after_minutes ?? 0
  ),
});
const rowEqual = (a: Row, b: Row) =>
  FIELDS.every((f) => a[f] === b[f]) && a.minutes.every((m, i) => m === b.minutes[i]);
/** Whole minutes, 1 minute to 7 days, each stage later than the one before. */
const ladderValid = (mins: number[]) =>
  mins.every((m, i) => Number.isInteger(m) && m >= 1 && m <= MAX_MINUTES && (i === 0 || m > mins[i - 1]));

/** The info button in the page's header: opens How the ladder works. */
export function LadderInfoButton() {
  return (
    <button type="button" className="btn btn-ghost btn-round" title="How the ladder works" aria-label="How the ladder works"
      onClick={() => window.dispatchEvent(new Event("aydus:ladder-info"))}>
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><path d="M12 7.5h.01" /></svg>
    </button>
  );
}

export function EscalationClient({ initial }: { initial: LoadResult }) {
  const [ladderOpen, setLadderOpen] = useState(false);
  useEffect(() => {
    const open = () => setLadderOpen(true);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setLadderOpen(false); };
    window.addEventListener("aydus:ladder-info", open);
    document.addEventListener("keydown", esc);
    return () => { window.removeEventListener("aydus:ladder-info", open); document.removeEventListener("keydown", esc); };
  }, []);
  const [snapshot, setSnapshot] = useState<EscalationSnapshot | null>(initial.ok ? initial.data : null);
  const [loadError, setLoadError] = useState<string | null>(initial.ok ? null : initial.message);
  const [values, setValues] = useState<Record<string, Row>>(
    () => initial.ok ? Object.fromEntries(initial.data.channels.map((c) => [c.channel_id, rowOf(c, initial.data.stages)])) : {}
  );
  const [rejected, setRejected] = useState<Record<string, Set<FieldKey>>>({});
  const [banner, setBanner] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [mounted, setMounted] = useState(false);
  const [loading, startLoad] = useTransition();
  const [saving, startSave] = useTransition();

  useEffect(() => setMounted(true), []);

  function resetFrom(snap: EscalationSnapshot) {
    setSnapshot(snap);
    setValues(Object.fromEntries(snap.channels.map((c) => [c.channel_id, rowOf(c, snap.stages)])));
  }

  function load() {
    startLoad(async () => {
      const res = await getEscalationChannelsAction();
      if (res.ok) {
        setLoadError(null);
        resetFrom(res.data);
      } else {
        setLoadError(res.message);
      }
    });
  }

  const domains = snapshot?.allowed_domains ?? [];
  const domainList = domains.map((d) => `@${d}`).join(", ");

  const channels = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.channels.filter((c) => c.is_member);
  }, [snapshot]);

  const dirtyIds = useMemo(() => {
    if (!snapshot) return [] as string[];
    return snapshot.channels
      .filter((c) => values[c.channel_id] && !rowEqual(values[c.channel_id], rowOf(c, snapshot.stages)))
      .map((c) => c.channel_id);
  }, [snapshot, values]);

  const invalidCount = useMemo(() => {
    let n = 0;
    for (const id of dirtyIds) {
      const row = values[id];
      if (!row) continue;
      for (const f of FIELDS) n += invalidEmails(row[f], domains).length;
    }
    return n;
  }, [dirtyIds, values, domains]);

  const badTimingIds = useMemo(
    () => dirtyIds.filter((id) => values[id] && !ladderValid(values[id].minutes)),
    [dirtyIds, values]
  );

  function setMinutes(channelId: string, index: number, minutes: number) {
    setValues((v) => {
      const row = v[channelId];
      const next = [...row.minutes];
      next[index] = minutes;
      return { ...v, [channelId]: { ...row, minutes: next } };
    });
  }

  function setField(channelId: string, field: FieldKey, value: string) {
    setValues((v) => ({ ...v, [channelId]: { ...v[channelId], [field]: value } }));
    setRejected((r) => {
      if (!r[channelId]?.has(field)) return r;
      const next = new Set(r[channelId]);
      next.delete(field);
      return { ...r, [channelId]: next };
    });
  }

  function save() {
    if (dirtyIds.length === 0 || invalidCount > 0 || badTimingIds.length > 0) return;
    startSave(async () => {
      // A stage left at its default is sent as null, so the channel keeps
      // following the default if it's ever changed, instead of a copy of it.
      const payload = dirtyIds.map((id) => {
        const { minutes, ...emails } = values[id];
        const timing = Object.fromEntries(
          minutes.map((m, i) => [`stage${i + 1}_minutes`, m === snapshot!.stages[i]?.after_minutes ? null : m])
        );
        return { channel_id: id, ...emails, ...timing };
      });
      const res = await saveEscalationChannelsAction(payload);
      if (!res.ok) {
        setBanner({ tone: "err", text: res.message });
        return;
      }
      resetFrom({ ...snapshot!, channels: res.data.channels });
      const timingFails = res.data.timing_rejected ?? [];
      if (timingFails.length > 0) {
        setRejected({});
        setBanner({ tone: "err", text: `Saved, but the timings for ${timingFails.length} channel${timingFails.length === 1 ? "" : "s"} weren't accepted: ${timingFails[0].reason}` });
      } else if (res.data.rejected.length > 0) {
        const byChannel: Record<string, Set<FieldKey>> = {};
        for (const r of res.data.rejected) {
          const key = `stage${r.stage}_email` as FieldKey;
          (byChannel[r.channel_id] ??= new Set()).add(key);
        }
        setRejected(byChannel);
        setBanner({
          tone: "err",
          text: `Saved ${res.data.saved.length} channel${res.data.saved.length === 1 ? "" : "s"} - but ${res.data.rejected.length} address${res.data.rejected.length === 1 ? "" : "es"} ${res.data.rejected.length === 1 ? "was" : "were"} outside ${domainList || "the allowed domains"} and stayed out. Fixed below in red.`,
        });
      } else {
        setRejected({});
        setBanner({ tone: "ok", text: `Saved ${res.data.saved.length} channel${res.data.saved.length === 1 ? "" : "s"}.` });
      }
    });
  }

  if (loadError) {
    return (
      <div className="studio-card" style={{ padding: "30px 24px", textAlign: "center" }}>
        <p style={{ fontSize: 15.5, color: "var(--soft)", margin: "0 0 14px" }}>{loadError}</p>
        <button type="button" className="btn" onClick={load} disabled={loading}>
          {loading ? "Trying…" : "Try again"}
        </button>
      </div>
    );
  }
  if (!snapshot) return null;

  const stages = snapshot.stages;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {ladderOpen && (
        <div onClick={() => setLadderOpen(false)} style={{ position: "fixed", inset: 0, background: "rgba(20,22,31,.4)", zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center", padding: 20, animation: "ui-scrim-in .2s ease" }}>
          <div role="dialog" aria-modal="true" aria-label="How the ladder works" onClick={(e) => e.stopPropagation()}
            style={{ width: "min(860px, 100%)", maxHeight: "calc(100dvh - 40px)", overflowY: "auto", boxSizing: "border-box", background: "#fff", borderRadius: 22, padding: 24, animation: "ui-sheet-in .3s var(--ease-out)", position: "relative" }}>
            <button type="button" aria-label="Close" onClick={() => setLadderOpen(false)}
              style={{ position: "absolute", top: 18, right: 18, width: 34, height: 34, border: 0, borderRadius: "50%", background: "var(--studio-ground)", cursor: "pointer", color: "var(--soft)", display: "grid", placeItems: "center" }}>
              <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
            </button>
      {/* The default ladder, step by step. */}
      <section style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <h2 className="studio-card-title">How the ladder works</h2>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(190px, 100%), 1fr))", gap: 10 }}>
          {stages.map((st, i) => (
            <div key={st.stage} style={{ background: STEP_TINTS[i % STEP_TINTS.length], borderRadius: 16, padding: "14px 16px", display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span aria-hidden="true" style={{ width: 26, height: 26, borderRadius: "50%", background: "#fff", display: "grid", placeItems: "center", fontSize: 13, fontWeight: 800 }}>{i + 1}</span>
                <span style={{ fontSize: 13, fontWeight: 700, color: "#3A3F4F" }}>after {formatMinutes(st.after_minutes)}</span>
              </div>
              <div style={{ fontSize: 14, lineHeight: 1.45 }}>
                {i === 0
                  ? "The person tagged in the message, plus whoever is set for escalation 1."
                  : `Whoever is set for escalation ${i + 1}, plus everyone from escalation ${joinEscalationNumbers(Array.from({ length: i }, (_, k) => k + 1))}.`}
              </div>
            </div>
          ))}
          <div style={{ background: "var(--panel)", borderRadius: 16, padding: "14px 16px", display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span aria-hidden="true" style={{ width: 26, height: 26, borderRadius: "50%", background: "#fff", display: "grid", placeItems: "center" }}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></svg>
              </span>
              <span style={{ fontSize: 13, fontWeight: 700, color: "#3A3F4F" }}>then every {formatMinutes(snapshot.repeat_minutes)}</span>
            </div>
            <div style={{ fontSize: 14, lineHeight: 1.45 }}>
              Everyone is reminded until an @{domains[0] ?? "aydus.co"} teammate replies or reacts anywhere in the channel.
            </div>
          </div>
        </div>
        <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 4, fontSize: 13.5, color: "var(--soft)", lineHeight: 1.5 }}>
          <li>Only {domainList || "internal"} addresses are accepted. This ladder is internal-only.</li>
          <li>Each box takes more than one address. Separate them with commas.</li>
          <li>Each channel can set its own timings: change the time above any box. Each escalation has to come after the one before it.</li>
          <li>Add a channel by inviting the bot into it: <code>/invite @Mention Relay</code> in Slack.</li>
        </ul>
      </section>
          </div>
        </div>
      )}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <h2 className="studio-card-title">Channels</h2>
          <span className="studio-count">{channels.length}</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          {banner && (
            <span className={`badge ${banner.tone === "ok" ? "badge-ok" : "badge-err"}`} style={{ fontSize: 12.5, maxWidth: 520 }}>
              {banner.text}
            </span>
          )}
          <button type="button" className="btn btn-ghost" onClick={load} disabled={loading || saving}>
            {loading ? "Refreshing…" : "Refresh"}
          </button>
          <button type="button" className="btn" onClick={save} disabled={dirtyIds.length === 0 || invalidCount > 0 || badTimingIds.length > 0 || saving}>
            {saving ? "Saving…" : dirtyIds.length > 0 ? `Save changes (${dirtyIds.length})` : "Save changes"}
          </button>
        </div>
      </div>

      {channels.length === 0 ? (
        <div className="studio-card" style={{ padding: "34px 24px", textAlign: "center" }}>
          <p style={{ fontSize: 16, fontWeight: 600, margin: "0 0 4px" }}>The bot isn&rsquo;t in any channels yet.</p>
          <p className="faint" style={{ fontSize: 13.5, margin: 0 }}>
            Invite it with <code>/invite @Mention Relay</code> in Slack, then check back in a minute -
            it picks up new channels on its next poll.
          </p>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {channels.map((c) => (
            <ChannelCard
              key={c.channel_id}
              channel={c}
              stages={stages}
              domains={domains}
              row={values[c.channel_id] ?? rowOf(c, stages)}
              rejectedFields={rejected[c.channel_id]}
              onChange={(f, v) => setField(c.channel_id, f, v)}
              onMinutes={(i, m) => setMinutes(c.channel_id, i, m)}
              mounted={mounted}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function ChannelCard({
  channel, stages, domains, row, rejectedFields, onChange, onMinutes, mounted,
}: {
  channel: EscalationChannel;
  stages: EscalationSnapshot["stages"];
  domains: string[];
  row: Row;
  rejectedFields: Set<FieldKey> | undefined;
  onChange: (field: FieldKey, value: string) => void;
  onMinutes: (index: number, minutes: number) => void;
  mounted: boolean;
}) {
  const timingOk = ladderValid(row.minutes);
  return (
    <div className="studio-card" style={{ padding: "18px 22px" }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", marginBottom: 4 }}>
        <span style={{ fontSize: 17, fontWeight: 700 }}><span style={{ color: "var(--studio-blue)" }}>#</span>{channel.channel_name}</span>
        <span className="faint" style={{ fontSize: 12.5, marginLeft: "auto" }}>
          {mounted && channel.updated_at ? `last changed ${ago(channel.updated_at)}` : ""}
        </span>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12, marginTop: 12 }}>
        {stages.map((st, i) => {
          const field = FIELDS[i];
          if (!field) return null;
          const value = row[field];
          // Nothing saved yet for stages 2-4 doesn't mean nobody's getting the
          // email - it means the default is. Showing that as faint placeholder
          // text read as "unassigned," so an untouched box now displays the
          // default as a real value. It only becomes an actual saved override
          // the moment it's edited; left alone, the channel still just inherits
          // whatever the default is at send time, exactly as before.
          const showingDefault = !value && st.stage !== 1 && !!st.default_email;
          const displayValue = showingDefault ? st.default_email! : value;
          const bad = invalidEmails(value, domains);
          const flagged = rejectedFields?.has(field);
          return (
            <div key={st.stage}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, fontWeight: 600, color: "var(--soft)", marginBottom: 6 }}>
                <span>Escalation {i + 1}, after</span>
                <TimeField
                  minutes={row.minutes[i]}
                  onChange={(m) => onMinutes(i, m)}
                  invalid={!timingOk && !(Number.isInteger(row.minutes[i]) && row.minutes[i] >= 1 && (i === 0 || row.minutes[i] > row.minutes[i - 1]))}
                />
              </div>
              <input
                type="email"
                multiple
                value={displayValue}
                onChange={(e) => onChange(field, e.target.value)}
                placeholder={st.stage === 1 ? "Required - no default" : ""}
                title={showingDefault ? "The default for this stage - edit to set a different address" : undefined}
                style={{
                  width: "100%", boxSizing: "border-box", fontFamily: "var(--font-sans)", fontSize: 14, minHeight: 42, padding: "9px 13px", borderRadius: 12,
                  border: `1px solid ${bad.length || flagged ? "var(--err-ln)" : "transparent"}`,
                  background: bad.length || flagged ? "var(--err-bg)" : "var(--panel)",
                  color: "var(--ink)", outline: "none",
                }}
              />
              {bad.length > 0 && (
                <p className="faint" style={{ color: "var(--err)", fontSize: 11.5, margin: "5px 0 0" }}>
                  {bad.join(", ")} must end in @{domains[0] ?? "aydus.co"}.
                </p>
              )}
              {bad.length === 0 && flagged && (
                <p className="faint" style={{ color: "var(--err)", fontSize: 11.5, margin: "5px 0 0" }}>
                  Rejected by the relay - cleared.
                </p>
              )}
            </div>
          );
        })}
      </div>
      {!timingOk && (
        <p className="faint" style={{ color: "var(--err)", fontSize: 11.5, margin: "8px 0 0" }}>
          Each escalation must be at least 1 minute, at most 7 days, and later than the one before it.
        </p>
      )}
    </div>
  );
}

/**
 * "15 [min]" or "3 [hrs]" - edits a stage's timing in whichever unit reads
 * naturally, always handing minutes back up. NaN means "not a number yet".
 */
function TimeField({ minutes, onChange, invalid }: { minutes: number; onChange: (m: number) => void; invalid: boolean }) {
  const naturalUnit = (m: number): "min" | "hrs" => (m >= 60 && m % 60 === 0 ? "hrs" : "min");
  const [unit, setUnit] = useState<"min" | "hrs">(() => naturalUnit(minutes));
  const [draft, setDraft] = useState(() => String(naturalUnit(minutes) === "hrs" ? minutes / 60 : minutes));
  const factor = unit === "hrs" ? 60 : 1;
  const toMinutes = (text: string, f: number) => {
    const n = parseFloat(text);
    return Number.isFinite(n) ? Math.round(n * f) : NaN;
  };

  // Follow outside changes (a save, a refresh) without fighting the person typing.
  useEffect(() => {
    if (Number.isNaN(minutes) || toMinutes(draft, factor) === minutes) return;
    const u = naturalUnit(minutes);
    setUnit(u);
    setDraft(String(u === "hrs" ? minutes / 60 : minutes));
  }, [minutes]); // eslint-disable-line react-hooks/exhaustive-deps

  const box: React.CSSProperties = {
    fontFamily: "var(--font-sans)", fontSize: 12.5, fontWeight: 600, color: "var(--ink)", background: "transparent",
    border: "none", borderBottom: `1px solid ${invalid ? "var(--err)" : "var(--line)"}`, outline: "none", padding: "1px 2px",
  };
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
      <input
        inputMode="decimal"
        value={draft}
        onChange={(e) => { setDraft(e.target.value); onChange(toMinutes(e.target.value, factor)); }}
        aria-label="Time before this escalation"
        style={{ ...box, width: 38, textAlign: "right" }}
      />
      <select
        value={unit}
        onChange={(e) => {
          const u = e.target.value as "min" | "hrs";
          setUnit(u);
          onChange(toMinutes(draft, u === "hrs" ? 60 : 1));
        }}
        style={{ ...box, cursor: "pointer" }}
      >
        <option value="min">min</option>
        <option value="hrs">hrs</option>
      </select>
    </span>
  );
}

"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { getEscalationChannelsAction, saveEscalationChannelsAction } from "@/app/actions";
import type { EscalationChannel, EscalationSnapshot } from "@/lib/slack-relay";

type LoadResult = { ok: true; data: EscalationSnapshot } | { ok: false; message: string };
type FieldKey = "stage1_email" | "stage2_email" | "stage3_email" | "stage4_email";
const FIELDS: FieldKey[] = ["stage1_email", "stage2_email", "stage3_email", "stage4_email"];

/** "Last changed 3 hours ago" — client-only, like the notification bell's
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

/** [1] -> "1", [1,2] -> "1 and 2", [1,2,3] -> "1, 2 and 3" — the earlier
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

type Row = { stage1_email: string; stage2_email: string; stage3_email: string; stage4_email: string };
const rowOf = (c: EscalationChannel): Row => ({
  stage1_email: c.stage1_email, stage2_email: c.stage2_email, stage3_email: c.stage3_email, stage4_email: c.stage4_email,
});
const rowEqual = (a: Row, b: Row) => FIELDS.every((f) => a[f] === b[f]);

export function EscalationClient({ initial }: { initial: LoadResult }) {
  const [snapshot, setSnapshot] = useState<EscalationSnapshot | null>(initial.ok ? initial.data : null);
  const [loadError, setLoadError] = useState<string | null>(initial.ok ? null : initial.message);
  const [values, setValues] = useState<Record<string, Row>>(
    () => Object.fromEntries((initial.ok ? initial.data.channels : []).map((c) => [c.channel_id, rowOf(c)]))
  );
  const [rejected, setRejected] = useState<Record<string, Set<FieldKey>>>({});
  const [banner, setBanner] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [mounted, setMounted] = useState(false);
  const [loading, startLoad] = useTransition();
  const [saving, startSave] = useTransition();

  useEffect(() => setMounted(true), []);

  function resetFrom(snap: EscalationSnapshot) {
    setSnapshot(snap);
    setValues(Object.fromEntries(snap.channels.map((c) => [c.channel_id, rowOf(c)])));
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
    // Channels the bot is still in first — a removed channel is a fix someone
    // still needs to make, not the first thing they should have to scroll past.
    return [...snapshot.channels].sort((a, b) => Number(b.is_member) - Number(a.is_member));
  }, [snapshot]);

  const dirtyIds = useMemo(() => {
    if (!snapshot) return [] as string[];
    return snapshot.channels
      .filter((c) => values[c.channel_id] && !rowEqual(values[c.channel_id], rowOf(c)))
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
    if (dirtyIds.length === 0 || invalidCount > 0) return;
    startSave(async () => {
      const payload = dirtyIds.map((id) => ({ channel_id: id, ...values[id] }));
      const res = await saveEscalationChannelsAction(payload);
      if (!res.ok) {
        setBanner({ tone: "err", text: res.message });
        return;
      }
      resetFrom({ ...snapshot!, channels: res.data.channels });
      if (res.data.rejected.length > 0) {
        const byChannel: Record<string, Set<FieldKey>> = {};
        for (const r of res.data.rejected) {
          const key = `stage${r.stage}_email` as FieldKey;
          (byChannel[r.channel_id] ??= new Set()).add(key);
        }
        setRejected(byChannel);
        setBanner({
          tone: "err",
          text: `Saved ${res.data.saved.length} channel${res.data.saved.length === 1 ? "" : "s"} — but ${res.data.rejected.length} address${res.data.rejected.length === 1 ? "" : "es"} ${res.data.rejected.length === 1 ? "was" : "were"} outside ${domainList || "the allowed domains"} and stayed out. Fixed below in red.`,
        });
      } else {
        setRejected({});
        setBanner({ tone: "ok", text: `Saved ${res.data.saved.length} channel${res.data.saved.length === 1 ? "" : "s"}.` });
      }
    });
  }

  if (loadError) {
    return (
      <div className="card" style={{ padding: "30px 24px", textAlign: "center" }}>
        <p className="serif muted" style={{ fontSize: 17, margin: "0 0 14px" }}>{loadError}</p>
        <button type="button" className="btn" onClick={load} disabled={loading}>
          {loading ? "Trying…" : "Try again"}
        </button>
      </div>
    );
  }
  if (!snapshot) return null;

  const stages = snapshot.stages;

  return (
    <div>
      <div style={{ margin: "0 0 8px", maxWidth: "68ch" }}>
        {stages.map((st, i) => (
          <p key={st.stage} className="serif muted" style={{ fontSize: 17, margin: "0 0 10px" }}>
            <strong>Escalation {i + 1}</strong> — after {formatMinutes(st.after_minutes)}:{" "}
            {i === 0
              ? "the person tagged in the message, plus whoever's set for Escalation 1 here."
              : `whoever's set for Escalation ${i + 1} here, plus everyone from Escalation ${joinEscalationNumbers(
                  Array.from({ length: i }, (_, k) => k + 1)
                )}.`}
          </p>
        ))}
        <p className="serif muted" style={{ fontSize: 17, margin: "0 0 10px" }}>
          After that, the whole group is reminded every {formatMinutes(snapshot.repeat_minutes)} until
          someone reacts or replies in Slack from an @{domains[0] ?? "aydus.co"} teammate — anywhere in the channel,
          it doesn&rsquo;t have to be in the thread.
        </p>
      </div>
      <p className="faint" style={{ fontSize: 13.5, margin: "0 0 8px" }}>
        Only {domainList || "internal"} addresses are accepted; anything else is ignored, since this
        ladder is internal-only. A channel is added to the list below by inviting the bot into it —{" "}
        <code>/invite @Mention Relay</code> in Slack.
      </p>
      <p className="faint" style={{ fontSize: 13.5, margin: "0 0 26px" }}>
        Each box takes more than one address — separate them with commas.
      </p>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 14, flexWrap: "wrap", marginBottom: 18 }}>
        <button type="button" className="btn-ghost" onClick={load} disabled={loading || saving} style={{ padding: "9px 16px", fontSize: 13 }}>
          {loading ? "Refreshing…" : "Refresh"}
        </button>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          {banner && (
            <span className={`badge ${banner.tone === "ok" ? "badge-ok" : "badge-err"}`} style={{ fontSize: 11.5, textTransform: "none", letterSpacing: 0 }}>
              {banner.text}
            </span>
          )}
          <button type="button" className="btn" onClick={save} disabled={dirtyIds.length === 0 || invalidCount > 0 || saving} style={{ padding: "10px 20px", fontSize: 13.5 }}>
            {saving ? "Saving…" : dirtyIds.length > 0 ? `Save changes (${dirtyIds.length})` : "Save changes"}
          </button>
        </div>
      </div>

      {channels.length === 0 ? (
        <div className="card" style={{ padding: "34px 24px", textAlign: "center" }}>
          <p className="serif muted" style={{ fontSize: 17, margin: "0 0 4px" }}>The bot isn&rsquo;t in any channels yet.</p>
          <p className="faint" style={{ fontSize: 13.5, margin: 0 }}>
            Invite it with <code>/invite @Mention Relay</code> in Slack, then check back in a minute —
            it picks up new channels on its next poll.
          </p>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {channels.map((c) => (
            <ChannelCard
              key={c.channel_id}
              channel={c}
              stages={stages}
              domains={domains}
              row={values[c.channel_id] ?? rowOf(c)}
              rejectedFields={rejected[c.channel_id]}
              onChange={(f, v) => setField(c.channel_id, f, v)}
              mounted={mounted}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function ChannelCard({
  channel, stages, domains, row, rejectedFields, onChange, mounted,
}: {
  channel: EscalationChannel;
  stages: EscalationSnapshot["stages"];
  domains: string[];
  row: Row;
  rejectedFields: Set<FieldKey> | undefined;
  onChange: (field: FieldKey, value: string) => void;
  mounted: boolean;
}) {
  const noStrategist = !row.stage1_email.trim();

  return (
    <div className="card" style={{ padding: "18px 22px" }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", marginBottom: 4 }}>
        <span className="serif" style={{ fontSize: 18 }}>#{channel.channel_name}</span>
        <span className="faint" style={{ fontSize: 11.5 }}>{channel.channel_id}</span>
        {!channel.is_member && (
          <span className="badge badge-err">bot removed from this channel</span>
        )}
        {noStrategist && (
          <span className="badge badge-err">no strategist</span>
        )}
        <span className="faint" style={{ fontSize: 11.5, marginLeft: "auto" }}>
          {mounted && channel.updated_at ? `last changed ${ago(channel.updated_at)}` : ""}
        </span>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12, marginTop: 12 }}>
        {stages.map((st, i) => {
          const field = FIELDS[i];
          if (!field) return null;
          const value = row[field];
          // Nothing saved yet for stages 2-4 doesn't mean nobody's getting the
          // email — it means the default is. Showing that as faint placeholder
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
              <label className="faint" style={{ display: "block", fontSize: 11.5, marginBottom: 5 }}>
                Escalation {i + 1} — after {formatMinutes(st.after_minutes)}
              </label>
              <input
                type="email"
                multiple
                value={displayValue}
                onChange={(e) => onChange(field, e.target.value)}
                placeholder={st.stage === 1 ? "Required — no default" : ""}
                title={showingDefault ? "The default for this stage — edit to set a different address" : undefined}
                style={{
                  width: "100%", fontSize: 14, padding: "8px 10px", borderRadius: 8,
                  border: `1px solid ${bad.length || flagged ? "var(--err-ln)" : "var(--line)"}`,
                  background: bad.length || flagged ? "var(--err-bg)" : "var(--sheet)",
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
                  Rejected by the relay — cleared.
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

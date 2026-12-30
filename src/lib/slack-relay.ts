/**
 * The Slack escalation relay ("Mention Relay"), a separate bot on Railway.
 *
 * The bot is the source of truth - it holds the Slack websocket and a SQLite
 * file on a Railway volume. The portal never copies that data into its own
 * database; it reads and writes it live over two JSON endpoints, server-side
 * only. The bearer token never reaches the browser - every call here runs in
 * a server action, and the client only ever sees the parsed result.
 */

const BASE_URL = process.env.RELAY_BASE_URL || "";
const TOKEN = process.env.RELAY_API_TOKEN || "";

export type EscalationStage = {
  stage: number;
  after_minutes: number;
  label: string;
  default_email: string | null;
};

export type EscalationChannel = {
  channel_id: string;
  channel_name: string;
  is_member: boolean;
  stage1_email: string;
  stage2_email: string;
  stage3_email: string;
  stage4_email: string;
  /** Effective timings in minutes - the channel's own, or the default. Absent on an older relay. */
  stage1_minutes?: number;
  stage2_minutes?: number;
  stage3_minutes?: number;
  stage4_minutes?: number;
  custom_minutes?: boolean;
  updated_at: number | null;
};

/** One channel's edits. A minutes field set to null goes back to that stage's default. */
export type EscalationChannelUpdate = {
  channel_id: string;
  stage1_email?: string;
  stage2_email?: string;
  stage3_email?: string;
  stage4_email?: string;
  stage1_minutes?: number | null;
  stage2_minutes?: number | null;
  stage3_minutes?: number | null;
  stage4_minutes?: number | null;
};

export type EscalationSnapshot = {
  channels: EscalationChannel[];
  stages: EscalationStage[];
  repeat_minutes: number;
  allowed_domains: string[];
};

export type EscalationSaveResult = {
  ok: true;
  saved: string[];
  unknown: string[];
  rejected: { channel_id: string; stage: number; email: string }[];
  timing_rejected?: { channel_id: string; reason: string }[];
  channels: EscalationChannel[];
};

/** Set on the portal but not on the relay yet, or the relay is unreachable. */
export function relayConfigured(): boolean {
  return Boolean(BASE_URL && TOKEN);
}

/**
 * Read the current channel list and stage config, fresh every time - someone
 * invites the bot to a channel and expects to see it on the next load, and a
 * stale ladder is the kind of mistake that costs a client a reply.
 */
export async function fetchEscalationChannels(): Promise<
  { ok: true; data: EscalationSnapshot } | { ok: false; message: string }
> {
  if (!relayConfigured()) {
    return { ok: false, message: "Slack escalation isn’t configured on this deployment yet." };
  }
  try {
    const res = await fetch(`${BASE_URL}/api/channels`, {
      headers: { Authorization: `Bearer ${TOKEN}` },
      cache: "no-store",
    });
    if (res.status === 401) return { ok: false, message: "The relay rejected the portal’s token." };
    if (res.status === 503) return { ok: false, message: "The relay’s API is disabled right now." };
    if (!res.ok) return { ok: false, message: "Can’t reach the relay. Try again in a moment." };
    const data = (await res.json()) as EscalationSnapshot;
    return { ok: true, data };
  } catch {
    return { ok: false, message: "Can’t reach the relay. Try again in a moment." };
  }
}

/**
 * Save a batch of per-channel edits in one call. A stage key left out of a
 * channel's object keeps its current value on the relay; "" clears it back to
 * the default. Always re-render from the `channels` this returns rather than
 * from what was sent - an address outside the allowed domain comes back
 * rejected and blank, not saved.
 */
export async function saveEscalationChannels(
  channels: EscalationChannelUpdate[]
): Promise<{ ok: true; data: EscalationSaveResult } | { ok: false; message: string }> {
  if (!relayConfigured()) {
    return { ok: false, message: "Slack escalation isn’t configured on this deployment yet." };
  }
  try {
    const res = await fetch(`${BASE_URL}/api/channels`, {
      method: "POST",
      headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ channels }),
      cache: "no-store",
    });
    if (res.status === 401) return { ok: false, message: "The relay rejected the portal’s token." };
    if (res.status === 400) return { ok: false, message: "The relay didn’t understand that save." };
    if (res.status === 503) return { ok: false, message: "The relay’s API is disabled right now." };
    if (!res.ok) return { ok: false, message: "Couldn’t reach the relay. Nothing was saved." };
    const data = (await res.json()) as EscalationSaveResult;
    return { ok: true, data };
  } catch {
    return { ok: false, message: "Couldn’t reach the relay. Nothing was saved." };
  }
}

export type SlackDm = { email: string; text: string; button?: { label: string; url: string } };

/**
 * Send Slack direct messages through the relay's bot. Best effort: it never
 * throws, and says how many arrived. Someone whose Slack email doesn't match
 * their portal email is reported in `failed`.
 */
export async function sendSlackDms(messages: SlackDm[]): Promise<{ sent: number; failed: string[] }> {
  if (messages.length === 0) return { sent: 0, failed: [] };
  const everyone = messages.map((m) => m.email);
  if (!relayConfigured()) return { sent: 0, failed: everyone };
  try {
    const res = await fetch(`${BASE_URL}/api/dm`, {
      method: "POST",
      headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messages }),
      cache: "no-store",
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { sent: number; failed: string[] };
    return { sent: data.sent, failed: data.failed };
  } catch (err) {
    console.error("[slack] DMs through the relay failed:", err);
    return { sent: 0, failed: everyone };
  }
}

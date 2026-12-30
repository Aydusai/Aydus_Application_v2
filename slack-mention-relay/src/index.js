'use strict';
const { App } = require('@slack/bolt');
const { config, validate, isInternal } = require('./config');
const store = require('./db');
const slack = require('./slack');
const { sendMail, verifyMailer } = require('./mailer');
const templates = require('./templates');
const { insideNudgeWindow } = require('./window');
const roster = require('./roster');
const web = require('./http');
const { ladderFor } = require('./ladder');

validate();

const app = new App({
  token: config.slack.botToken,
  appToken: config.slack.appToken,
  socketMode: true,
});

const ALLOWED_SUBTYPES = new Set([undefined, null, 'file_share', 'thread_broadcast', 'me_message']);

/* ------------------------------------------------------------------ *
 * Socket health. A Socket Mode connection can die without the process
 * crashing, leaving the dashboard green while mentions silently stop
 * arriving. Watch it, exit on a stall, and recycle periodically.
 * ------------------------------------------------------------------ */
const SOCKET_GRACE_MS = 2 * 60 * 1000;
const HEARTBEAT_MS = 15 * 60 * 1000;
const MAX_UPTIME_MS = 6 * 60 * 60 * 1000;

let socketConnected = false;
let socketChangedAt = Date.now();
let lastEventAt = Date.now();

function attachSocketMonitor() {
  const client = app.receiver && app.receiver.client;
  if (!client || typeof client.on !== 'function') {
    console.warn('[relay] socket monitor unavailable, running without connection watchdog');
    return false;
  }
  const mark = (state) => {
    socketConnected = state === 'connected';
    socketChangedAt = Date.now();
    console.log(`[relay] socket ${state}`);
  };
  for (const s of ['connecting', 'connected', 'reconnecting', 'disconnecting', 'disconnected']) {
    client.on(s, () => mark(s));
  }
  client.on('error', (err) => console.error(`[relay] socket error: ${err && err.message}`));
  client.on('slack_event', () => { lastEventAt = Date.now(); });
  return true;
}

function watchdog() {
  if (socketConnected) return;
  const down = Date.now() - socketChangedAt;
  if (down > SOCKET_GRACE_MS) {
    console.error(`[relay] socket down ${Math.round(down / 1000)}s, exiting so the platform restarts it`);
    process.exit(1);
  }
}

function heartbeat() {
  const pending = (store.stats().find((r) => r.status === 'pending') || {}).n || 0;
  console.log(
    `[relay] heartbeat: socket=${socketConnected ? 'connected' : 'DOWN'}, open=${pending}, ` +
      `last slack event ${Math.round((Date.now() - lastEventAt) / 1000)}s ago`
  );
}

/* ------------------------------------------------------------------ *
 * Burst grouping. "hi" then "we noticed xyz" then "how can we fix it"
 * is one thought typed over a minute, not three things to chase.
 * ------------------------------------------------------------------ */
const bursts = new Map();

function currentBurst(event, now) {
  const key = `${event.channel}:${event.user}`;
  const windowMs = config.burstWindowMinutes * 60 * 1000;
  let b = bursts.get(key);
  if (!b || now - b.lastAt > windowMs) {
    b = { firstTs: event.ts, threadRoot: event.thread_ts || event.ts, permalink: null, texts: [], tagged: [], pendingId: null, lastAt: now };
    bursts.set(key, b);
  }
  b.lastAt = now;
  b.lastTs = event.ts;
  return b;
}

// A teammate speaking in the channel ends everyone else's open burst there, so a
// client line sent after that reply starts a fresh item instead of being folded
// into one whose "replied after" point would move past the teammate's answer.
function endOtherBursts(channel, userId) {
  for (const k of bursts.keys()) {
    if (k.startsWith(`${channel}:`) && k !== `${channel}:${userId}`) bursts.delete(k);
  }
}

function pruneBursts() {
  const windowMs = config.burstWindowMinutes * 60 * 1000 * 2;
  for (const [k, b] of bursts) if (Date.now() - b.lastAt > windowMs) bursts.delete(k);
}

/* ------------------------------------------------------------------ *
 * Messages
 * ------------------------------------------------------------------ */
app.event('message', async ({ event, client }) => {
  try {
    // Every filter below used to return silently - which meant a message that
    // never got chased left no trace of why, and diagnosing one meant guessing
    // between five different gates. One line per skip fixes that for good.
    if (!ALLOWED_SUBTYPES.has(event.subtype)) {
      return console.log(`[relay] skip: subtype "${event.subtype}"`);
    }
    if (event.channel_type === 'im' || event.channel_type === 'mpim') {
      return console.log(`[relay] skip: dm/mpim`);
    }
    if (config.ignoreBotMessages && (event.bot_id || event.subtype === 'bot_message')) {
      return console.log(`[relay] skip: looks like a bot message (bot_id=${event.bot_id || 'none'})`);
    }
    if (!event.user) return console.log(`[relay] skip: no user id on the event`);

    const author = await slack.lookupUser(client, event.user);
    const authorInternal = isInternal(author.email);
    console.log(`[relay] message from ${author.email || event.user} (internal=${authorInternal}) in ${event.channel}`);

    // Recording activity first is what closes any open ladder. Any reply from
    // an internal teammate counts, in the thread or not.
    store.recordActivity(event.user, event.channel, parseFloat(event.ts), authorInternal);
    if (authorInternal) endOtherBursts(event.channel, event.user);

    const channelName = await slack.lookupChannelName(client, event.channel);
    store.seeChannel(event.channel, channelName);
    console.log(`[relay] checkpoint: channel name resolved (#${channelName})`);

    const now = Date.now();
    const burst = currentBurst(event, now);
    const pretty = await slack.prettifyText(client, event.text || '');
    if (pretty.trim()) burst.texts.push(pretty.trim());
    const combined = burst.texts.join('\n');
    console.log(`[relay] checkpoint: text prettified`);

    // Who was explicitly tagged, internal only.
    const mentionedIds = await slack.extractMentionedUserIds(client, event);
    console.log(`[relay] checkpoint: mentions extracted (${mentionedIds.size})`);
    for (const userId of mentionedIds) {
      if (userId === event.user) continue;
      const u = await slack.lookupUser(client, userId);
      if (u.is_bot) { console.log(`[relay] mention ${userId} skipped: is a bot`); continue; }
      if (!isInternal(u.email)) { console.log(`[relay] mention ${userId} skipped: email "${u.email || '(none)'}" isn't internal`); continue; }
      if (!burst.tagged.some((t) => t.email === u.email)) burst.tagged.push({ email: u.email, name: u.name });
    }
    if (mentionedIds.size) {
      console.log(`[relay] ${mentionedIds.size} raw mention(s) found, ${burst.tagged.length} counted as internal`);
    }

    // An internal teammate posting is not something to chase, unless they
    // tagged someone. A client message is, provided it wants an answer.
    const wantsAnswer = burst.tagged.length > 0 || (!authorInternal && (!config.untagged.onlyQuestions || roster.looksLikeRequest(combined)));
    if (!wantsAnswer) {
      return console.log(
        `[relay] skip: not chasing - internal author with no tag, or an outside message that ` +
          `didn't read like a question (onlyQuestions=${config.untagged.onlyQuestions})`
      );
    }
    if (!config.untagged.enabled && burst.tagged.length === 0) {
      return console.log(`[relay] skip: untagged escalation is disabled and nobody was tagged`);
    }

    console.log(`[relay] checkpoint: wants an answer, proceeding to schedule`);
    const firstAfter = ladderFor(event.channel)[0];
    const dueAt = now + firstAfter * 60 * 1000;

    if (burst.pendingId && store.extendBurst(burst.pendingId, combined, burst.lastTs, burst.tagged, dueAt)) {
      console.log(`[relay] folded follow-up into the open item for #${channelName}`);
      return;
    }

    if (!burst.permalink) burst.permalink = await slack.getPermalink(client, event.channel, burst.firstTs);
    console.log(`[relay] checkpoint: permalink resolved`);

    const id = `${event.channel}:${burst.firstTs}`;
    const created = store.addPending({
      id,
      channel_id: event.channel,
      channel_name: channelName,
      message_ts: burst.lastTs,
      thread_root: burst.threadRoot,
      author_id: event.user,
      author_name: author.name,
      text: combined,
      permalink: burst.permalink,
      tagged_json: JSON.stringify(burst.tagged),
      created_at: now,
      due_at: dueAt,
      stop_token: web.newToken(),
    });
    burst.pendingId = id;
    if (created) {
      console.log(`[relay] watching #${channelName}, first reminder in ${firstAfter}m` +
        (burst.tagged.length ? ` (tagged: ${burst.tagged.map((t) => t.name).join(', ')})` : ' (untagged)'));
    } else {
      // INSERT OR IGNORE silently no-ops when the id already exists - usually
      // Slack redelivering the same event because our handler didn't ack fast
      // enough the first time. Worth knowing rather than looking like nothing
      // happened at all.
      console.log(`[relay] checkpoint: addPending() was a no-op - id "${id}" already existed`);
    }
  } catch (err) {
    console.error(`[relay] message handler error: ${err.stack || err.message}`);
  }
});

app.event('reaction_added', async ({ event, client }) => {
  try {
    const channel = event.item?.channel;
    const ts = event.item?.ts;
    if (!channel || !ts || event.item.type !== 'message') return;
    const u = await slack.lookupUser(client, event.user);
    store.recordActivity(event.user, channel, parseFloat(ts) + 0.000001, isInternal(u.email));
  } catch (err) {
    console.error(`[relay] reaction handler error: ${err.message}`);
  }
});

/* ------------------------------------------------------------------ *
 * Buttons in the reminder DMs
 * ------------------------------------------------------------------ */

// A link button still sends an action; acknowledge it so Slack doesn't show
// a warning next to it.
app.action('open_message', async ({ ack }) => { await ack(); });

app.action('stop_reminders', async ({ ack, body, action, client }) => {
  await ack();
  try {
    const token = action.value || '';
    const row = store.findByToken(token);
    const stopped = store.stopByToken(token);
    const who = body.user?.id ? `<@${body.user.id}>` : 'someone';
    const note = !row
      ? 'This reminder is no longer active.'
      : stopped
        ? `:white_check_mark: Reminders stopped by ${who} for this message in #${row.channel_name}.`
        : `Nothing left to stop, this one was already closed (${row.status}).`;
    if (row && stopped) console.log(`[relay] reminders stopped from Slack DM for #${row.channel_name}`);

    // Replace the buttons with the outcome so the DM can't be pressed twice.
    const blocks = (body.message?.blocks || []).filter((b) => b.type !== 'actions');
    blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: note }] });
    if (body.channel?.id && body.message?.ts) {
      await client.chat.update({ channel: body.channel.id, ts: body.message.ts, text: note, blocks });
    }
  } catch (err) {
    console.error(`[relay] stop button error: ${err.message}`);
  }
});

/* ------------------------------------------------------------------ *
 * Who to email at each rung of the ladder
 * ------------------------------------------------------------------ */
function recipientsForStage(row, stage) {
  const cfg = store.getChannelConfig(row.channel_id) || {};
  const tagged = JSON.parse(row.tagged_json || '[]');
  const out = new Map();
  const add = (email, why) => {
    const e = String(email || '').trim().toLowerCase();
    if (!e || !isInternal(e) || out.has(e)) return;
    out.set(e, why);
  };
  // Each stage field can hold more than one address, comma-separated - set by
  // the internal tool. A field with no comma is just a list of one.
  const addAll = (raw, why) => {
    for (const email of String(raw || '').split(',')) add(email, why);
  };

  for (const t of tagged) add(t.email, 'tagged');
  addAll(cfg.stage1_email, 'strategist');
  if (stage >= 2) addAll(cfg.stage2_email || config.defaultStage2, 'stage 2');
  if (stage >= 3) addAll(cfg.stage3_email || config.defaultStage3, 'stage 3');
  if (stage >= 4) addAll(cfg.stage4_email || config.defaultStage4, 'stage 4');
  return [...out.keys()];
}

function nextDueAt(row, nextStage) {
  const ladder = ladderFor(row.channel_id);
  if (nextStage <= ladder.length) {
    return row.created_at + ladder[nextStage - 1] * 60 * 1000;
  }
  return Date.now() + config.repeatMinutes * 60 * 1000;
}

/* ------------------------------------------------------------------ *
 * Sweeper
 * ------------------------------------------------------------------ */
let sweeping = false;

async function sweep() {
  if (sweeping) return;
  sweeping = true;
  try {
    for (const row of store.duePendings(Date.now())) {
      const replier = store.internalReplyAfter(row.channel_id, parseFloat(row.message_ts), row.author_id);
      if (replier) {
        store.setStatus(row.id, 'resolved', 'internal reply in channel');
        console.log(`[relay] resolved: someone replied in #${row.channel_name}`);
        continue;
      }

      const apiReason =
        (await slack.apiCheckResolved(app.client, row, isInternal)) ||
        (await slack.lastMessageIsInternal(app.client, row, isInternal));
      if (apiReason) {
        store.setStatus(row.id, 'resolved', apiReason);
        console.log(`[relay] resolved (${apiReason}): #${row.channel_name}`);
        continue;
      }

      if (!insideNudgeWindow()) {
        store.postponeTo(row.id, Date.now() + 10 * 60 * 1000);
        continue;
      }

      const stage = row.stage + 1;
      const to = recipientsForStage(row, stage);
      const label = stage <= config.escalation.length ? `stage ${stage}` : `repeat`;

      if (!to.length) {
        console.warn(`[relay] ${label} for #${row.channel_name} has nobody to email, no strategist set`);
        store.advanceStage(row.id, stage, [], nextDueAt(row, stage + 1));
        continue;
      }

      const mail = templates.escalationEmail(row, stage, web.stopUrl(row.stop_token), ladderFor(row.channel_id));
      let sent = 0;
      for (const address of to) {
        try {
          await sendMail({ to: address, ...mail });
          sent += 1;
        } catch (err) {
          console.error(`[relay] send failed for ${label} in #${row.channel_name}: ${err.message}`);
        }
      }
      let dms = 0;
      if (config.dmReminders) {
        const dm = templates.escalationDm(row, stage);
        for (const address of to) {
          if (await slack.sendDm(app.client, address, dm)) dms += 1;
        }
      }
      store.advanceStage(row.id, stage, to, nextDueAt(row, stage + 1));
      console.log(`[relay] ${label} sent for #${row.channel_name} to ${sent} recipient(s)` +
        (config.dmReminders ? `, ${dms} Slack DM(s)` : ''));
    }
  } catch (err) {
    console.error(`[relay] sweep error: ${err.stack || err.message}`);
  } finally {
    sweeping = false;
  }
}

/* ------------------------------------------------------------------ *
 * Keep the channel list on the settings page honest
 * ------------------------------------------------------------------ */
async function refreshChannels() {
  try {
    const seen = new Set();
    let cursor;
    do {
      const res = await app.client.users.conversations({
        types: 'public_channel,private_channel',
        exclude_archived: true,
        limit: 200,
        cursor,
      });
      for (const c of res.channels || []) {
        store.seeChannel(c.id, c.name);
        seen.add(c.id);
      }
      cursor = res.response_metadata?.next_cursor || undefined;
    } while (cursor);

    for (const c of store.allChannels()) {
      if (!seen.has(c.channel_id) && c.is_member) store.setChannelMembership(c.channel_id, false);
    }
    console.log(`[relay] channel list refreshed, bot is in ${seen.size}`);
  } catch (err) {
    console.warn(`[relay] channel refresh failed: ${err.message}`);
  }
}

/* ------------------------------------------------------------------ *
 * Portal heartbeat: once a minute, lets the portal send whatever is due
 * (weekly-goal digests, daily status and approval reminders). The portal
 * decides what's due and makes sure nothing goes out twice.
 * ------------------------------------------------------------------ */
const PORTAL_JOBS = ['weekly-goals', 'reminders'];
const portalFailures = {};
async function pingPortal(job) {
  if (!config.portalUrl || !config.apiToken) return;
  try {
    const res = await fetch(`${config.portalUrl}/api/cron/${job}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.apiToken}` },
      signal: AbortSignal.timeout(50 * 1000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json().catch(() => ({}));
    if (body.sent) console.log(`[relay] portal job ${job} sent ${body.sent}`);
    portalFailures[job] = 0;
  } catch (err) {
    // Log the first failure and then every 30th, not one line a minute.
    const n = portalFailures[job] || 0;
    portalFailures[job] = n + 1;
    if (n % 30 === 0) console.warn(`[relay] portal job ${job} ping failed: ${err.message}`);
  }
}

/* ------------------------------------------------------------------ *
 * Boot
 * ------------------------------------------------------------------ */
(async () => {
  if (config.mail.provider !== 'console') {
    try {
      await verifyMailer();
      console.log(`[relay] mail provider "${config.mail.provider}" verified`);
    } catch (err) {
      console.error(`[relay] mail verification failed: ${err.message}`);
    }
  } else {
    console.log('[relay] DRY RUN: emails print to the logs, nothing is sent');
  }

  const monitored = attachSocketMonitor();
  await app.start();
  if (!monitored) attachSocketMonitor();

  const auth = await app.client.auth.test();
  console.log(`[relay] connected to ${auth.team} as ${auth.user}`);
  console.log(
    `[relay] ladder ${config.escalation.join('/')} min then every ${config.repeatMinutes} min, ` +
      `internal domains: ${config.allowedDomains.join(', ')}` +
      (config.nudgeWindow ? `, quiet outside ${config.nudgeWindow} ${config.timezone}` : ', no quiet hours')
  );
  console.log(
    `[relay] untagged messages: ${config.untagged.enabled ? 'watched' : 'ignored entirely'}` +
      (config.untagged.enabled
        ? `, ${config.untagged.onlyQuestions ? 'only when they read like a question' : 'any message, question or not'}`
        : '')
  );

  web.startServer({ sendDm: (email, payload) => slack.sendDm(app.client, email, payload) });
  await refreshChannels();

  setInterval(sweep, config.sweepIntervalSeconds * 1000);
  setInterval(watchdog, 30 * 1000);
  setInterval(heartbeat, HEARTBEAT_MS);
  setInterval(refreshChannels, 10 * 60 * 1000);
  setInterval(pruneBursts, 5 * 60 * 1000);
  setInterval(() => store.prune(), 60 * 60 * 1000);
  for (const job of PORTAL_JOBS) setInterval(() => pingPortal(job), 60 * 1000);
  // Refresh the Slack connection every 6h, in place. This used to exit(0) and
  // rely on the platform to start it again, but Railway only restarts on a
  // non-zero exit, so the bot stopped for good after its first 6 hours.
  // Reconnecting inside the process needs no restart at all. If the reconnect
  // fails or hangs, exit(1) so the platform does restart it.
  setInterval(async () => {
    console.log('[relay] scheduled refresh after 6h, reconnecting the Slack socket in place');
    const guard = setTimeout(() => {
      console.error('[relay] scheduled refresh hung, exiting with an error so the platform restarts it');
      process.exit(1);
    }, 60 * 1000);
    try {
      const client = app.receiver.client;
      await client.disconnect();
      await client.start();
      console.log('[relay] scheduled refresh done, socket reconnected');
    } catch (err) {
      console.error(`[relay] scheduled refresh failed (${err && err.message}), exiting so the platform restarts it`);
      process.exit(1);
    } finally {
      clearTimeout(guard);
    }
  }, MAX_UPTIME_MS);
  sweep();
})();

process.on('unhandledRejection', (err) => console.error('[relay] unhandled rejection:', err));

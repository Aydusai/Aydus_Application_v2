'use strict';
const { App } = require('@slack/bolt');
const { config, validate, isInternal } = require('./config');
const store = require('./db');
const slack = require('./slack');
const { sendMail, verifyMailer } = require('./mailer');
const templates = require('./templates');
const { insideNudgeWindow } = require('./window');
const roster = require('./roster');
const httpServer = require('./http');

validate();

const app = new App({
  token: config.slack.botToken,
  appToken: config.slack.appToken,
  socketMode: true,
});

const ALLOWED_SUBTYPES = new Set([undefined, null, 'file_share', 'thread_broadcast', 'me_message']);

/* ------------------------------------------------------------------ *
 * 0. Socket health.
 *    A Socket Mode connection can die without the process crashing.
 *    Railway still shows the service as healthy while mentions are
 *    silently no longer delivered, which is the worst failure mode
 *    this app has. So we watch the connection and exit on a stall,
 *    letting the platform restart us.
 * ------------------------------------------------------------------ */
const SOCKET_GRACE_MS = 2 * 60 * 1000;
const HEARTBEAT_MS = 15 * 60 * 1000;
// Belt and braces. A websocket can half-die without ever emitting
// 'disconnected', which the watchdog below would never catch. Recycling the
// process on a fixed schedule caps how long a silent death can go unnoticed.
// Pending reminders survive: they live in SQLite on the mounted volume.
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
  for (const state of ['connecting', 'connected', 'reconnecting', 'disconnecting', 'disconnected']) {
    client.on(state, () => mark(state));
  }
  client.on('error', (err) => console.error(`[relay] socket error: ${err && err.message}`));
  client.on('slack_event', () => {
    lastEventAt = Date.now();
  });
  return true;
}

function watchdog() {
  if (socketConnected) return;
  const downFor = Date.now() - socketChangedAt;
  if (downFor > SOCKET_GRACE_MS) {
    console.error(
      `[relay] socket has been down ${Math.round(downFor / 1000)}s, exiting so the platform restarts it`
    );
    process.exit(1);
  }
}

function heartbeat() {
  const pending = (store.stats().find((r) => r.status === 'pending') || {}).n || 0;
  const quiet = Math.round((Date.now() - lastEventAt) / 1000);
  console.log(
    `[relay] heartbeat: socket=${socketConnected ? 'connected' : 'DOWN'}, ` +
      `pending=${pending}, last slack event ${quiet}s ago`
  );
}

/* ------------------------------------------------------------------ *
 * 1. Every message: record the author as active, then queue mentions.
 * ------------------------------------------------------------------ */
app.event('message', async ({ event, client }) => {
  try {
    if (!ALLOWED_SUBTYPES.has(event.subtype)) return;
    if (event.channel_type === 'im' || event.channel_type === 'mpim') return;
    if (config.ignoreBotMessages && (event.bot_id || event.subtype === 'bot_message')) return;
    if (!event.user) return;

    // Recording activity first is what cancels any reminder this person was due.
    // Any message from them in the channel counts, thread or not.
    store.recordActivity(event.user, event.channel, parseFloat(event.ts));

    const recipients = await resolveRecipients(client, event);
    if (!recipients.length) return;

    const channelName = await slack.lookupChannelName(client, event.channel);
    const author = await slack.lookupUser(client, event.user);
    const prettyText = await slack.prettifyText(client, event.text || '');
    let permalink = null;

    for (const user of recipients) {
      if (!permalink) permalink = await slack.getPermalink(client, event.channel, event.ts);

      const token = httpServer.newToken();
      const pending = {
        id: `${event.channel}:${event.ts}:${user.user_id}`,
        channel_id: event.channel,
        channel_name: channelName,
        message_ts: event.ts,
        thread_root: event.thread_ts || event.ts,
        user_id: user.user_id,
        user_email: user.email,
        user_name: user.name,
        author_id: event.user,
        author_name: author.name,
        text: prettyText,
        permalink,
        created_at: Date.now(),
        due_at: Date.now() + config.nudgeDelayMinutes * 60 * 1000,
        stop_token: token,
      };

      const isNew = store.addPending(pending);
      if (!isNew) continue; // duplicate delivery of the same event

      console.log(`[relay] queued: ${user.name} in #${channelName} (${user.via})`);

      if (config.sendImmediateEmail) {
        const mail = templates.firstEmail(pending, httpServer.stopUrl(token));
        try {
          await sendMail({ to: user.email, ...mail });
          console.log(`[relay] first email sent to ${user.name}`);
        } catch (err) {
          console.error(`[relay] first email failed for ${user.name}: ${err.message}`);
        }
      }
    }
  } catch (err) {
    console.error(`[relay] message handler error: ${err.stack || err.message}`);
  }
});

/**
 * Who should be reminded about this message.
 *
 * Explicit @mentions win. If nobody is tagged we look for a teammate's name in
 * the text, and only if that finds nobody do we fall back to the default
 * owners, and then only when the message reads like it wants an answer.
 *
 * Every path ends at the same gate: internal addresses only. Clients and
 * external guests in shared channels are never emailed by this system.
 */
async function resolveRecipients(client, event) {
  const out = [];
  const seen = new Set();

  const add = (user, via) => {
    if (!user || !user.user_id || seen.has(user.user_id)) return;
    if (user.user_id === event.user) return; // never remind someone about their own message
    if (!isInternal(user.email)) {
      console.log(`[relay] skipping ${user.name || user.user_id}, not an internal address`);
      return;
    }
    seen.add(user.user_id);
    out.push({ ...user, via });
  };

  const mentioned = await slack.extractMentionedUserIds(client, event);
  for (const userId of mentioned) {
    const u = await slack.lookupUser(client, userId);
    if (u.is_bot) continue;
    if (!u.email) {
      console.warn(`[relay] no email on file for ${userId}, skipping`);
      continue;
    }
    add({ user_id: userId, email: u.email, name: u.name }, 'mentioned');
  }
  if (out.length || mentioned.size) return out;

  if (!config.untagged.enabled) return out;
  const text = event.text || '';

  if (config.untagged.matchNames) {
    for (const userId of roster.matchNames(text)) {
      const u = await slack.lookupUser(client, userId);
      if (u.is_bot || !u.email) continue;
      add({ user_id: userId, email: u.email, name: u.name }, 'name in text');
    }
    if (out.length) return out;
  }

  if (!config.untagged.ownersOnlyForQuestions || roster.looksLikeRequest(text)) {
    for (const email of roster.defaultOwnerEmails()) {
      const u = await slack.lookupUserByEmail(client, email);
      if (u) add({ user_id: u.user_id, email: u.email, name: u.name }, 'default owner');
    }
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * 2. An emoji reaction counts as acknowledgement.
 * ------------------------------------------------------------------ */
app.event('reaction_added', async ({ event }) => {
  try {
    const channel = event.item?.channel;
    const ts = event.item?.ts;
    if (!channel || !ts || event.item.type !== 'message') return;
    store.recordAck(event.user, channel, ts);
    store.recordActivity(event.user, channel, parseFloat(ts) + 0.000001);
  } catch (err) {
    console.error(`[relay] reaction handler error: ${err.message}`);
  }
});

/* ------------------------------------------------------------------ *
 * 3. Sweeper: anything overdue and still unanswered gets one nudge.
 * ------------------------------------------------------------------ */
let sweeping = false;

async function sweep() {
  if (sweeping) return;
  sweeping = true;
  try {
    const due = store.duePendings(Date.now());
    for (const p of due) {
      const localReason =
        (store.hasActivityAfter(p.user_id, p.channel_id, parseFloat(p.message_ts)) && 'activity in channel') ||
        (store.hasAck(p.user_id, p.channel_id, p.message_ts) && 'emoji reaction') ||
        null;

      if (localReason) {
        store.setStatus(p.id, 'resolved', localReason);
        console.log(`[relay] resolved (${localReason}): ${p.user_name} in #${p.channel_name}`);
        continue;
      }

      const apiReason = await slack.apiCheckResolved(app.client, p);
      if (apiReason) {
        store.setStatus(p.id, 'resolved', apiReason);
        console.log(`[relay] resolved (${apiReason}): ${p.user_name} in #${p.channel_name}`);
        continue;
      }

      if (!insideNudgeWindow()) {
        store.postpone(p.id, Date.now() + 10 * 60 * 1000);
        continue;
      }

      if (!isInternal(p.user_email)) {
        store.setStatus(p.id, 'resolved', 'external address, never emailed');
        continue;
      }

      const round = (p.reminder_count || 0) + 1;
      try {
        await sendMail({ to: p.user_email, ...templates.nudgeEmail(p, httpServer.stopUrl(p.stop_token)) });
        const atLimit = config.maxReminders > 0 && round >= config.maxReminders;
        if (atLimit) {
          store.setStatus(p.id, 'nudged', `stopped after ${round} reminders`);
          console.log(`[relay] reminder ${round} sent to ${p.user_name} for #${p.channel_name}, limit reached`);
        } else {
          store.recordReminder(p.id, Date.now() + config.repeatEveryMinutes * 60 * 1000);
          console.log(
            `[relay] reminder ${round} sent to ${p.user_name} for #${p.channel_name}, next in ${config.repeatEveryMinutes}m`
          );
        }
      } catch (err) {
        store.setStatus(p.id, 'failed', err.message);
        console.error(`[relay] reminder failed for ${p.user_name}: ${err.message}`);
      }
    }
  } catch (err) {
    console.error(`[relay] sweep error: ${err.stack || err.message}`);
  } finally {
    sweeping = false;
  }
}

/* ------------------------------------------------------------------ *
 * 4. Boot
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
    console.log('[relay] DRY RUN: emails will be printed to the logs, not sent');
  }

  const monitored = attachSocketMonitor();
  await app.start();
  if (!monitored) attachSocketMonitor();
  const auth = await app.client.auth.test();
  console.log(`[relay] connected to ${auth.team} as ${auth.user}`);
  console.log(
    `[relay] first reminder ${config.nudgeDelayMinutes}m, repeat every ${config.repeatEveryMinutes}m` +
      (config.maxReminders > 0 ? `, max ${config.maxReminders}` : ', no limit') +
      `, internal domains: ${config.allowedDomains.join(', ')}` +
      (config.nudgeWindow ? `, nudge window ${config.nudgeWindow} ${config.timezone}` : '')
  );

  httpServer.startServer();
  await roster.loadRoster(app.client);
  setInterval(() => roster.loadRoster(app.client, true), 6 * 60 * 60 * 1000);

  setInterval(sweep, config.sweepIntervalSeconds * 1000);
  setInterval(watchdog, 30 * 1000);
  setInterval(heartbeat, HEARTBEAT_MS);
  setTimeout(() => {
    console.log('[relay] scheduled recycle after 6h uptime, restarting to refresh the Slack connection');
    process.exit(0);
  }, MAX_UPTIME_MS);
  setInterval(() => store.prune(), 60 * 60 * 1000);
  sweep();
})();

process.on('unhandledRejection', (err) => console.error('[relay] unhandled rejection:', err));

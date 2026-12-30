'use strict';
const http = require('http');
const crypto = require('crypto');
const { config, isInternal } = require('./config');
const store = require('./db');
const { ladderFor, isValidLadder, MAX_MINUTES } = require('./ladder');

/**
 * Two things live on the public URL:
 *
 *   /            the settings page, where each channel the bot is in gets four
 *                escalation email boxes
 *   /stop        the "Stop reminders" link carried in every email
 *
 * The settings page is password protected because escalation routing decides
 * who hears about client messages, and the page lists internal email addresses.
 * Without ADMIN_PASSWORD set it refuses every request rather than serving
 * anything openly.
 */

const COOKIE = 'relay_session';
const SESSION_HOURS = 12;

function newToken() {
  return crypto.randomBytes(24).toString('base64url');
}

function stopUrl(token) {
  return config.publicUrl ? `${config.publicUrl}/stop?t=${encodeURIComponent(token)}` : null;
}

function sign(value) {
  return crypto.createHmac('sha256', config.adminPassword || 'unset').update(value).digest('base64url');
}

function makeSession() {
  const expires = Date.now() + SESSION_HOURS * 3600 * 1000;
  return `${expires}.${sign(String(expires))}`;
}

function validSession(cookieHeader) {
  if (!config.adminPassword) return false;
  const raw = (cookieHeader || '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`));
  if (!raw) return false;
  const [expires, sig] = decodeURIComponent(raw.slice(COOKIE.length + 1)).split('.');
  if (!expires || !sig) return false;
  if (Number(expires) < Date.now()) return false;
  const expected = sign(expires);
  if (sig.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

function passwordMatches(given) {
  if (!config.adminPassword) return false;
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(config.adminPassword);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

const esc = (s = '') =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * A stage field holds one address, or several comma-separated - set by the
 * internal tool's UI, which lets an escalation reach more than one person.
 * Splits, cleans, and sorts the internal ones from the outside ones so the
 * caller can store the former and report the latter, per address rather than
 * losing the whole field to one bad entry.
 */
function splitAndValidate(raw) {
  const seen = new Set();
  const valid = [];
  const invalid = [];
  for (const piece of String(raw || '').split(',')) {
    const email = piece.trim().toLowerCase();
    if (!email || seen.has(email)) continue;
    seen.add(email);
    (isInternal(email) ? valid : invalid).push(email);
  }
  return { valid, invalid };
}

function shell(title, body) {
  return `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(title)}</title><style>
:root{--bg:#f4f4f5;--card:#fff;--line:#e4e4e7;--ink:#18181b;--dim:#71717a;--accent:#2563eb}
*{box-sizing:border-box}
body{margin:0;padding:32px 16px;background:var(--bg);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:var(--ink)}
.wrap{max-width:1040px;margin:0 auto}
h1{font-size:20px;margin:0 0 4px}
p.sub{margin:0 0 24px;color:var(--dim);font-size:14px;line-height:1.6}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:20px;margin-bottom:16px}
label{display:block;font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--dim);margin-bottom:6px}
input[type=email],input[type=password],input[type=text]{width:100%;padding:9px 11px;border:1px solid #d4d4d8;border-radius:7px;font-size:13px;font-family:inherit;background:#fff}
input:focus{outline:2px solid var(--accent);outline-offset:-1px;border-color:var(--accent)}
button{padding:10px 18px;background:var(--ink);color:#fff;border:0;border-radius:8px;font-size:14px;font-weight:600;cursor:pointer;font-family:inherit}
button:hover{opacity:.9}
.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
.chan{display:flex;align-items:baseline;gap:10px;margin-bottom:14px;flex-wrap:wrap}
.chan strong{font-size:15px}
.tag{font-size:11px;padding:2px 8px;border-radius:99px;background:#f4f4f5;color:var(--dim);border:1px solid var(--line)}
.warn{background:#fef2f2;color:#b91c1c;border-color:#fecaca}
.ok{background:#f0fdf4;color:#15803d;border-color:#bbf7d0}
.bar{position:sticky;bottom:0;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px 20px;display:flex;justify-content:space-between;align-items:center;gap:16px;margin-top:8px}
.note{font-size:12px;color:var(--dim);line-height:1.6}
@media(max-width:760px){.grid{grid-template-columns:1fr 1fr}}
@media(max-width:460px){.grid{grid-template-columns:1fr}}
</style></head><body><div class="wrap">${body}</div></body></html>`;
}

function send(res, code, html, headers = {}) {
  res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(html);
}

function loginPage(message = '') {
  return shell('Sign in', `<div class="card" style="max-width:380px;margin:60px auto">
<h1>Mention Relay</h1><p class="sub">Escalation settings</p>
${message ? `<p class="sub" style="color:#b91c1c">${esc(message)}</p>` : ''}
<form method="POST" action="/login">
<label for="p">Password</label>
<input id="p" type="password" name="password" autocomplete="current-password" autofocus>
<div style="margin-top:14px"><button type="submit">Sign in</button></div>
</form></div>`);
}

function settingsPage(saved) {
  const channels = store.allChannels();
  const [s1, s2, s3, s4] = config.escalation;

  const rows = channels.length
    ? channels.map((c) => {
        const strategist = (c.stage1_email || '').trim();
        const badge = !c.is_member
          ? '<span class="tag">bot removed</span>'
          : strategist
            ? '<span class="tag ok">strategist set</span>'
            : '<span class="tag warn">no strategist</span>';
        const f = (n, val, ph) =>
          `<div><label>Stage ${n}</label><input type="email" multiple name="${esc(c.channel_id)}__s${n}" value="${esc(val || '')}" placeholder="${esc(ph)}"></div>`;
        return `<div class="card">
<div class="chan"><strong>#${esc(c.channel_name || c.channel_id)}</strong>${badge}
<span class="tag">${esc(c.channel_id)}</span></div>
<div class="grid">
${f(1, c.stage1_email, `strategist, after ${s1} min`)}
${f(2, c.stage2_email, `${config.defaultStage2} (default), after ${s2} min`)}
${f(3, c.stage3_email, `${config.defaultStage3} (default), after ${s3} min`)}
${f(4, c.stage4_email, `${config.defaultStage4} (default), after ${s4} min`)}
</div></div>`;
      }).join('')
    : `<div class="card"><p class="sub" style="margin:0">No channels yet. Invite the bot to a channel with <code>/invite @Mention Relay</code> and it will appear here within a minute.</p></div>`;

  return shell('Escalation settings', `
<h1>Escalation settings</h1>
<p class="sub">
Every channel the bot is in appears here automatically. Stage 1 goes to that channel's strategist
plus anyone tagged in the message, after ${s1} minutes with no reply. Each later stage adds one more
person: stage 2 at ${s2} minutes, stage 3 at ${s3}, stage 4 at ${s4}, then everyone again every
${config.repeatMinutes} minutes until someone replies in Slack.<br>
Leave stages 2 to 4 blank to use the defaults shown. Each box takes more than one address, comma-separated.
Only <strong>${esc(config.allowedDomains.join(', '))}</strong> addresses are ever emailed.
</p>
${saved ? '<div class="card" style="border-color:#bbf7d0;background:#f0fdf4"><strong>Saved.</strong> Changes apply to the next message, not to reminders already in flight.</div>' : ''}
<form method="POST" action="/save">
${rows}
<div class="bar">
<span class="note">Any reply in Slack from an ${esc(config.allowedDomains[0])} teammate stops the whole ladder for that message.</span>
<button type="submit">Save changes</button>
</div></form>`);
}

function stopGet(res, token) {
  const row = store.findByToken(token);
  if (!row) return send(res, 404, shell('Not found', `<div class="card"><p class="sub">That link is not valid any more.</p></div>`));
  if (row.status !== 'pending') {
    return send(res, 200, shell('Already closed', `<div class="card"><h1>Nothing left to stop</h1>
<p class="sub">This one had already finished (${esc(row.status)}), so no further emails were going out.</p></div>`));
  }
  send(res, 200, shell('Stop reminders', `<div class="card" style="max-width:460px;margin:60px auto">
<h1>Stop reminders for this message?</h1>
<p class="sub">No more emails about ${esc(row.author_name || 'that message')}'s message in
<strong>#${esc(row.channel_name || 'the channel')}</strong>, and it will not escalate any further.
Other messages are unaffected.</p>
<form method="POST" action="/stop"><input type="hidden" name="t" value="${esc(token)}">
<button type="submit">Yes, stop reminders</button></form></div>`));
}

function stopPost(res, token) {
  const stopped = store.stopByToken(token);
  const row = store.findByToken(token);
  if (!row) return send(res, 404, shell('Not found', `<div class="card"><p class="sub">That link is not valid any more.</p></div>`));
  console.log(`[relay] reminders stopped by recipient for #${row.channel_name}`);
  send(res, 200, shell('Stopped', `<div class="card" style="max-width:460px;margin:60px auto">
<h1>${stopped ? 'Stopped' : 'Already stopped'}</h1>
<p class="sub">No more reminders for that message. You can close this tab.</p></div>`));
}

function readBody(req) {
  return new Promise((resolve) => {
    let d = '';
    req.on('data', (c) => { d += c; if (d.length > 200000) req.destroy(); });
    req.on('end', () => resolve(d));
  });
}

function saveSettings(body) {
  const form = new URLSearchParams(body);
  const byChannel = new Map();
  for (const [key, value] of form) {
    const m = key.match(/^(.+)__s([1-4])$/);
    if (!m) continue;
    const [, channelId, stage] = m;
    if (!byChannel.has(channelId)) byChannel.set(channelId, {});
    // Silently drops anything external. This page must not be a way to route
    // client message content to an outside address.
    byChannel.get(channelId)[`s${stage}`] = splitAndValidate(value).valid.join(', ');
  }
  for (const [channelId, s] of byChannel) {
    store.saveChannelStages(channelId, s.s1, s.s2, s.s3, s.s4);
  }
  return byChannel.size;
}

/* ---------------------------------------------------------------------------
 * JSON API
 *
 * Same data as the settings page, for the internal tool to render its own UI.
 * Auth is a bearer token, not the browser cookie, so the internal tool can call
 * this from its backend. The internal-domain rule is enforced here too: the API
 * is not a back door around it.
 * ------------------------------------------------------------------------- */

function apiAuthorised(req) {
  if (!config.apiToken) return false;
  const header = req.headers.authorization || '';
  const given = header.startsWith('Bearer ') ? header.slice(7) : (req.headers['x-api-token'] || '');
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(config.apiToken);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function corsHeaders(req) {
  const origin = req.headers.origin;
  if (!origin || !config.apiOrigins.includes(origin.toLowerCase())) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Api-Token',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Max-Age': '600',
  };
}

function json(res, code, payload, headers = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}

function apiChannelView(c) {
  const [m1, m2, m3, m4] = ladderFor(c.channel_id);
  return {
    // Effective timings (the channel's own, or the default), plus whether any
    // are the channel's own so the UI can offer "back to defaults".
    stage1_minutes: m1,
    stage2_minutes: m2,
    stage3_minutes: m3,
    stage4_minutes: m4,
    custom_minutes: [1, 2, 3, 4].some((n) => c[`stage${n}_minutes`] != null),
    channel_id: c.channel_id,
    channel_name: c.channel_name,
    is_member: !!c.is_member,
    stage1_email: c.stage1_email || '',
    stage2_email: c.stage2_email || '',
    stage3_email: c.stage3_email || '',
    stage4_email: c.stage4_email || '',
    updated_at: c.updated_at || null,
  };
}

function apiMeta() {
  const [s1, s2, s3, s4] = config.escalation;
  return {
    stages: [
      { stage: 1, after_minutes: s1, label: 'Strategist', default_email: null },
      { stage: 2, after_minutes: s2, label: 'Stage 2', default_email: config.defaultStage2 },
      { stage: 3, after_minutes: s3, label: 'Stage 3', default_email: config.defaultStage3 },
      { stage: 4, after_minutes: s4, label: 'Stage 4', default_email: config.defaultStage4 },
    ],
    repeat_minutes: config.repeatMinutes,
    allowed_domains: config.allowedDomains,
  };
}

/**
 * Body: { channels: [{ channel_id, stage1_email, ..., stage4_email,
 *                      stage1_minutes, ..., stage4_minutes }] }
 * A minutes field set to null or "" goes back to that stage's default. Timings
 * are saved only when the resulting four climb (each later than the one before);
 * otherwise they're left as they were and reported in timing_rejected.
 */
function apiSave(payload) {
  const items = Array.isArray(payload && payload.channels) ? payload.channels : null;
  if (!items) return { error: 'expected { channels: [...] }' };

  const known = new Map(store.allChannels().map((c) => [c.channel_id, c]));
  const saved = [];
  const unknown = [];
  const rejected = [];
  const timingRejected = [];

  for (const item of items) {
    const id = String((item && item.channel_id) || '').trim();
    if (!id) continue;
    if (!known.has(id)) { unknown.push(id); continue; }
    const current = known.get(id);
    const out = {};
    for (const n of [1, 2, 3, 4]) {
      const key = `stage${n}_email`;
      // A field the caller leaves out keeps its current value, so a partial
      // update cannot silently wipe the other three stages.
      if (!(key in (item || {}))) { out[key] = current[key] || ''; continue; }
      const { valid, invalid } = splitAndValidate(item[key]);
      // One bad address in a list of three doesn't cost the other two - only
      // the bad one is dropped and reported.
      for (const email of invalid) rejected.push({ channel_id: id, stage: n, email });
      out[key] = valid.join(', ');
    }
    store.saveChannelStages(id, out.stage1_email, out.stage2_email, out.stage3_email, out.stage4_email);

    const minuteKeys = [1, 2, 3, 4].map((n) => `stage${n}_minutes`);
    if (minuteKeys.some((k) => k in (item || {}))) {
      const stored = minuteKeys.map((k) => {
        if (!(k in item)) return current[k] ?? null;
        const v = item[k];
        if (v === null || v === '') return null;
        const n = Number(v);
        return Number.isInteger(n) ? n : NaN;
      });
      const effective = stored.map((m, i) => m ?? config.escalation[i]);
      if (stored.some((m) => Number.isNaN(m)) || !isValidLadder(effective)) {
        timingRejected.push({
          channel_id: id,
          reason: `Each escalation must be a whole number of minutes between 1 and ${MAX_MINUTES}, and later than the one before it.`,
        });
      } else {
        store.saveChannelTimings(id, stored);
      }
    }
    saved.push(id);
  }
  return { saved, unknown, rejected, timing_rejected: timingRejected };
}

const MAX_DMS = 200;

/**
 * Body: { messages: [{ email, text, button?: { label, url } }] }
 * Sends each one as a direct message from the bot. Internal addresses only,
 * like everything else here; anyone not reached comes back in `failed`.
 */
async function apiDm(payload, sendDm) {
  const items = Array.isArray(payload && payload.messages) ? payload.messages : null;
  if (!items || items.length > MAX_DMS) return { error: `expected { messages: [...] }, at most ${MAX_DMS}` };
  let sent = 0;
  const failed = [];
  for (const item of items) {
    const email = String((item && item.email) || '').trim().toLowerCase();
    const text = String((item && item.text) || '').slice(0, 2900);
    if (!isInternal(email) || !text) { failed.push(email); continue; }
    const blocks = [{ type: 'section', text: { type: 'mrkdwn', text } }];
    const { label, url } = item.button || {};
    if (label && /^https:\/\//.test(String(url || ''))) {
      blocks.push({ type: 'actions', elements: [{ type: 'button', action_id: 'open_message', url, text: { type: 'plain_text', text: String(label).slice(0, 75) } }] });
    }
    if (await sendDm(email, { text, blocks })) sent += 1;
    else failed.push(email);
  }
  return { sent, failed };
}

async function handleApi(req, res, pathname, sendDm) {
  const cors = corsHeaders(req);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors);
    return res.end();
  }
  if (!config.apiToken) return json(res, 503, { error: 'api disabled, set API_TOKEN' }, cors);
  if (!apiAuthorised(req)) return json(res, 401, { error: 'unauthorised' }, cors);

  if (pathname === '/api/channels' && req.method === 'GET') {
    return json(res, 200, { channels: store.allChannels().map(apiChannelView), ...apiMeta() }, cors);
  }
  if (pathname === '/api/channels' && req.method === 'POST') {
    let payload;
    try { payload = JSON.parse((await readBody(req)) || '{}'); }
    catch { return json(res, 400, { error: 'invalid json' }, cors); }
    const result = apiSave(payload);
    if (result.error) return json(res, 400, result, cors);
    console.log(`[relay] api saved escalation settings for ${result.saved.length} channel(s)`);
    return json(res, 200, { ok: true, ...result, channels: store.allChannels().map(apiChannelView) }, cors);
  }
  if (pathname === '/api/dm' && req.method === 'POST') {
    let payload;
    try { payload = JSON.parse((await readBody(req)) || '{}'); }
    catch { return json(res, 400, { error: 'invalid json' }, cors); }
    const result = await apiDm(payload, sendDm);
    if (result.error) return json(res, 400, result, cors);
    console.log(`[relay] api sent ${result.sent} DM(s), ${result.failed.length} not delivered`);
    return json(res, 200, { ok: true, ...result }, cors);
  }
  return json(res, 404, { error: 'unknown endpoint' }, cors);
}

/** `sendDm(email, payload)` sends one Slack direct message and says whether it arrived. */
function startServer({ sendDm }) {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const p = url.pathname;

      if (p === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
      if (p === '/stop' && req.method === 'GET') return stopGet(res, url.searchParams.get('t') || '');
      if (p === '/stop' && req.method === 'POST') {
        return stopPost(res, new URLSearchParams(await readBody(req)).get('t') || '');
      }

      if (p.startsWith('/api/')) return await handleApi(req, res, p, sendDm);

      if (!config.adminPassword) {
        return send(res, 503, shell('Not configured',
          `<div class="card"><h1>Settings page is disabled</h1><p class="sub">Set ADMIN_PASSWORD in Railway to enable it.</p></div>`));
      }

      if (p === '/login' && req.method === 'POST') {
        const given = new URLSearchParams(await readBody(req)).get('password');
        if (!passwordMatches(given)) return send(res, 401, loginPage('Wrong password.'));
        return send(res, 302, '', {
          'Set-Cookie': `${COOKIE}=${encodeURIComponent(makeSession())}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${SESSION_HOURS * 3600}`,
          Location: '/',
        });
      }

      if (!validSession(req.headers.cookie)) return send(res, 200, loginPage());

      if (p === '/save' && req.method === 'POST') {
        const n = saveSettings(await readBody(req));
        console.log(`[relay] escalation settings saved for ${n} channel(s)`);
        return send(res, 302, '', { Location: '/?saved=1' });
      }
      if (p === '/' && req.method === 'GET') return send(res, 200, settingsPage(url.searchParams.has('saved')));

      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('not found');
    } catch (err) {
      console.error(`[relay] http error: ${err.stack || err.message}`);
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('error');
    }
  });

  server.listen(config.httpPort, () => {
    console.log(`[relay] web server on :${config.httpPort}`);
    if (!config.publicUrl) console.warn('[relay] PUBLIC_URL is not set, emails will have no Stop reminders button');
    if (config.publicUrl && config.adminPassword) console.log(`[relay] settings page: ${config.publicUrl}/`);
    if (config.apiToken) console.log(`[relay] json api enabled at /api/channels${config.apiOrigins.length ? ` (cors: ${config.apiOrigins.join(', ')})` : ''}`);
  });
  return server;
}

module.exports = { startServer, newToken, stopUrl, apiDm };

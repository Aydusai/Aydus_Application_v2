'use strict';
const http = require('http');
const crypto = require('crypto');
const { config } = require('./config');
const store = require('./db');

/**
 * Tiny HTTP surface, existing only for the "Stop reminders" button.
 *
 * GET  /stop?t=TOKEN  shows a confirmation page
 * POST /stop          actually stops that one reminder chain
 *
 * The two-step matters. Corporate mail scanners and link previewers follow
 * links in email automatically, so a GET that cancelled the reminder outright
 * would silently switch reminders off before the person ever saw the message.
 * Tokens are 32 random bytes, unguessable, and each one only ever affects the
 * single mention it was issued for.
 */

function newToken() {
  return crypto.randomBytes(24).toString('base64url');
}

function stopUrl(token) {
  if (!config.publicUrl) return null;
  return `${config.publicUrl}/stop?t=${encodeURIComponent(token)}`;
}

function page(title, body, accent = '#18181b') {
  return `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>${title}</title></head>
<body style="margin:0;padding:48px 24px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
<div style="max-width:440px;margin:0 auto;background:#fff;border:1px solid #e4e4e7;border-radius:12px;padding:28px;">
<div style="font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:${accent};">Mention Relay</div>
${body}
</div></body></html>`;
}

function escapeHtml(s = '') {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function send(res, code, html) {
  res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(html);
}

function handleGet(res, token) {
  const row = store.findByToken(token);
  if (!row) {
    return send(res, 404, page('Link not found', '<p style="color:#3f3f46;">That link is not valid any more.</p>', '#dc2626'));
  }
  if (row.status !== 'pending') {
    return send(res, 200, page('Already closed',
      `<div style="margin-top:8px;font-size:18px;font-weight:600;color:#18181b;">Nothing left to stop</div>
       <p style="color:#52525b;font-size:14px;line-height:1.6;">This reminder had already finished (${escapeHtml(row.status)}), so no further emails were going to be sent.</p>`));
  }
  send(res, 200, page('Stop reminders',
    `<div style="margin-top:8px;font-size:18px;font-weight:600;color:#18181b;">Stop reminders for this message?</div>
     <p style="color:#52525b;font-size:14px;line-height:1.6;">
       You will get no more reminder emails about ${escapeHtml(row.author_name || 'that message')}'s
       message in <strong>#${escapeHtml(row.channel_name || 'the channel')}</strong>.
       Future mentions still remind you as normal.
     </p>
     <form method="POST" action="/stop" style="margin-top:20px;">
       <input type="hidden" name="t" value="${escapeHtml(token)}">
       <button type="submit" style="padding:11px 20px;background:#18181b;color:#fff;border:0;border-radius:8px;font-size:14px;font-weight:600;cursor:pointer;">Yes, stop reminders</button>
     </form>`));
}

function handlePost(res, token) {
  const stopped = store.stopByToken(token);
  const row = store.findByToken(token);
  if (!row) {
    return send(res, 404, page('Link not found', '<p style="color:#3f3f46;">That link is not valid any more.</p>', '#dc2626'));
  }
  console.log(`[relay] reminders stopped by recipient: ${row.user_name} in #${row.channel_name}`);
  send(res, 200, page('Reminders stopped',
    `<div style="margin-top:8px;font-size:18px;font-weight:600;color:#18181b;">${stopped ? 'Stopped' : 'Already stopped'}</div>
     <p style="color:#52525b;font-size:14px;line-height:1.6;">
       No more reminders for that message. You can close this tab.
     </p>`, '#16a34a'));
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 4096) req.destroy();
    });
    req.on('end', () => resolve(data));
  });
}

function startServer() {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/healthz') {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        return res.end('ok');
      }
      if (url.pathname === '/stop' && req.method === 'GET') {
        return handleGet(res, url.searchParams.get('t') || '');
      }
      if (url.pathname === '/stop' && req.method === 'POST') {
        const body = await readBody(req);
        const token = new URLSearchParams(body).get('t') || '';
        return handlePost(res, token);
      }
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('not found');
    } catch (err) {
      console.error(`[relay] http error: ${err.message}`);
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('error');
    }
  });

  server.listen(config.httpPort, () => {
    console.log(`[relay] stop-link server listening on :${config.httpPort}`);
    if (!config.publicUrl) {
      console.warn('[relay] PUBLIC_URL is not set, emails will go out without a Stop reminders button');
    }
  });
  return server;
}

module.exports = { startServer, newToken, stopUrl };

'use strict';
const { config } = require('./config');

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function truncate(str = '', max = 900) {
  const s = String(str);
  return s.length > max ? `${s.slice(0, max)}...` : s;
}

function shell({ heading, headingColor, intro, channelName, authorName, body, permalink, footer }) {
  return `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;border:1px solid #e4e4e7;">
      <tr>
        <td style="padding:24px 24px 8px 24px;">
          <div style="font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:${headingColor};">${escapeHtml(heading)}</div>
          <div style="margin-top:8px;font-size:18px;font-weight:600;color:#18181b;line-height:1.4;">${escapeHtml(intro)}</div>
        </td>
      </tr>
      <tr>
        <td style="padding:8px 24px 0 24px;">
          <div style="font-size:13px;color:#71717a;">
            <strong style="color:#3f3f46;">#${escapeHtml(channelName)}</strong> &nbsp;&middot;&nbsp; from ${escapeHtml(authorName)}
          </div>
          <div style="margin-top:12px;padding:14px 16px;background:#fafafa;border:1px solid #ededf0;border-left:3px solid ${headingColor};border-radius:6px;font-size:14px;line-height:1.6;color:#27272a;white-space:pre-wrap;">${escapeHtml(body)}</div>
        </td>
      </tr>
      <tr>
        <td style="padding:20px 24px 24px 24px;">
          <a href="${escapeHtml(permalink)}" style="display:inline-block;padding:11px 20px;background:#18181b;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">Open in Slack and reply</a>
          <div style="margin-top:16px;font-size:12px;color:#a1a1aa;line-height:1.5;">${escapeHtml(footer)}</div>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function firstEmail(p) {
  const channelName = p.channel_name || 'channel';
  const authorName = p.author_name || 'a teammate';
  const body = truncate(p.text || '(no message text)');
  const subject = `You were mentioned in #${channelName} by ${authorName}`;

  const text = [
    `${authorName} mentioned you in #${channelName} on Slack.`,
    '',
    body,
    '',
    `Reply here: ${p.permalink}`,
    '',
    `If you have not responded in ${config.nudgeDelayMinutes} minutes, you will get one reminder.`,
  ].join('\n');

  return {
    subject,
    text,
    html: shell({
      heading: 'Slack mention',
      headingColor: '#2563eb',
      intro: `${authorName} mentioned you`,
      channelName,
      authorName,
      body,
      permalink: p.permalink,
      footer: `A thread reply, a message in the channel, or an emoji reaction all count as a response. If none arrives within ${config.nudgeDelayMinutes} minutes, you will get one reminder.`,
    }),
  };
}

function nudgeEmail(p) {
  const channelName = p.channel_name || 'channel';
  const authorName = p.author_name || 'a teammate';
  const body = truncate(p.text || '(no message text)');
  const subject = `Still waiting on you in #${channelName}`;

  const text = [
    `Reminder: ${authorName} mentioned you in #${channelName} about ${config.nudgeDelayMinutes} minutes ago and there is still no response from you.`,
    '',
    body,
    '',
    `Reply here: ${p.permalink}`,
    '',
    'This is the last reminder for this message.',
  ].join('\n');

  return {
    subject,
    text,
    html: shell({
      heading: 'Still unanswered',
      headingColor: '#dc2626',
      intro: `${config.nudgeDelayMinutes} minutes on, this is still waiting for you`,
      channelName,
      authorName,
      body,
      permalink: p.permalink,
      footer: 'This is the last reminder for this message.',
    }),
  };
}

module.exports = { firstEmail, nudgeEmail };

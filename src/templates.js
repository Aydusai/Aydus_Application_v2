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

function stopButton(stopUrl) {
  if (!stopUrl) return '';
  return `<div style="margin-top:12px;"><a href="${escapeHtml(stopUrl)}" style="display:inline-block;padding:11px 18px;background:#ffffff;color:#52525b;text-decoration:none;border:1px solid #d4d4d8;border-radius:8px;font-size:14px;font-weight:600;">Stop reminders</a></div>`;
}

function shell({ heading, headingColor, intro, channelName, authorName, body, permalink, footer, stopUrl }) {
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
          ${stopButton(stopUrl)}
          <div style="margin-top:16px;font-size:12px;color:#a1a1aa;line-height:1.5;">${escapeHtml(footer)}</div>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function firstEmail(p, stopUrl) {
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
    `If you have not responded in ${config.nudgeDelayMinutes} minutes, you will be reminded.`,
    stopUrl ? `Stop reminders for this message: ${stopUrl}` : '',
  ].filter(Boolean).join('\n');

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
      stopUrl,
      footer: `A reply in the thread, any message from you in the channel, or an emoji reaction all count as a response. If none arrives within ${config.nudgeDelayMinutes} minutes you will be reminded, then every ${config.repeatEveryMinutes} minutes until you respond.`,
    }),
  };
}

function nudgeEmail(p, stopUrl) {
  const channelName = p.channel_name || 'channel';
  const authorName = p.author_name || 'a teammate';
  const body = truncate(p.text || '(no message text)');
  const round = (p.reminder_count || 0) + 1;
  const subject =
    round === 1
      ? `Still waiting on you in #${channelName}`
      : `Reminder ${round}: still waiting on you in #${channelName}`;

  const text = [
    `${authorName} mentioned you in #${channelName} and there is still no response from you.`,
    '',
    body,
    '',
    `Reply here: ${p.permalink}`,
    '',
    `Reminders continue every ${config.repeatEveryMinutes} minutes until you respond.`,
    stopUrl ? `Stop reminders for this message: ${stopUrl}` : '',
  ].filter(Boolean).join('\n');

  return {
    subject,
    text,
    html: shell({
      heading: 'Still unanswered',
      headingColor: '#dc2626',
      intro:
        round === 1
          ? `${config.nudgeDelayMinutes} minutes on, this is still waiting for you`
          : `Still waiting, reminder ${round}`,
      channelName,
      authorName,
      body,
      permalink: p.permalink,
      stopUrl,
      footer: `Reminders repeat every ${config.repeatEveryMinutes} minutes until you reply in Slack. Replying anywhere in the channel counts, it does not have to be in the thread.`,
    }),
  };
}

module.exports = { firstEmail, nudgeEmail };

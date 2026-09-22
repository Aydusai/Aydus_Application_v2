'use strict';
const { config } = require('./config');

function escapeHtml(str = '') {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function truncate(str = '', max = 900) {
  const s = String(str);
  return s.length > max ? `${s.slice(0, max)}...` : s;
}

function ageLabel(row) {
  const mins = Math.round((Date.now() - row.created_at) / 60000);
  if (mins < 60) return `${mins} minutes`;
  const hours = Math.round(mins / 60);
  return hours === 1 ? '1 hour' : `${hours} hours`;
}

const TONE = [
  { heading: 'Needs a reply', color: '#2563eb', lead: 'has not been answered yet' },
  { heading: 'Still waiting', color: '#d97706', lead: 'is still unanswered' },
  { heading: 'Escalated', color: '#dc2626', lead: 'has been sitting unanswered' },
  { heading: 'Escalated to leadership', color: '#b91c1c', lead: 'has been sitting unanswered' },
];

/**
 * One email per rung of the ladder. Everyone notified so far is on each one,
 * so later recipients can see how long it has been open and who else knows.
 */
function escalationEmail(row, stage, stopUrl) {
  const tone = TONE[Math.min(stage, TONE.length) - 1];
  const channel = row.channel_name || 'channel';
  const author = row.author_name || 'someone';
  const body = truncate(row.text || '(no message text)');
  const age = ageLabel(row);
  const repeating = stage > config.escalation.length;

  const subject = repeating
    ? `Still open after ${age}: #${channel}`
    : stage === 1
      ? `Needs a reply in #${channel}`
      : `Escalation ${stage}: still no reply in #${channel}`;

  const footer = repeating
    ? `Nobody has replied in Slack yet. This repeats every ${config.repeatMinutes} minutes until someone does.`
    : stage < config.escalation.length
      ? `If nobody replies in Slack, this escalates again in ${config.escalation[stage] - config.escalation[stage - 1]} minutes.`
      : `This is the last new escalation. Reminders now repeat every ${config.repeatMinutes} minutes until someone replies.`;

  const text = [
    `${author} posted in #${channel} and it ${tone.lead} after ${age}.`,
    '',
    body,
    '',
    `Reply here: ${row.permalink}`,
    '',
    footer,
    'Any reply in the channel from the team closes this, it does not have to be in the thread.',
    stopUrl ? `Stop reminders for this message: ${stopUrl}` : '',
  ].filter(Boolean).join('\n');

  const stopBtn = stopUrl
    ? `<div style="margin-top:12px;"><a href="${escapeHtml(stopUrl)}" style="display:inline-block;padding:11px 18px;background:#ffffff;color:#52525b;text-decoration:none;border:1px solid #d4d4d8;border-radius:8px;font-size:14px;font-weight:600;">Stop reminders</a></div>`
    : '';

  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;border:1px solid #e4e4e7;">
<tr><td style="padding:24px 24px 8px 24px;">
<div style="font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:${tone.color};">${escapeHtml(tone.heading)}</div>
<div style="margin-top:8px;font-size:18px;font-weight:600;color:#18181b;line-height:1.4;">Unanswered for ${escapeHtml(age)} in #${escapeHtml(channel)}</div>
</td></tr>
<tr><td style="padding:8px 24px 0 24px;">
<div style="font-size:13px;color:#71717a;">from <strong style="color:#3f3f46;">${escapeHtml(author)}</strong></div>
<div style="margin-top:12px;padding:14px 16px;background:#fafafa;border:1px solid #ededf0;border-left:3px solid ${tone.color};border-radius:6px;font-size:14px;line-height:1.6;color:#27272a;white-space:pre-wrap;">${escapeHtml(body)}</div>
</td></tr>
<tr><td style="padding:20px 24px 24px 24px;">
<a href="${escapeHtml(row.permalink)}" style="display:inline-block;padding:11px 20px;background:#18181b;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">Open in Slack and reply</a>
${stopBtn}
<div style="margin-top:16px;font-size:12px;color:#a1a1aa;line-height:1.5;">${escapeHtml(footer)} Any reply in the channel from the team closes this, it does not have to be in the thread.</div>
</td></tr></table></body></html>`;

  return { subject, text, html };
}

/**
 * The Slack DM twin of the escalation email. Plain Block Kit: who posted,
 * where, how long ago, the message itself, and two buttons. The Stop button
 * carries the same stop token as the email link, so either one ends the ladder.
 */
function escalationDm(row, stage) {
  const tone = TONE[Math.min(stage, TONE.length) - 1];
  const channel = row.channel_name || 'channel';
  const author = row.author_name || 'someone';
  const age = ageLabel(row);
  const repeating = stage > config.escalation.length;
  const title = repeating
    ? `Still open after ${age} in #${channel}`
    : stage === 1
      ? `Needs a reply in #${channel}`
      : `Escalation ${stage}: still no reply in #${channel}`;
  const quote = truncate(row.text || '(no message text)', 600)
    .split('\n').map((l) => `>${l}`).join('\n');

  const blocks = [
    { type: 'section', text: { type: 'mrkdwn', text: `*${title}*\n${author} posted in #${channel} and it ${tone.lead} after ${age}.` } },
    { type: 'section', text: { type: 'mrkdwn', text: quote } },
    {
      type: 'actions',
      elements: [
        ...(row.permalink ? [{ type: 'button', text: { type: 'plain_text', text: 'Open in Slack' }, url: row.permalink, action_id: 'open_message' }] : []),
        {
          type: 'button',
          style: 'danger',
          text: { type: 'plain_text', text: 'Stop reminders' },
          action_id: 'stop_reminders',
          value: row.stop_token || '',
          confirm: {
            title: { type: 'plain_text', text: 'Stop reminders?' },
            text: { type: 'mrkdwn', text: `No more emails or DMs about this message in #${channel}, for anyone. Other messages aren't affected.` },
            confirm: { type: 'plain_text', text: 'Stop' },
            deny: { type: 'plain_text', text: 'Cancel' },
          },
        },
      ],
    },
    { type: 'context', elements: [{ type: 'mrkdwn', text: 'Any reply in the channel from the team closes this, it does not have to be in the thread.' }] },
  ];
  return { text: `${title}: ${author} is waiting on a reply`, blocks };
}

module.exports = { escalationEmail, escalationDm };

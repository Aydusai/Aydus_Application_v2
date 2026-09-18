'use strict';
require('dotenv').config();

function bool(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase());
}

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function list(value, fallback = []) {
  if (!value) return fallback;
  return String(value)
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

const config = {
  slack: {
    botToken: process.env.SLACK_BOT_TOKEN,
    appToken: process.env.SLACK_APP_TOKEN,
  },

  // Reminder cadence. First reminder after NUDGE_DELAY_MINUTES, then every
  // REPEAT_EVERY_MINUTES until they respond or press Stop reminders.
  nudgeDelayMinutes: num(process.env.NUDGE_DELAY_MINUTES, 15),
  repeatEveryMinutes: num(process.env.REPEAT_EVERY_MINUTES, 60),
  // 0 means keep reminding indefinitely.
  maxReminders: num(process.env.MAX_REMINDERS, 0),

  sweepIntervalSeconds: num(process.env.SWEEP_INTERVAL_SECONDS, 30),
  nudgeWindow: (process.env.NUDGE_WINDOW || '').trim(),
  timezone: process.env.TZ_DISPLAY || 'Asia/Kolkata',

  sendImmediateEmail: bool(process.env.SEND_IMMEDIATE_EMAIL, true),
  expandUserGroups: bool(process.env.EXPAND_USER_GROUPS, false),
  notifyOnChannelWide: bool(process.env.NOTIFY_ON_CHANNEL_WIDE, false),
  ignoreBotMessages: bool(process.env.IGNORE_BOT_MESSAGES, true),

  // Internal-only guard. Nobody outside these domains is ever emailed.
  allowedDomains: list(process.env.ALLOWED_EMAIL_DOMAINS, ['aydus.co']),

  // Consecutive messages from the same person in the same channel within this
  // window are treated as one message, not several. Someone typing "hi" then
  // "we noticed xyz" then "how can we fix it" is one thought, one reminder.
  burstWindowMinutes: num(process.env.BURST_WINDOW_MINUTES, 5),

  // Messages with no @mention.
  untagged: {
    enabled: bool(process.env.UNTAGGED_ENABLED, true),
    // Fallback recipients when no name is recognised in the text.
    defaultOwners: list(process.env.DEFAULT_OWNERS, ['soumya@aydus.co', 'ak@aydus.co']),
    // Only fall back to the owners when the message actually looks like it
    // wants an answer. Without this, every "ok" and "thanks" mails them.
    ownersOnlyForQuestions: bool(process.env.OWNERS_ONLY_FOR_QUESTIONS, true),
  },

  // Public base URL for the Stop reminders link, e.g. https://x.up.railway.app
  publicUrl: (process.env.PUBLIC_URL || '').replace(/\/+$/, ''),
  httpPort: num(process.env.PORT, 8080),
  stopSecret: process.env.STOP_SECRET || '',

  mail: {
    provider: (process.env.MAIL_PROVIDER || 'resend').toLowerCase(),
    from: process.env.MAIL_FROM || 'Slack Relay <no-reply@example.com>',
    smtp: {
      host: process.env.SMTP_HOST,
      port: num(process.env.SMTP_PORT, 465),
      secure: bool(process.env.SMTP_SECURE, true),
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
    resendApiKey: process.env.RESEND_API_KEY,
  },

  dbPath: process.env.DB_PATH || './data/relay.db',
};

/** True only for addresses inside the allowed internal domains. */
function isInternal(email) {
  if (!email) return false;
  const domain = String(email).toLowerCase().split('@')[1];
  if (!domain) return false;
  return config.allowedDomains.includes(domain);
}

function validate() {
  const missing = [];
  if (!config.slack.botToken) missing.push('SLACK_BOT_TOKEN');
  if (!config.slack.appToken) missing.push('SLACK_APP_TOKEN');

  if (config.mail.provider === 'smtp') {
    if (!config.mail.smtp.host) missing.push('SMTP_HOST');
    if (!config.mail.smtp.user) missing.push('SMTP_USER');
    if (!config.mail.smtp.pass) missing.push('SMTP_PASS');
  }
  if (config.mail.provider === 'resend' && !config.mail.resendApiKey) {
    missing.push('RESEND_API_KEY');
  }

  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  if (!config.allowedDomains.length) {
    throw new Error('ALLOWED_EMAIL_DOMAINS cannot be empty, that would allow emailing anyone');
  }
}

module.exports = { config, validate, isInternal };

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

const config = {
  slack: {
    botToken: process.env.SLACK_BOT_TOKEN,
    appToken: process.env.SLACK_APP_TOKEN,
  },
  nudgeDelayMinutes: num(process.env.NUDGE_DELAY_MINUTES, 15),
  sweepIntervalSeconds: num(process.env.SWEEP_INTERVAL_SECONDS, 30),
  nudgeWindow: (process.env.NUDGE_WINDOW || '').trim(),
  timezone: process.env.TZ_DISPLAY || 'Asia/Kolkata',

  sendImmediateEmail: bool(process.env.SEND_IMMEDIATE_EMAIL, true),
  expandUserGroups: bool(process.env.EXPAND_USER_GROUPS, false),
  notifyOnChannelWide: bool(process.env.NOTIFY_ON_CHANNEL_WIDE, false),
  ignoreBotMessages: bool(process.env.IGNORE_BOT_MESSAGES, true),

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
}

module.exports = { config, validate };

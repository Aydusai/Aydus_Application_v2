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
  return String(value).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
}

function stages(value, fallback) {
  const parsed = String(value || '').split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n) && n > 0);
  return parsed.length === 4 ? parsed : fallback;
}

const config = {
  slack: {
    botToken: process.env.SLACK_BOT_TOKEN,
    appToken: process.env.SLACK_APP_TOKEN,
  },

  // Escalation ladder, in minutes from the original message.
  //   stage 1 -> the channel's strategist, plus anyone tagged in the message
  //   stage 2 -> everyone above, plus the stage 2 contact
  //   stage 3 -> everyone above, plus the stage 3 contact
  //   stage 4 -> everyone above, plus the stage 4 contact
  // After stage 4 it repeats to all of them every repeatMinutes.
  escalation: stages(process.env.ESCALATION_STAGES, [15, 60, 180, 360]),
  repeatMinutes: num(process.env.ESCALATION_REPEAT_MINUTES, 180),

  // Per-channel defaults, overridable for each channel in the web UI.
  defaultStage2: (process.env.DEFAULT_STAGE2 || 'soumya@aydus.co').trim(),
  defaultStage3: (process.env.DEFAULT_STAGE3 || 'ak@aydus.co').trim(),
  defaultStage4: (process.env.DEFAULT_STAGE4 || 'eashan@aydus.co').trim(),

  // Also DM each recipient in Slack, alongside the email. Needs the chat:write
  // scope; if it's missing the DM fails quietly and email carries on.
  dmReminders: bool(process.env.DM_REMINDERS, true),

  sweepIntervalSeconds: num(process.env.SWEEP_INTERVAL_SECONDS, 30),
  // Blank means reminders run around the clock. Set e.g. 09:00-23:00 to pause overnight.
  nudgeWindow: (process.env.NUDGE_WINDOW || '').trim(),
  timezone: process.env.TZ_DISPLAY || 'Asia/Kolkata',

  // Messages from the same person in the same channel inside this window count as one.
  burstWindowMinutes: num(process.env.BURST_WINDOW_MINUTES, 5),

  expandUserGroups: bool(process.env.EXPAND_USER_GROUPS, false),
  notifyOnChannelWide: bool(process.env.NOTIFY_ON_CHANNEL_WIDE, false),
  ignoreBotMessages: bool(process.env.IGNORE_BOT_MESSAGES, true),

  // Nobody outside these domains is ever emailed.
  allowedDomains: list(process.env.ALLOWED_EMAIL_DOMAINS, ['aydus.co']),

  untagged: {
    enabled: bool(process.env.UNTAGGED_ENABLED, true),
    // Only chase untagged messages that actually read like a request.
    onlyQuestions: bool(process.env.OWNERS_ONLY_FOR_QUESTIONS, true),
  },

  publicUrl: (process.env.PUBLIC_URL || '').replace(/\/+$/, ''),
  httpPort: num(process.env.PORT, 8080),
  // Password for the settings page. Without it the page refuses to serve at all.
  adminPassword: process.env.ADMIN_PASSWORD || '',

  // Machine access to the same settings, for the internal tool's own frontend.
  // Blank means /api/* is switched off entirely.
  apiToken: process.env.API_TOKEN || '',

  // The portal, which this always-on process nudges once a minute to send its
  // due weekly-goal emails (the portal is serverless and can't time itself).
  // Uses the same shared token as the API above. Blank turns the nudge off.
  portalUrl: (process.env.PORTAL_URL ?? 'https://team.aydus.co').replace(/\/+$/, ''),
  // Browser origins allowed to call /api/* directly. Leave blank if the internal
  // tool proxies through its own backend, which is the safer shape.
  apiOrigins: list(process.env.API_ALLOWED_ORIGINS, []),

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
  if (config.mail.provider === 'resend' && !config.mail.resendApiKey) missing.push('RESEND_API_KEY');
  if (missing.length) throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  if (!config.allowedDomains.length) {
    throw new Error('ALLOWED_EMAIL_DOMAINS cannot be empty, that would allow emailing anyone');
  }
  if (!config.adminPassword) {
    console.warn('[relay] ADMIN_PASSWORD is not set, the settings page will refuse every request');
  }
}

module.exports = { config, validate, isInternal };

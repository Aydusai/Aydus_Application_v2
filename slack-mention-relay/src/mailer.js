'use strict';
const nodemailer = require('nodemailer');
const { config } = require('./config');

let transporter = null;

function getTransporter() {
  if (transporter) return transporter;
  const { host, port, secure, user, pass } = config.mail.smtp;
  transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
    pool: true,
    maxConnections: 3,
  });
  return transporter;
}

async function sendViaResend({ to, subject, html, text }) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.mail.resendApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from: config.mail.from, to: [to], subject, html, text }),
  });
  if (!res.ok) {
    throw new Error(`Resend responded ${res.status}: ${await res.text()}`);
  }
  return res.json();
}

/** Masks an address for logs: sathya@aydus.co -> s****a@aydus.co */
function maskEmail(address = '') {
  const [local, domain] = String(address).split('@');
  if (!domain) return '(hidden)';
  const shown = local.length <= 2 ? local[0] || '' : `${local[0]}${'*'.repeat(local.length - 2)}${local.slice(-1)}`;
  return `${shown}@${domain}`;
}

async function sendMail({ to, subject, html, text }) {
  if (config.mail.provider === 'console') {
    console.log(`[mail:console] to=${maskEmail(to)} subject=${subject}\n${text}\n`);
    return { dryRun: true };
  }
  if (config.mail.provider === 'resend') {
    return sendViaResend({ to, subject, html, text });
  }
  return getTransporter().sendMail({ from: config.mail.from, to, subject, html, text });
}

async function verifyMailer() {
  if (config.mail.provider === 'console') return true;

  if (config.mail.provider === 'resend') {
    const res = await fetch('https://api.resend.com/domains', {
      headers: { Authorization: `Bearer ${config.mail.resendApiKey}` },
    });
    if (res.status === 401 || res.status === 403) {
      throw new Error('Resend rejected the API key. Check RESEND_API_KEY.');
    }
    if (!res.ok) throw new Error(`Resend check returned ${res.status}`);

    const body = await res.json().catch(() => ({}));
    const domains = body.data || [];
    const verified = domains.filter((d) => d.status === 'verified').map((d) => d.name);
    const fromDomain = (config.mail.from.match(/@([^>\s]+)/) || [])[1];

    if (fromDomain && domains.length && !verified.includes(fromDomain)) {
      console.warn(
        `[mail] MAIL_FROM uses @${fromDomain}, which is not verified in Resend. ` +
          `Verified domains: ${verified.join(', ') || 'none yet'}. Sending will fail until it is.`
      );
    }
    return true;
  }

  await getTransporter().verify();
  return true;
}

module.exports = { sendMail, verifyMailer };

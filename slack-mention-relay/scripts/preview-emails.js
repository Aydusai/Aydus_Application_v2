'use strict';
/* Renders both emails to preview-emails.html so you can eyeball them before going live. */
process.env.SLACK_BOT_TOKEN ||= 'xoxb-preview';
process.env.SLACK_APP_TOKEN ||= 'xapp-preview';
process.env.MAIL_PROVIDER ||= 'console';

const fs = require('fs');
const path = require('path');
const templates = require('../src/templates');

const sample = {
  channel_name: 'sideshift-virallabs',
  author_name: 'Priya (SideShift)',
  user_name: 'Aparna',
  text: 'Hey @Aparna, the 40 creator videos were meant to be live today. Can you confirm where we are before the 6pm check-in? Also need the tracker link.',
  permalink: 'https://aydus.slack.com/archives/C09REKX0ERK/p1726480000000100',
};

const first = templates.escalationEmail({channel_name:sample.channel_name,author_name:sample.author_name,text:sample.text,permalink:sample.permalink,created_at:Date.now()-16*60000},1,'https://x/stop?t=a');
const nudge = templates.escalationEmail({channel_name:sample.channel_name,author_name:sample.author_name,text:sample.text,permalink:sample.permalink,created_at:Date.now()-6*3600000},4,'https://x/stop?t=a');

const out = `<!doctype html><html><head><meta charset="utf-8"><title>Mention Relay email preview</title>
<style>body{margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;background:#e4e4e7}
h2{margin:0;padding:20px 24px 4px;font-size:15px;color:#3f3f46}
p.sub{margin:0;padding:0 24px 12px;font-size:13px;color:#71717a}</style></head><body>
<h2>Email 1, sent immediately on mention</h2><p class="sub">Subject: ${first.subject}</p>${first.html}
<h2>Email 2, sent 15 minutes later if there is still no response</h2><p class="sub">Subject: ${nudge.subject}</p>${nudge.html}
</body></html>`;

const target = path.join(__dirname, '..', 'preview-emails.html');
fs.writeFileSync(target, out);
console.log(`Wrote ${target}`);

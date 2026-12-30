# Slack Mention Relay

Watches every Slack channel the bot is invited to and escalates anything the team
has not answered.

## The ladder

A message that needs a reply starts a clock. Each rung adds one more person, and
everyone already on it is copied again:

| When | Who gets emailed |
| --- | --- |
| 15 min | The channel's strategist, plus anyone tagged in the message |
| 1 hour | Everyone above, plus the stage 2 contact |
| 3 hours | Everyone above, plus the stage 3 contact |
| 6 hours | Everyone above, plus the stage 4 contact |
| Every 3 hours after | All four, until someone replies |

**Any reply in Slack from an internal teammate closes the whole thing.** A thread
reply, any message in the channel, or an emoji reaction all count. One person
answering means nobody further up the ladder is ever emailed. Before every
reminder the relay also checks who spoke last: if the latest message in the
channel, or in the message's thread, is from an internal teammate, nothing is sent.

Every email carries a **Stop reminders** button that ends that one message's ladder.

## Settings page

Live at `PUBLIC_URL`, password protected with `ADMIN_PASSWORD`. Every channel the
bot is in appears automatically with four email boxes. Stage 1 is the strategist
for that channel and has no default, so a channel with nothing set escalates
straight to stage 2. Stages 2 to 4 fall back to the defaults in the environment.

### JSON API

The same settings are available to other internal software, so the UI can live
somewhere else (the internal tool, for instance) while this service stays the
source of truth for the data.

Set `API_TOKEN` to switch it on. Requests carry `Authorization: Bearer <token>`.

```
GET  /api/channels   -> { channels: [...], stages: [...], repeat_minutes, allowed_domains }
POST /api/channels   <- { channels: [{ channel_id, stage1_email, ...stage4_email }] }
```

```
POST /api/dm         <- { messages: [{ email, text, button?: { label, url } }] }
```

Sends direct messages from the bot, to internal addresses only.

A stage field left out of a POST keeps its current value, so partial updates are
safe. Addresses outside `ALLOWED_EMAIL_DOMAINS` are stored as blank and reported
back in `rejected` - the API is not a way around the internal-only rule.

Set `API_ALLOWED_ORIGINS` only if a browser calls these endpoints directly;
calling from the internal tool's own backend is safer and needs no CORS.

## Rules that always hold

- **Internal only.** Nobody outside `ALLOWED_EMAIL_DOMAINS` is ever emailed. The
  settings page silently refuses external addresses.
- **A message that needs no answer starts nothing.** Internal chatter, and client
  messages that are not requests, are ignored.
- **Several messages are one message.** Consecutive messages from the same person
  in the same channel within 5 minutes are one item, and the clock restarts on
  each new line.

## What you need

- A Slack workspace where you can install an app
- Somewhere to run a small always-on Node process (Railway, Render, Fly, or any VPS). Around $5/mo.
- A Resend account for sending email, free at this volume. Gmail SMTP also supported as a fallback.

There is no public URL and no webhook to expose. The app uses Slack Socket Mode, so it dials out
to Slack rather than Slack calling in.

## Setup

### 1. Create the Slack app

1. Go to https://api.slack.com/apps and choose **Create New App > From an app manifest**.
2. Pick your workspace, paste the contents of `manifest.yml`, and create.
3. **Basic Information > App-Level Tokens > Generate Token and Scopes.** Name it `socket`,
   add the `connections:write` scope, generate. Copy the `xapp-...` token.
4. **Install App** in the sidebar, install to workspace, then copy the Bot User OAuth Token (`xoxb-...`).

The manifest already requests everything needed: `channels:history`, `channels:read`,
`groups:history`, `groups:read`, `reactions:read`, `users:read`, `users:read.email`,
`usergroups:read`, plus the `message.channels`, `message.groups` and `reaction_added` events.

`users:read.email` is the one an admin sometimes has to approve. Without it the app cannot
map a Slack user to an email address and will skip them with a warning in the logs.

### 2. Choose the channels

Scope is controlled purely by where the bot is invited. In each channel you want covered:

```
/invite @Mention Relay
```

Remove it from a channel and that channel stops being watched. Nothing to redeploy.

### 3. Set up the email sender (Resend)

1. Sign up at https://resend.com and add `aydus.co` under **Domains**.
2. Resend will show you DNS records. Add them at whoever hosts DNS for `aydus.co`:

| Type | Name / Host | Purpose |
| --- | --- | --- |
| MX | `send` | Routes bounce and complaint feedback, priority 10 |
| TXT | `send` | SPF, `v=spf1 include:amazonses.com ~all` |
| TXT | `resend._domainkey` | DKIM signing key, copy the value Resend gives you |

Enter only the host portion (`send`, not `send.aydus.co`). TTL auto. Verification usually
completes in a few minutes, sometimes up to an hour.

3. Create an API key at https://resend.com/api-keys. Sending permission is enough.
4. Set `MAIL_FROM` to an address on the verified domain, for example
   `Aydus Slack Relay <relay@aydus.co>`. It does not need to be a real mailbox.

The free plan covers 3,000 emails a month and 100 a day, which is far more headroom than
mention volume needs. At startup the app checks the key and warns in the logs if `MAIL_FROM`
uses a domain that is not verified yet.

**Gmail instead of Resend:** set `MAIL_PROVIDER=smtp` and fill the SMTP block in
`.env.example`. This needs 2-Step Verification switched on for the sending account, because
Google only offers app passwords once 2SV is on.

### 4. Run it

```bash
cp .env.example .env     # fill in the two Slack tokens and your SMTP details
npm install
npm start
```

You should see:

```
[relay] SMTP connection verified
[relay] connected to Aydus as mention_relay
[relay] nudge delay 15m, sweep every 30s
```

Set `MAIL_PROVIDER=console` for a dry run. Emails get printed to the terminal instead of sent,
so you can watch the whole flow without spamming anyone.

### 5. Deploy

**Railway or Render:** point it at the repo, set the env vars from `.env.example`, and run it as a
worker rather than a web service. There is no HTTP port to expose. Attach a small persistent volume
and set `DB_PATH` to a path on it, for example `/data/relay.db`, so pending reminders survive a restart.

**Docker or a VPS:**

```bash
docker build -t mention-relay .
docker run -d --restart=always --env-file .env -v $(pwd)/data:/app/data mention-relay
```

## Configuration

| Variable | Default | What it does |
| --- | --- | --- |
| `NUDGE_DELAY_MINUTES` | `15` | Minutes before the reminder |
| `SWEEP_INTERVAL_SECONDS` | `30` | How often overdue mentions are checked |
| `SEND_IMMEDIATE_EMAIL` | `true` | Set to `false` for reminder-only mode, so people only hear from it when they have actually gone quiet |
| `NUDGE_WINDOW` | empty | Optional local window such as `09:00-23:00`. Outside it, reminders wait rather than firing at 3am |
| `TZ_DISPLAY` | `Asia/Kolkata` | Timezone the window is measured in |
| `EXPAND_USER_GROUPS` | `false` | Treat `@pod-name` user group mentions as mentioning every member |
| `NOTIFY_ON_CHANNEL_WIDE` | `false` | Treat `@channel` and `@here` as mentioning everyone. Leave off unless you want a lot of email |
| `IGNORE_BOT_MESSAGES` | `true` | Skip mentions posted by bots and integrations |

## How it works

```
Slack message  ->  record author as active (cancels any reminder they owed)
               ->  extract @mentions
               ->  resolve each to an email via users.info
               ->  email #1, and queue a reminder for now + 15 min

Every 30s      ->  pull overdue items
               ->  local check: did they post in this channel, or react?
               ->  API check: conversations.replies, conversations.history, reactions.get
                   (covers any gap while the process was restarting)
               ->  still nothing, and inside the nudge window -> reminder email, item closed
```

State lives in SQLite at `DB_PATH`. Pending reminders, the activity log and the user email cache
all survive a restart. Rows older than a week are pruned hourly.

## Things worth knowing

- The bot must be **in** a channel to see its messages. Slack sends no events for channels it is not a member of.
- Mentions in DMs are ignored on purpose. DMs already notify hard.
- A person mentioning themselves does not trigger anything.
- If a message is edited to add a mention afterwards, it is not picked up. Only the original post counts.
- Duplicate Slack event deliveries are de-duplicated on `channel:timestamp:user`, so nobody gets two copies.
- Deactivated users and anyone the app cannot read an email for are skipped with a log line rather than crashing the run.

## Extending it

The obvious next steps, each a small change in `src/index.js`:

- Slack DM before the email, so the first touch stays in Slack and the email is the escalation
- Escalate to a manager or a shared inbox at the 30 minute mark
- Per-channel delays, so client channels get 15 minutes and internal ones get an hour
- A weekly digest of who is slowest to respond, straight out of the `pending` table

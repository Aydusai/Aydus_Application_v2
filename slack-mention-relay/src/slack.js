'use strict';
const store = require('./db');
const { config } = require('./config');

const USER_MENTION = /<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g;
const GROUP_MENTION = /<!subteam\^([A-Z0-9]+)(?:\|[^>]*)?>/g;
const CHANNEL_WIDE = /<!(channel|here|everyone)>/;

async function lookupUser(client, userId) {
  const cached = store.getCachedUser(userId);
  if (cached) return cached;
  try {
    const res = await client.users.info({ user: userId });
    const u = res.user || {};
    const row = {
      user_id: userId,
      email: (u.profile && u.profile.email) || null,
      name: u.profile?.display_name || u.real_name || u.name || userId,
      is_bot: u.is_bot || u.id === 'USLACKBOT' ? 1 : 0,
    };
    store.cacheUser(row);
    return row;
  } catch (err) {
    console.warn(`[slack] users.info failed for ${userId}: ${err.message}`);
    const row = { user_id: userId, email: null, name: userId, is_bot: 0 };
    store.cacheUser(row);
    return row;
  }
}

/** Resolves an email address to a Slack user, for the default-owner fallback. */
async function lookupUserByEmail(client, email) {
  try {
    const res = await client.users.lookupByEmail({ email });
    const u = res.user;
    if (!u) return null;
    const row = {
      user_id: u.id,
      email: (u.profile && u.profile.email) || email,
      name: u.profile?.display_name || u.real_name || u.name || email,
    };
    store.cacheUser({ user_id: row.user_id, email: row.email, name: row.name, is_bot: u.is_bot ? 1 : 0 });
    return row;
  } catch (err) {
    console.warn(`[slack] users.lookupByEmail failed for ${email}: ${err.message}`);
    return null;
  }
}

async function lookupChannelName(client, channelId) {
  const cached = store.getCachedChannel(channelId);
  if (cached) return cached.name;
  try {
    const res = await client.conversations.info({ channel: channelId });
    const name = res.channel?.name || channelId;
    store.cacheChannel(channelId, name);
    return name;
  } catch (err) {
    console.warn(`[slack] conversations.info failed for ${channelId}: ${err.message}`);
    store.cacheChannel(channelId, channelId);
    return channelId;
  }
}

async function getPermalink(client, channelId, messageTs) {
  try {
    const res = await client.chat.getPermalink({ channel: channelId, message_ts: messageTs });
    return res.permalink;
  } catch {
    return `https://slack.com/app_redirect?channel=${channelId}`;
  }
}

async function expandUserGroup(client, groupId) {
  try {
    const res = await client.usergroups.users.list({ usergroup: groupId });
    return res.users || [];
  } catch (err) {
    console.warn(`[slack] usergroups.users.list failed for ${groupId}: ${err.message}`);
    return [];
  }
}

const memberCache = new Map(); // channelId -> { ids:Set, at:number }
const MEMBER_TTL_MS = 10 * 60 * 1000;

/**
 * Is this person actually in the channel?
 *
 * Used before reminding the default owners about an untagged message. There is
 * no point chasing someone about a conversation they cannot see, and it would
 * be noise for every channel they are not part of.
 */
async function isChannelMember(client, channelId, userId) {
  const cached = memberCache.get(channelId);
  if (cached && Date.now() - cached.at < MEMBER_TTL_MS) return cached.ids.has(userId);

  const ids = new Set(await channelMembers(client, channelId));
  if (!ids.size) return false; // treat an unreadable member list as "not a member"
  memberCache.set(channelId, { ids, at: Date.now() });
  return ids.has(userId);
}

async function channelMembers(client, channelId) {
  const members = [];
  let cursor;
  try {
    do {
      const res = await client.conversations.members({ channel: channelId, limit: 200, cursor });
      members.push(...(res.members || []));
      cursor = res.response_metadata?.next_cursor || undefined;
    } while (cursor);
  } catch (err) {
    console.warn(`[slack] conversations.members failed for ${channelId}: ${err.message}`);
  }
  return members;
}

/** Returns a de-duplicated Set of user IDs mentioned in the message text. */
async function extractMentionedUserIds(client, event) {
  const text = event.text || '';
  const ids = new Set();

  for (const m of text.matchAll(USER_MENTION)) ids.add(m[1]);

  if (config.expandUserGroups) {
    for (const m of text.matchAll(GROUP_MENTION)) {
      for (const id of await expandUserGroup(client, m[1])) ids.add(id);
    }
  }

  if (config.notifyOnChannelWide && CHANNEL_WIDE.test(text)) {
    for (const id of await channelMembers(client, event.channel)) ids.add(id);
  }

  return ids;
}

/**
 * Asks the Slack API whether the user has responded since the mention.
 * This is the fallback that covers gaps while the service was restarting.
 * Returns a reason string if resolved, otherwise null.
 */
/**
 * Ask Slack directly whether any internal teammate has responded since the
 * message. This covers gaps where the process was restarting and missed the
 * live events. Returns a reason string if resolved, otherwise null.
 */
async function apiCheckResolved(client, row, isInternal) {
  const since = parseFloat(row.message_ts);
  const authorId = row.author_id;

  const internalReply = async (messages) => {
    for (const m of messages || []) {
      if (!m.user || m.user === authorId) continue;
      if (parseFloat(m.ts) <= since) continue;
      const u = await lookupUser(client, m.user);
      if (u.is_bot) continue;
      if (isInternal(u.email)) return true;
    }
    return false;
  };

  try {
    const replies = await client.conversations.replies({ channel: row.channel_id, ts: row.thread_root, limit: 200 });
    if (await internalReply(replies.messages)) return 'thread reply';
  } catch (err) {
    console.warn(`[slack] conversations.replies failed: ${err.message}`);
  }

  try {
    const history = await client.conversations.history({
      channel: row.channel_id, oldest: row.message_ts, inclusive: false, limit: 200,
    });
    if (await internalReply(history.messages)) return 'channel message';
  } catch (err) {
    console.warn(`[slack] conversations.history failed: ${err.message}`);
  }

  try {
    const reactions = await client.reactions.get({ channel: row.channel_id, timestamp: row.message_ts, full: true });
    for (const r of reactions.message?.reactions || []) {
      for (const uid of r.users || []) {
        if (uid === authorId) continue;
        const u = await lookupUser(client, uid);
        if (!u.is_bot && isInternal(u.email)) return 'emoji reaction';
      }
    }
  } catch (err) {
    if (!String(err.message).includes('message_not_found')) {
      console.warn(`[slack] reactions.get failed: ${err.message}`);
    }
  }

  return null;
}

/**
 * If the most recent message from a person (not a bot, not a join/leave notice)
 * in the channel, or in the item's thread, came from an internal teammate, the
 * conversation is with us to wait on, not to answer. Returns a reason or null.
 */
async function lastMessageIsInternal(client, row, isInternal) {
  const latestHuman = async (messages) => {
    for (const m of messages) {
      if (!m.user || m.bot_id || m.subtype === 'bot_message') continue;
      if (m.subtype && !['file_share', 'thread_broadcast', 'me_message'].includes(m.subtype)) continue;
      const u = await lookupUser(client, m.user);
      if (u.is_bot) continue;
      return { internal: isInternal(u.email) };
    }
    return null;
  };

  try {
    const history = await client.conversations.history({ channel: row.channel_id, limit: 20 });
    const last = await latestHuman(history.messages || []);
    if (last?.internal) return 'last channel message is internal';
  } catch (err) {
    console.warn(`[slack] conversations.history (latest) failed: ${err.message}`);
  }

  try {
    const replies = await client.conversations.replies({ channel: row.channel_id, ts: row.thread_root, limit: 200 });
    const msgs = replies.messages || [];
    if (msgs.length > 1) {
      const last = await latestHuman([...msgs].reverse());
      if (last?.internal) return 'last thread message is internal';
    }
  } catch (err) {
    console.warn(`[slack] conversations.replies (latest) failed: ${err.message}`);
  }

  return null;
}

/**
 * Turns Slack's raw markup into something readable in an email body.
 * <@U123> becomes @Name, <#C123|ops> becomes #ops, <url|label> becomes label.
 */
async function prettifyText(client, text = '') {
  let out = String(text);
  const ids = [...new Set([...out.matchAll(USER_MENTION)].map((m) => m[1]))];
  for (const id of ids) {
    const user = await lookupUser(client, id);
    out = out.replace(new RegExp(`<@${id}(?:\\|[^>]*)?>`, 'g'), `@${user.name}`);
  }
  out = out.replace(/<#[A-Z0-9]+\|([^>]*)>/g, (_, n) => `#${n}`);
  out = out.replace(/<#([A-Z0-9]+)>/g, (_, id) => `#${id}`);
  out = out.replace(/<!subteam\^[A-Z0-9]+\|([^>]*)>/g, (_, n) => n);
  out = out.replace(/<!(channel|here|everyone)>/g, (_, w) => `@${w}`);
  out = out.replace(/<((?:https?|mailto):[^>|]+)\|([^>]*)>/g, (_, u, label) => label);
  out = out.replace(/<((?:https?|mailto):[^>|]+)>/g, (_, u) => u);
  out = out.replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
  return out;
}

/**
 * DMs a teammate by email. Returns true if Slack accepted it. Fails soft: a
 * missing scope, an address with no Slack account, or a deactivated user just
 * means that person gets the email only.
 */
async function sendDm(client, email, payload) {
  const user = await lookupUserByEmail(client, email);
  if (!user) return false;
  try {
    await client.chat.postMessage({ channel: user.user_id, ...payload, unfurl_links: false });
    return true;
  } catch (err) {
    console.warn(`[slack] DM failed: ${err.data?.error || err.message}`);
    return false;
  }
}

module.exports = {
  sendDm,
  lookupUser,
  lookupUserByEmail,
  isChannelMember,
  prettifyText,
  lookupChannelName,
  getPermalink,
  extractMentionedUserIds,
  apiCheckResolved,
  lastMessageIsInternal,
};

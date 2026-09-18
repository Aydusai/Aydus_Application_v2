'use strict';
const { config, isInternal } = require('./config');

/**
 * Who a message is for when nobody is @mentioned.
 *
 * Two steps, in order:
 *   1. Look for a teammate's name written in plain text ("can Aparna check this")
 *   2. Fall back to the default owners, but only when the message actually
 *      reads like it wants an answer. Without that guard every "ok" and
 *      "thanks" in every channel mails the owners.
 *
 * Only internal addresses are ever returned. Clients and external guests in
 * shared channels are filtered out before anything is queued.
 */

let roster = [];          // [{ id, email, names: Set<string> }]
let rosterFetchedAt = 0;
const ROSTER_TTL_MS = 6 * 60 * 60 * 1000;
const MIN_NAME_LENGTH = 3;

const QUESTION_HINTS = [
  'can you', 'could you', 'can we', 'could we', 'please', 'pls', 'plz',
  'need', 'needs', 'any update', 'update on', 'status', 'eta', 'when will',
  'when can', 'let me know', 'lmk', 'waiting on', 'following up', 'follow up',
  'thoughts', 'confirm', 'check this', 'take a look', 'review',
];

function nameVariants(user) {
  const out = new Set();
  const profile = user.profile || {};
  const raw = [profile.display_name, profile.real_name, user.real_name, user.name];
  for (const value of raw) {
    if (!value) continue;
    const clean = String(value).trim().toLowerCase();
    if (clean.length >= MIN_NAME_LENGTH) out.add(clean);
    const first = clean.split(/\s+/)[0];
    if (first && first.length >= MIN_NAME_LENGTH) out.add(first);
  }
  return out;
}

async function loadRoster(client, force = false) {
  if (!force && roster.length && Date.now() - rosterFetchedAt < ROSTER_TTL_MS) return roster;

  const members = [];
  let cursor;
  try {
    do {
      const res = await client.users.list({ limit: 200, cursor });
      members.push(...(res.members || []));
      cursor = res.response_metadata?.next_cursor || undefined;
    } while (cursor);
  } catch (err) {
    console.warn(`[roster] users.list failed: ${err.message}`);
    return roster;
  }

  roster = members
    .filter((u) => !u.deleted && !u.is_bot && u.id !== 'USLACKBOT')
    .map((u) => ({
      id: u.id,
      email: (u.profile && u.profile.email) || null,
      name: u.profile?.display_name || u.real_name || u.name || u.id,
      names: nameVariants(u),
    }))
    .filter((u) => isInternal(u.email));

  rosterFetchedAt = Date.now();
  console.log(`[roster] loaded ${roster.length} internal members`);
  return roster;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** User IDs whose name appears as a whole word in the text. */
function matchNames(text) {
  const hay = String(text || '').toLowerCase();
  if (!hay) return [];
  const hits = new Set();
  for (const member of roster) {
    for (const name of member.names) {
      const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(name)}([^\\p{L}\\p{N}]|$)`, 'u');
      if (re.test(hay)) {
        hits.add(member.id);
        break;
      }
    }
  }
  return [...hits];
}

/** Does this message look like it is asking someone for something? */
function looksLikeRequest(text) {
  const hay = String(text || '').toLowerCase().trim();
  if (!hay) return false;
  if (hay.includes('?')) return true;
  return QUESTION_HINTS.some((hint) => hay.includes(hint));
}

function rosterSize() {
  return roster.length;
}

function defaultOwnerEmails() {
  return config.untagged.defaultOwners.filter(isInternal);
}

module.exports = { loadRoster, matchNames, looksLikeRequest, rosterSize, defaultOwnerEmails };
